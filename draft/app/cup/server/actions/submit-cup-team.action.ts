/* Location: app/cup/server/actions/submit-cup-team.action.ts */

import { fplApiCache } from '../../../_shared/lib/fpl/api-cache';
import { cupEligibleManagers } from '../../../_shared/lib/league-divisions';
import { readDivisions } from '../../../_shared/lib/sheets/divisions';
import { readUserTeams } from '../../../_shared/lib/sheets/user-teams';
import type { DivisionId } from '../../../_shared/types/league-types';
import { getRoundForGameweek } from '../../lib/cup-config';
import { evaluateSubmissionWindow, isDeadlinePassed } from '../../lib/cup-deadlines';
import { CUP_STAGES } from '../../lib/cup-rules';
import { buildCupCatalogPlayers } from '../../lib/cup-squad';
import { findUsedPlayers, formatOutOfSquadReason, validateCupSubmission } from '../../lib/cup-submission';
import { openPlayoffRounds } from '../../lib/knockout';
import type { CupRound, CupStageId, ProcessedCupSheetData } from '../../types/cup-types';
import { addCupSubmission, readCupBracket, readCupConfig, readCupSubmissions } from '../cup-sheets';
import { getProjectedCupSquad } from '../cup-squad.server';

export interface CupSubmissionResult {
    success: boolean;
    error?: string;
    message?: string;
    submissionId?: string;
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
    if (!gameweekData) {
        return { success: false, error: 'The submission window for this round has closed.' };
    }
    const window = evaluateSubmissionWindow({ round, gameweek: gameweekData, bracket, manager });
    if (window.closedReason === 'deadline_passed') {
        return { success: false, error: 'The submission window for this round has closed.' };
    }

    // Verify the manager belongs to a cup-eligible division (e.g. excludes Great Scott).
    const [allUserTeams, divisions] = await Promise.all([readUserTeams(), readDivisions()]);
    const eligible = cupEligibleManagers(allUserTeams, divisions);
    const eligibleTeam = eligible.find((t) => t.userId === manager);
    if (!eligibleTeam) {
        return { success: false, error: 'You are not entered in the cup.' };
    }

    // Knockout/play-off stages stay closed until drawn on the bracket, and only
    // managers paired in that stage may submit.
    if (window.closedReason === 'stage_not_open') {
        return {
            success: false,
            error: `Submissions for ${CUP_STAGES[round.stage].label} are not open yet — the draw hasn't been made.`,
        };
    }
    if (window.closedReason === 'not_in_draw') {
        return { success: false, error: `You are not in the ${CUP_STAGES[round.stage].label} draw.` };
    }

    // Use the exact same projected squad helper and league player catalog as the
    // picker so both agree on in-squad picks and All Players fallback picks.
    const [selectionGameweekData, fplPlayersByCode] = await Promise.all([
        fplApiCache.getSelectionGameweekData().then((gw) => gw ?? null),
        fplApiCache.getPlayersByCode().catch(() => ({})),
    ]);
    const projected = await getProjectedCupSquad({
        divisionId: eligibleTeam.divisionId,
        managerId: manager,
        roundGameweek: gameweek,
        selectionGameweekData,
    });
    const catalogPlayers = buildCupCatalogPlayers(fplPlayersByCode);
    if (!projected && catalogPlayers.length === 0) {
        return { success: false, error: 'Could not find your squad for this gameweek.' };
    }
    const squadCodes = projected ? projected.squad.map((player) => player.code) : [];
    const catalogCodes = catalogPlayers.length > 0 ? catalogPlayers.map((player) => player.code) : undefined;

    // The ban works in both directions: a leg-1 submission made after leg 2 must
    // respect leg 2's players just as much as the reverse. Split revealed (deadline
    // passed) from unrevealed stage submissions so validation errors never echo
    // player codes from a round whose picks are still hidden.
    const eventByGameweek = new Map(events.map((event) => [event.fplEvent.id, event]));
    const revealedSubmissions = submissions.filter((submission) => {
        const otherEvent = eventByGameweek.get(submission.gameweek);
        return otherEvent !== undefined && isDeadlinePassed(otherEvent);
    });
    const unrevealedSubmissions = submissions.filter((submission) => {
        const otherEvent = eventByGameweek.get(submission.gameweek);
        return otherEvent === undefined || !isDeadlinePassed(otherEvent);
    });
    const usedPlayers = findUsedPlayers(revealedSubmissions, manager, cupConfig, round);
    const hiddenUsedPlayers = findUsedPlayers(unrevealedSubmissions, manager, cupConfig, round);

    const validation = validateCupSubmission({
        players,
        playersRequired: round.playersRequired,
        squadCodes,
        catalogCodes,
        usedPlayers,
        hiddenUsedPlayers,
    });
    if (!validation.valid) {
        return { success: false, error: validation.errors.join(' ') };
    }

    const nameByCode = new Map(catalogPlayers.map((player) => [player.code, player.name]));
    const adminReason = formatOutOfSquadReason(validation.outOfSquadPlayers, nameByCode);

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
        adminReason,
    };

    await addCupSubmission(submission);
    const outOfSquadCount = validation.outOfSquadPlayers.length;
    return {
        success: true,
        submissionId: crypto.randomUUID(),
        message:
            outOfSquadCount > 0
                ? `Cup team submitted (flagged for admin review — includes ${
                      outOfSquadCount === 1 ? 'a player' : `${outOfSquadCount} players`
                  } outside your loaded squad). Picks stay hidden until the deadline — submit again any time to replace them.`
                : 'Cup team submitted. Picks stay hidden until the deadline — submit again any time to replace them.',
    };
}
