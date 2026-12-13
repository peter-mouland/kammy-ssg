/* Location: app/cup/server/cup.server.ts */

// Aliased: both builders below assign to a local `now`.
import { now as clockNow } from '../../_shared/lib/clock';
import type { GameWeekData } from '../../_shared/lib/fpl/fpl-types';
import type { ManagerId, UserTeamsSheetData } from '../../_shared/types/league-types';
import { gameweekOptionLabel, getRoundForGameweek, resolveCupRounds } from '../lib/cup-config';
import { isDeadlinePassed, isSubmissionOpen } from '../lib/cup-deadlines';
import type { CupFixture } from '../lib/cup-fixtures';
import { buildLeagueTables } from '../lib/cup-leagues';
import {
    buildGameweekPointsMap,
    buildPlayerNameMap,
    buildRevealedPicks,
    type PlayerPointsRow,
    scoreSubmission,
} from '../lib/cup-scoring';
import { getCupSquad } from '../lib/cup-squad';
import { computeLeagueStandings, getQualifiers, type ScoredSubmission } from '../lib/cup-standings';
import { findCountingSubmission, findUsedPlayers, latestCountingSubmissions } from '../lib/cup-submission';
import { getTeamVisibility } from '../lib/cup-visibility';
import type {
    CupGameweekOption,
    CupOverviewRow,
    CupPageData,
    CupQualifier,
    CupSubmitPageData,
} from '../types/cup-page-types';
import type { CupConfig, CupRound, ProcessedCupSheetData } from '../types/cup-types';

/**
 * Combine configured cup rounds and extra (play-off) rounds into deduplicated
 * selector options sorted ascending by gameweek. Configured rounds win if an
 * extra round shares the same gameweek.
 */
function buildGameweekOptions(cupConfig: CupConfig, extraRounds: CupRound[]): CupGameweekOption[] {
    const byGameweek = new Map<number, CupGameweekOption>();
    for (const round of resolveCupRounds(cupConfig)) {
        byGameweek.set(round.gameweek, { gameweek: round.gameweek, label: gameweekOptionLabel(round) });
    }
    for (const round of extraRounds) {
        if (!byGameweek.has(round.gameweek)) {
            byGameweek.set(round.gameweek, { gameweek: round.gameweek, label: gameweekOptionLabel(round) });
        }
    }
    return [...byGameweek.values()].sort((a, b) => a.gameweek - b.gameweek);
}

/**
 * Build the cross-division cup overview for the current gameweek's round: every
 * manager with their team's visibility (hidden until deadline), revealed picks,
 * league tables, and overall standings.
 */
export function getCupPageData(input: {
    userTeams: UserTeamsSheetData[];
    gameweekData: GameWeekData;
    cupConfig: CupConfig;
    submissions: ProcessedCupSheetData[];
    pointsRows: PlayerPointsRow[];
    /** Pre-built code -> name lookup when the caller already built one. */
    playerNameByCode?: Map<number, string>;
    /** Rounds outside the config, e.g. play-off ties on the bracket. */
    extraRounds?: CupRound[];
    now?: Date;
}): Omit<CupPageData, 'bracket' | 'fixtures' | 'stageMatchups' | 'userTeams' | 'selectedUserId'> {
    const { userTeams, gameweekData, cupConfig, submissions, pointsRows } = input;
    const extraRounds = input.extraRounds ?? [];
    const now = input.now ?? clockNow();
    const gameweek = gameweekData.fplEvent.id;
    const round = getRoundForGameweek(cupConfig, gameweek, extraRounds);
    const deadlinePassed = isDeadlinePassed(gameweekData, now);
    const currentPoints = buildGameweekPointsMap(pointsRows, gameweek);
    const playerNameByCode = input.playerNameByCode ?? buildPlayerNameMap(pointsRows);

    const rows: CupOverviewRow[] = userTeams.map((team) => {
        const submission = findCountingSubmission(submissions, team.userId, gameweek);
        const visibility = getTeamVisibility({
            hasSubmission: !!submission,
            deadlinePassed,
            subsConfirmed: !!submission,
        });
        const revealed = visibility === 'revealed' && submission;
        return {
            manager: team.userId,
            userName: team.userName,
            teamName: team.teamName,
            division: team.divisionId,
            visibility,
            players: revealed ? submission.players : null,
            picks: revealed ? buildRevealedPicks(submission.players, playerNameByCode, currentPoints) : null,
            points: revealed ? scoreSubmission(submission.players, currentPoints) : null,
        };
    });

    const { standings, qualifiers } = getCupStandings({ userTeams, cupConfig, submissions, pointsRows });

    // The visual of the league stage: one table per generated league. Empty
    // until an admin generates the leagues, when the page falls back to the
    // single all-manager table.
    const managerInfo = new Map(
        rows.map((row) => [
            row.manager,
            {
                userName: row.userName,
                teamName: row.teamName,
                visibility: row.visibility,
                points: row.points,
                picks: row.picks,
            },
        ]),
    );
    const leagueTables = buildLeagueTables({
        leagues: cupConfig.leagues ?? [],
        standings,
        managerInfo,
    });

    // A manager who becomes cup-eligible after the draw (new team, division
    // change) is in no league. They still score and can still qualify overall,
    // so they must not vanish from the league stage: show them as Unassigned
    // until an admin can regenerate (which locks once the stage starts).
    if (leagueTables.length > 0) {
        const assigned = new Set((cupConfig.leagues ?? []).flat());
        const unassignedIds = rows.filter((row) => !assigned.has(row.manager)).map((row) => row.manager);
        if (unassignedIds.length > 0) {
            const [unassigned] = buildLeagueTables({ leagues: [unassignedIds], standings, managerInfo });
            if (unassigned) leagueTables.push({ ...unassigned, name: 'Unassigned' });
        }
    }

    const gameweekOptions = buildGameweekOptions(cupConfig, extraRounds);

    return {
        hasConfig: !!round,
        round,
        gameweek,
        deadlinePassed,
        rows,
        standings,
        qualifiers,
        leagueTables,
        selectedGameweek: gameweek,
        gameweekOptions,
    };
}

/**
 * League-stage standings + qualifiers across every configured league gameweek,
 * using the site's existing per-player league points (no double counting).
 * Shared by the overview and the admin draw generation.
 */
export function getCupStandings(input: {
    userTeams: UserTeamsSheetData[];
    cupConfig: CupConfig;
    submissions: ProcessedCupSheetData[];
    pointsRows: PlayerPointsRow[];
}) {
    const { userTeams, cupConfig, submissions, pointsRows } = input;
    const eligibleManagers = new Set(userTeams.map((team) => team.userId));

    // Build one points map per league gameweek up front rather than rebuilding it (an
    // O(players) pass) for every submission — scoring is on the app's hot path.
    const leaguePointsMaps = new Map(
        cupConfig.league.map((gameweek) => [gameweek, buildGameweekPointsMap(pointsRows, gameweek)]),
    );

    // Resubmits append rows: only the latest counting row per manager+gameweek
    // counts, so a corrected team neither double-scores nor double-counts
    // autopicks. REJECTED rows are skipped so an earlier valid row stands.
    const latest = latestCountingSubmissions(submissions).filter((submission) =>
        eligibleManagers.has(submission.manager),
    );

    const scored: ScoredSubmission[] = latest
        .filter((submission) => cupConfig.league.includes(submission.gameweek))
        .map((submission) => ({
            manager: submission.manager,
            gameweek: submission.gameweek,
            points: scoreSubmission(submission.players, leaguePointsMaps.get(submission.gameweek) ?? new Map()),
            isAutopick: submission.adminReason === 'autopick',
        }));

    // Elimination counts autopicks across the whole season, league and
    // knockout (rule 4.14) — not just the league gameweeks scored above.
    const seasonAutopickCounts = new Map<ManagerId, number>();
    for (const submission of latest) {
        if (submission.adminReason === 'autopick') {
            seasonAutopickCounts.set(submission.manager, (seasonAutopickCounts.get(submission.manager) ?? 0) + 1);
        }
    }

    // Combined per-rank points across the league gameweeks for the 4.15/4.8
    // tiebreak. Built from the same rows as the points above so the two agree.
    const rankTotals = new Map<ManagerId, number[]>();
    for (const submission of latest) {
        if (!cupConfig.league.includes(submission.gameweek)) continue;
        const points = leaguePointsMaps.get(submission.gameweek) ?? new Map<number, number>();
        const totals = rankTotals.get(submission.manager) ?? [];
        submission.players.forEach((code, rank) => {
            totals[rank] = (totals[rank] ?? 0) + (points.get(code) ?? 0);
        });
        rankTotals.set(submission.manager, totals);
    }

    const standings = computeLeagueStandings(scored, cupConfig.league, seasonAutopickCounts, rankTotals);
    const userNameById = new Map(userTeams.map((team) => [team.userId, team.userName]));
    const qualifiers: CupQualifier[] = getQualifiers(standings).map((manager) => {
        const standing = standings.find((s) => s.manager === manager);
        return { manager, userName: userNameById.get(manager) ?? manager, rank: standing?.rank ?? 0 };
    });

    return { standings, qualifiers };
}

/**
 * Build the submission context for the selected manager: their squad to pick
 * from, any existing counting submission, and the players they already used in
 * this stage (which they cannot reuse).
 */
export async function getCupSubmitData(input: {
    userTeams: UserTeamsSheetData[];
    selectedUser: UserTeamsSheetData | undefined;
    gameweekData: GameWeekData;
    cupConfig: CupConfig;
    submissions: ProcessedCupSheetData[];
    fixtures: CupFixture[];
    /** Rounds outside the config, e.g. a manager's open play-off ties. */
    extraRounds?: CupRound[];
    now?: Date;
}): Promise<CupSubmitPageData> {
    const { userTeams, selectedUser, gameweekData, cupConfig, submissions, fixtures } = input;
    const extraRounds = input.extraRounds ?? [];
    const now = input.now ?? clockNow();
    const gameweek = gameweekData.fplEvent.id;
    const round = getRoundForGameweek(cupConfig, gameweek, extraRounds);
    const submissionOpen = isSubmissionOpen(gameweekData, now);
    const rawDeadline = gameweekData.fplEvent.deadline_time;
    const deadline = typeof rawDeadline === 'string' ? rawDeadline : rawDeadline.toISOString();

    const gameweekOptions = buildGameweekOptions(cupConfig, extraRounds);

    const empty: CupSubmitPageData = {
        hasConfig: !!round,
        round,
        userTeams,
        selectedUserId: selectedUser?.userId ?? null,
        selectedUserName: selectedUser?.userName ?? null,
        division: selectedUser?.divisionId ?? null,
        squad: [],
        squadGameweek: null,
        existingPlayers: [],
        usedPlayers: [],
        submissionOpen,
        deadline,
        selectedGameweek: gameweek,
        gameweekOptions,
        fixtures,
    };

    if (!selectedUser || !round) return empty;

    // Load the manager's roster from their own division. The round is picked
    // before its deadline, when its own gameweek document does not exist yet,
    // so fall back to the most recent squad that does: asking only for the
    // round's gameweek left the picker empty (the live GW13 state).
    const { getLatestTeamsForGameweek } = await import('../../scoring/index.server');
    const team = await getLatestTeamsForGameweek(selectedUser.divisionId, selectedUser.userId, gameweek);
    const squad = team ? getCupSquad(team.roster) : [];

    const existing = findCountingSubmission(submissions, selectedUser.userId, gameweek);

    // The reuse ban covers both directions of a two-legged round and every
    // other league gameweek (rule 4.10), so used players stay disabled in the
    // picker and rejected on submit.
    const usedPlayers = findUsedPlayers(submissions, selectedUser.userId, cupConfig, round);

    return {
        ...empty,
        squad,
        squadGameweek: team && team.gameweek !== gameweek ? team.gameweek : null,
        existingPlayers: existing?.players ?? [],
        usedPlayers,
    };
}
