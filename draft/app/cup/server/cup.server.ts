/* Location: app/cup/server/cup.server.ts */

// Aliased: both builders below assign to a local `now`.
import { now as clockNow } from '../../_shared/lib/clock';
import type { FplFixtureData, FplTeam, GameWeekData } from '../../_shared/lib/fpl/fpl-types';
import type { ManagerId, UserTeamsSheetData } from '../../_shared/types/league-types';
import type { EnhancedPlayerData } from '../../_shared/types/player-types';
import { buildGameweekOptions, getRoundForGameweek, getStageGameweeks } from '../lib/cup-config';
import { isDeadlinePassed, isSubmissionOpen } from '../lib/cup-deadlines';
import { buildCupStageGameweeks, buildStageFixturesByTeamCode } from '../lib/cup-fixtures';
import { buildLeagueTables } from '../lib/cup-leagues';
import {
    buildGameweekPointsMap,
    buildPlayerNameMap,
    buildRevealedPicks,
    type PlayerPointsRow,
    scoreSubmission,
} from '../lib/cup-scoring';
import { buildCupCatalogPlayers } from '../lib/cup-squad';
import { computeLeagueStandings, getQualifiers, type ScoredSubmission } from '../lib/cup-standings';
import {
    findCountingSubmission,
    findUsedPlayersByGameweek,
    isAutopickSubmission,
    latestCountingSubmissions,
} from '../lib/cup-submission';
import { getTeamVisibility } from '../lib/cup-visibility';
import type {
    CupManagerRoundSummary,
    CupOverviewRow,
    CupPageData,
    CupQualifier,
    CupSubmitPageData,
} from '../types/cup-page-types';
import type { CupConfig, CupRound, ProcessedCupSheetData } from '../types/cup-types';
import { getProjectedCupSquad } from './cup-squad.server';

/**
 * Build the cross-division cup overview for the current gameweek's round: every
 * manager with their team's visibility (hidden until deadline), revealed picks,
 * per-gameweek league breakdown, league tables, and overall standings.
 */
export function getCupPageData(input: {
    userTeams: UserTeamsSheetData[];
    gameweekData: GameWeekData;
    /** Full season events so each league gameweek computes its own deadline reveal independently. */
    events?: GameWeekData[];
    cupConfig: CupConfig;
    submissions: ProcessedCupSheetData[];
    pointsRows: PlayerPointsRow[];
    /** Pre-built code -> name lookup when the caller already built one. */
    playerNameByCode?: Map<number, string>;
    /** Rounds outside the config, e.g. play-off ties on the bracket. */
    extraRounds?: CupRound[];
    now?: Date;
}): Omit<CupPageData, 'activeStage' | 'stageTabs' | 'bracket' | 'stageMatchups' | 'userTeams' | 'selectedUserId'> {
    const { userTeams, gameweekData, cupConfig, submissions, pointsRows } = input;
    const extraRounds = input.extraRounds ?? [];
    const now = input.now ?? clockNow();
    const gameweek = gameweekData.fplEvent.id;
    const round = getRoundForGameweek(cupConfig, gameweek, extraRounds);
    const deadlinePassed = isDeadlinePassed(gameweekData, now);
    const currentPoints = buildGameweekPointsMap(pointsRows, gameweek);
    const playerNameByCode = input.playerNameByCode ?? buildPlayerNameMap(pointsRows);

    // Build per-league-GW deadlines and points maps once so every manager row carries
    // all league rounds without recomputing per manager.
    const leagueGameweeks = [...new Set(cupConfig.league.filter((gw) => Number.isInteger(gw) && gw > 0))].sort(
        (a, b) => a - b,
    );
    const eventsById = new Map((input.events ?? []).map((event) => [event.fplEvent.id, event]));
    eventsById.set(gameweek, gameweekData);
    const leagueDeadlinePassedByGw = new Map<number, boolean>(
        leagueGameweeks.map((gw) => {
            const event = eventsById.get(gw);
            return [gw, event ? isDeadlinePassed(event, now) : false];
        }),
    );
    const leaguePointsByGw = new Map<number, Map<number, number>>(
        leagueGameweeks.map((gw) => [gw, gw === gameweek ? currentPoints : buildGameweekPointsMap(pointsRows, gw)]),
    );

    const rows: CupOverviewRow[] = userTeams.map((team) => {
        const submission = findCountingSubmission(submissions, team.userId, gameweek);
        const visibility = getTeamVisibility({
            hasSubmission: !!submission,
            deadlinePassed,
            subsConfirmed: !!submission,
        });
        const revealed = visibility === 'revealed' && submission;

        const rounds: CupManagerRoundSummary[] = leagueGameweeks.map((gw) => {
            const gwSub = findCountingSubmission(submissions, team.userId, gw);
            const gwVisibility = getTeamVisibility({
                hasSubmission: !!gwSub,
                deadlinePassed: leagueDeadlinePassedByGw.get(gw) ?? false,
                subsConfirmed: !!gwSub,
            });
            const gwRevealed = gwVisibility === 'revealed' && gwSub;
            const gwPointsMap = leaguePointsByGw.get(gw) ?? new Map<number, number>();
            return {
                gameweek: gw,
                visibility: gwVisibility,
                points: gwRevealed ? scoreSubmission(gwSub.players, gwPointsMap) : null,
                picks: gwRevealed ? buildRevealedPicks(gwSub.players, playerNameByCode, gwPointsMap) : null,
                isAutopick: gwRevealed ? isAutopickSubmission(gwSub) : false,
            };
        });

        return {
            manager: team.userId,
            userName: team.userName,
            teamName: team.teamName,
            division: team.divisionId,
            visibility,
            players: revealed ? submission.players : null,
            picks: revealed ? buildRevealedPicks(submission.players, playerNameByCode, currentPoints) : null,
            points: revealed ? scoreSubmission(submission.players, currentPoints) : null,
            isAutopick: revealed ? isAutopickSubmission(submission) : false,
            rounds,
        };
    });

    const revealedWithPicks = leagueGameweeks.filter((gw) =>
        rows.some((row) => row.rounds.some((r) => r.gameweek === gw && r.picks && r.picks.length > 0)),
    );
    const revealedLeagueGws = leagueGameweeks.filter((gw) => leagueDeadlinePassedByGw.get(gw));
    const activeLeagueGameweek =
        revealedWithPicks[revealedWithPicks.length - 1] ??
        revealedLeagueGws[revealedLeagueGws.length - 1] ??
        leagueGameweeks[0] ??
        null;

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
                isAutopick: row.isAutopick,
                rounds: row.rounds,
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
        leagueGameweeks,
        activeLeagueGameweek,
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
            isAutopick: isAutopickSubmission(submission),
        }));

    // Elimination counts autopicks across the whole season, league and
    // knockout (rule 4.14) — not just the league gameweeks scored above.
    const seasonAutopickCounts = new Map<ManagerId, number>();
    for (const submission of latest) {
        if (isAutopickSubmission(submission)) {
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
 * Build the submission context for the selected manager: their projected squad
 * to pick from, whether a counting submission is already logged (never exposing
 * the picks themselves), and the players already used in completed (revealed)
 * rounds of this stage (which they cannot reuse).
 */
export async function getCupSubmitData(input: {
    userTeams: UserTeamsSheetData[];
    selectedUser: UserTeamsSheetData | undefined;
    gameweekData: GameWeekData;
    /** The currently open selection gameweek, used to project pending transfers onto the squad. */
    selectionGameweekData?: GameWeekData | null;
    cupConfig: CupConfig;
    submissions: ProcessedCupSheetData[];
    /** Full season events, used to mark completed legs in the stage fixture header. */
    events?: GameWeekData[];
    /** Season fixtures, used to populate per-player stage fixture strips. */
    fplFixtures?: FplFixtureData[];
    /** Premier League clubs, used for opponent/club short names and team codes. */
    teams?: FplTeam[];
    /** FPL players keyed by player code, used to resolve squad clubs and build the All Players catalog. */
    fplPlayersByCode?: Record<number, Partial<EnhancedPlayerData>>;
    /** Rounds outside the config, e.g. a manager's open play-off ties. */
    extraRounds?: CupRound[];
    now?: Date;
}): Promise<CupSubmitPageData> {
    const {
        userTeams,
        selectedUser,
        gameweekData,
        selectionGameweekData,
        cupConfig,
        submissions,
        events = [],
        fplFixtures = [],
        teams = [],
        fplPlayersByCode = {},
    } = input;
    const extraRounds = input.extraRounds ?? [];
    const now = input.now ?? clockNow();
    const gameweek = gameweekData.fplEvent.id;
    const round = getRoundForGameweek(cupConfig, gameweek, extraRounds);
    const submissionOpen = isSubmissionOpen(gameweekData, now);
    const deadlinePassed = isDeadlinePassed(gameweekData, now);
    const rawDeadline = gameweekData.fplEvent.deadline_time;
    const deadline = typeof rawDeadline === 'string' ? rawDeadline : rawDeadline.toISOString();

    const gameweekOptions = buildGameweekOptions(cupConfig, extraRounds);
    const stageGameweekNumbers = round ? getStageGameweeks(cupConfig, round) : [];
    const stageGameweeks = round ? buildCupStageGameweeks(round, stageGameweekNumbers, events, now) : [];
    const stageFixturesByTeamCode =
        stageGameweekNumbers.length > 0 ? buildStageFixturesByTeamCode(fplFixtures, teams, stageGameweekNumbers) : {};
    const allPlayers = buildCupCatalogPlayers(fplPlayersByCode, teams);

    const empty: CupSubmitPageData = {
        hasConfig: !!round,
        round,
        userTeams,
        selectedUserId: selectedUser?.userId ?? null,
        selectedUserName: selectedUser?.userName ?? null,
        division: selectedUser?.divisionId ?? null,
        squad: [],
        squadGameweek: null,
        hasPendingTransfers: false,
        hasExistingSubmission: false,
        usedPlayersByGameweek: {},
        submissionOpen,
        deadlinePassed,
        deadline,
        selectedGameweek: gameweek,
        gameweekOptions,
        stageGameweeks,
        stageFixturesByTeamCode,
        allPlayers,
    };

    if (!selectedUser || !round) return empty;

    // Load the manager's projected squad from their own division: latest committed
    // roster plus valid open-gameweek pending transfers/swaps/trades/loans.
    const projected = await getProjectedCupSquad({
        divisionId: selectedUser.divisionId,
        managerId: selectedUser.userId,
        roundGameweek: gameweek,
        selectionGameweekData,
    });

    const teamShortNameByCode = new Map(teams.map((team) => [team.code, team.short_name]));
    const squad = (projected?.squad ?? []).map((player) => {
        const teamCode = fplPlayersByCode[player.code]?.team_code;
        return {
            ...player,
            teamCode,
            clubShortName: teamCode !== undefined ? teamShortNameByCode.get(teamCode) : undefined,
        };
    });

    // Never return previously submitted player codes to /cup/submit: because any
    // user can switch the manager dropdown, returning picks would let opponents
    // spy on submitted teams before the deadline. Only expose whether a counting
    // submission is on record (matching /cup's public "Submitted" indicator).
    const existing = findCountingSubmission(submissions, selectedUser.userId, gameweek);

    // Similarly, only show `Used GWx` badges for other stage rounds whose deadline
    // has already passed (publicly revealed on /cup). Filtering before building the
    // map also prevents an unrevealed round from shadowing a revealed round's badge.
    const eventByGameweek = new Map(events.map((event) => [event.fplEvent.id, event]));
    const revealedSubmissions = submissions.filter((submission) => {
        const otherEvent = eventByGameweek.get(submission.gameweek);
        return otherEvent !== undefined && isDeadlinePassed(otherEvent, now);
    });
    const usedPlayersByGameweek = findUsedPlayersByGameweek(revealedSubmissions, selectedUser.userId, cupConfig, round);

    return {
        ...empty,
        squad,
        squadGameweek: projected?.squadGameweek ?? null,
        hasPendingTransfers: projected?.hasPendingTransfers ?? false,
        hasExistingSubmission: existing !== undefined,
        usedPlayersByGameweek,
    };
}
