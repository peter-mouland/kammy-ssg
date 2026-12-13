/* Location: app/cup/server/actions/generate-autopicks.action.ts */

import { now as clockNow } from '../../../_shared/lib/clock';
import { fplApiCache } from '../../../_shared/lib/fpl/api-cache';
import { cupEligibleManagers } from '../../../_shared/lib/league-divisions';
import { readDivisions } from '../../../_shared/lib/sheets/divisions';
import { readUserTeams } from '../../../_shared/lib/sheets/user-teams';
import {
    getDivisionTeamsDocument,
    getLatestScoredGameweek,
    getLatestTeamsForGameweek,
} from '../../../scoring/index.server';
import { type AutopickCandidate, planAutopicks } from '../../lib/autopick';
import { getRoundForGameweek } from '../../lib/cup-config';
import { isDeadlinePassed } from '../../lib/cup-deadlines';
import { CUP_STAGES } from '../../lib/cup-rules';
import { findCountingSubmission } from '../../lib/cup-submission';
import { activeAutopickManagers, playoffRoundsFromBracket } from '../../lib/knockout';
import { addCupSubmission, readCupBracket, readCupConfig, readCupSubmissions } from '../cup-sheets';

export interface GenerateAutopicksResult {
    success: boolean;
    error?: string;
    message?: string;
}

/**
 * Generate autopicks (rule 4.6) for every active manager missing a counting
 * submission in a round. In the league stage every cup-eligible manager is
 * active; in knockout rounds and play-offs only managers paired in unresolved
 * ties on the bracket for that stage/gameweek are autopicked so eliminated
 * managers never receive bogus autopicks.
 */
export async function generateAutopicksAction(input: { gameweek: number }): Promise<GenerateAutopicksResult> {
    const { gameweek } = input;

    // Fail fast on a bad gameweek before the heavier user-team reads.
    const [cupConfig, submissions] = await Promise.all([readCupConfig(), readCupSubmissions()]);
    const configRound = getRoundForGameweek(cupConfig, gameweek);
    // Only read the bracket when the round is knockout or could be a play-off;
    // never swallow bracket read failures on knockout/play-off rounds.
    const bracket = configRound?.stage === 'league' ? [] : await readCupBracket();
    const extraRounds = configRound ? [] : playoffRoundsFromBracket(bracket, { openOnly: true });
    const round = configRound ?? getRoundForGameweek(cupConfig, gameweek, extraRounds);
    if (!round) {
        return { success: false, error: `Gameweek ${gameweek} is not part of the cup.` };
    }
    // Autopicks stand in for managers who missed the deadline (rule 4.6).
    // Running them while submissions are still open would lock in teams for
    // managers who might yet submit their own.
    const events = await fplApiCache.getFplEvents();
    const gameweekData = events.find((event) => event.fplEvent.id === gameweek);
    if (!gameweekData || !isDeadlinePassed(gameweekData)) {
        return {
            success: false,
            error: `Gameweek ${gameweek} is still open for submissions. Autopick after the deadline.`,
        };
    }

    // In knockout stages and play-offs, only managers still in unresolved ties
    // for that stage/gameweek can be autopicked. Require a drawn bracket first.
    let activeManagerIds: Set<string> | null = null;
    if (round.stage !== 'league') {
        const { hasStageTies, managers } = activeAutopickManagers(bracket, round);
        if (!hasStageTies) {
            return { success: false, error: `No ${CUP_STAGES[round.stage].label} ties on the bracket yet.` };
        }
        activeManagerIds = managers;
    }

    const [allUserTeams, divisions] = await Promise.all([readUserTeams(), readDivisions()]);
    const eligibleTeams = cupEligibleManagers(allUserTeams, divisions);
    const userTeams = activeManagerIds
        ? eligibleTeams.filter((team) => activeManagerIds.has(team.userId))
        : eligibleTeams;

    // Find each division's latest scored gameweek once and read that one
    // document for the managers in it. A manager absent from that document
    // falls back per manager to their most recent squad (which walks earlier
    // documents, so the fallback path costs more reads), the same squad the
    // picker and submit read: without that, they could be neither autopicked
    // nor resolved.
    const missing = userTeams.filter((team) => !findCountingSubmission(submissions, team.userId, gameweek));
    const rosterByManager = new Map<string, AutopickCandidate['roster']>();
    for (const divisionId of [...new Set(missing.map((team) => team.divisionId))]) {
        const latestScored = await getLatestScoredGameweek(divisionId, gameweek);
        const divisionDoc = latestScored === null ? null : await getDivisionTeamsDocument(divisionId, latestScored);
        for (const team of missing.filter((candidate) => candidate.divisionId === divisionId)) {
            const roster = divisionDoc?.teams[team.userId]?.roster;
            if (roster) {
                rosterByManager.set(team.userId, roster);
            } else {
                const fallback = await getLatestTeamsForGameweek(divisionId, team.userId, gameweek);
                rosterByManager.set(team.userId, fallback ? fallback.roster : null);
            }
        }
    }
    const candidates: AutopickCandidate[] = missing.map((team) => ({
        manager: team.userId,
        division: team.divisionId,
        roster: rosterByManager.get(team.userId) ?? null,
    }));

    const now = clockNow();
    const outcome = planAutopicks({ candidates, submissions, cupConfig, round, gameweek, now });
    for (const row of outcome.rows) {
        await addCupSubmission(row);
    }

    const parts: string[] = [];
    if (outcome.autopicked.length > 0)
        parts.push(`Autopicked ${outcome.autopicked.length}: ${outcome.autopicked.join(', ')}`);
    for (const skip of outcome.skipped) {
        if (skip.reason !== 'already submitted') parts.push(`Skipped ${skip.manager} (${skip.reason})`);
    }
    if (parts.length === 0) return { success: true, message: 'Everyone has submitted for this round.' };
    return { success: true, message: `${parts.join('. ')}.` };
}
