/* Location: app/cup/server/actions/submit-cup-team.action.ts */

import { fplApiCache } from '../../../_shared/lib/fpl/api-cache';
import { cupEligibleManagers } from '../../../_shared/lib/league-divisions';
import { readDivisions } from '../../../_shared/lib/sheets/divisions';
import { readUserTeams } from '../../../_shared/lib/sheets/user-teams';
import type { DivisionId } from '../../../_shared/types/league-types';
import { getRoundForGameweek } from '../../lib/cup-config';
import { isSubmissionOpen } from '../../lib/cup-deadlines';
import { CUP_STAGES, isKnockoutStage } from '../../lib/cup-rules';
import { findUsedPlayers, validateCupSubmission } from '../../lib/cup-submission';
import { isManagerInStageDraw, openPlayoffRounds } from '../../lib/knockout';
import type { CupRound, CupStageId, ProcessedCupSheetData } from '../../types/cup-types';
import { addCupSubmission, readCupBracket, readCupConfig, readCupSubmissions } from '../cup-sheets';
import { getProjectedCupSquad } from '../cup-squad.server';

export interface CupSubmissionResult {
    success: boolean;
    error?: string;
    message?: string;
}

/**
 * Handle a cup team submission: re-validate against the round rules server-side
 * (never trust the client), then append it to the Cup sheet as PENDING.
 */
export async function handleCupSubmission(input: {
    manager: string;
    division: DivisionId;
    gameweek: number;
    players: number[];
}): Promise<CupSubmissionResult> {
    const { manager, division, gameweek, players } = input;

    if (!manager || !division || !gameweek) {
        return { success: false, error: 'Missing manager, division or gameweek.' };
    }

    const [cupConfig, submissions] = await Promise.all([readCupConfig(), readCupSubmissions()]);
    const configRound = getRoundForGameweek(cupConfig, gameweek);
    // Only read the bracket when checking a knockout draw or looking up a
    // play-off round; do not swallow transient bracket read errors there.
    const bracket = configRound?.stage === 'league' ? [] : await readCupBracket();
    // Play-off ties (rule 4.8) are submitted outside the config: any four
    // players, but only while the tie is still open.
    const round: CupRound | null =
        configRound ?? openPlayoffRounds(bracket, manager).find((r) => r.gameweek === gameweek) ?? null;
    if (!round) {
        return { success: false, error: `Gameweek ${gameweek} is not part of the cup.` };
    }

    // The window has to be enforced HERE, not just in the UI. The submit button is
    // disabled once the deadline passes, but a direct POST ignores that -- and once the
    // deadline has passed everyone else's squads are revealed, so a late submission
    // could be picked with full knowledge of the opposition. That is the whole
    // visibility mechanic defeated. See issue #60.
    //
    // Checked before the squad lookup so a doomed request never reaches Firestore, and
    // fails CLOSED: a gameweek missing from the calendar is refused, not waved through.
    const events = await fplApiCache.getFplEvents();
    const gameweekData = events.find((event) => event.fplEvent.id === gameweek);
    if (!gameweekData || !isSubmissionOpen(gameweekData)) {
        return { success: false, error: 'The submission window for this round has closed.' };
    }

    // Verify the manager belongs to a cup-eligible division (e.g. excludes Great Scott).
    const [allUserTeams, divisions] = await Promise.all([readUserTeams(), readDivisions()]);
    const eligible = cupEligibleManagers(allUserTeams, divisions);
    const eligibleTeam = eligible.find((t) => t.userId === manager);
    if (!eligibleTeam) {
        return { success: false, error: 'You are not entered in the cup.' };
    }

    // In knockout stages, only managers paired on the bracket for that stage may submit.
    if (isKnockoutStage(round.stage) && !isManagerInStageDraw(bracket, round.stage, manager)) {
        return { success: false, error: `You are not in the ${CUP_STAGES[round.stage].label} draw.` };
    }

    // Use the exact same projected squad helper as the picker: latest committed
    // squad plus valid pending open-gameweek transfers/swaps/trades/loans.
    const selectionGameweekData = (await fplApiCache.getSelectionGameweekData()) ?? null;
    const projected = await getProjectedCupSquad({
        divisionId: eligibleTeam.divisionId,
        managerId: manager,
        roundGameweek: gameweek,
        selectionGameweekData,
    });
    if (!projected) {
        return { success: false, error: 'Could not find your squad for this gameweek.' };
    }
    const squadCodes = projected.squad.map((player) => player.code);

    // The ban works in both directions: a leg-1 submission made after leg 2 must
    // respect leg 2's players just as much as the reverse.
    const usedPlayers = findUsedPlayers(submissions, manager, cupConfig, round);

    const validation = validateCupSubmission({
        players,
        playersRequired: round.playersRequired,
        squadCodes,
        usedPlayers,
    });
    if (!validation.valid) {
        return { success: false, error: validation.errors.join(' ') };
    }

    const submission: ProcessedCupSheetData = {
        status: 'PENDING',
        timestamp: new Date(),
        manager,
        division: eligibleTeam.divisionId,
        gameweek,
        stage: round.stage as CupStageId,
        leg: round.leg,
        players,
        submittedByAdmin: false,
        adminReason: '',
    };

    await addCupSubmission(submission);
    return { success: true, message: 'Cup team submitted.' };
}
