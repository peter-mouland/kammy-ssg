/* Location: app/cup/lib/autopick.ts */

import type { DivisionId, ManagerId } from '../../_shared/types/league-types';
import type { TeamRoster } from '../../_shared/types/squad-types';
import type { CupConfig, CupRound, ProcessedCupSheetData } from '../types/cup-types';
import { type CupSquadPlayer, getCupSquad } from './cup-squad';
import { AUTOPICK_ADMIN_REASON, findCountingSubmission, findUsedPlayers } from './cup-submission';

/**
 * Auto-select a manager's cup team when they miss a deadline: take the required
 * number of eligible players from their squad, excluding any already used in the
 * other leg of the round, chosen alphabetically for a deterministic result.
 * Returns fewer than required only if the squad can't supply enough.
 */
export function generateAutopick(
    squad: CupSquadPlayer[],
    playersRequired: number,
    usedPlayers: number[] = [],
): number[] {
    const used = new Set(usedPlayers);
    // Alphabetical by squad name. Squad names are FPL web_names, which are
    // effectively surnames — this is the rule 4.6 autopick.
    return squad
        .filter((player) => !used.has(player.code))
        .sort((a, b) => a.name.localeCompare(b.name))
        .slice(0, playersRequired)
        .map((player) => player.code);
}

export interface AutopickCandidate {
    manager: ManagerId;
    division: DivisionId;
    /** Null when the squad could not be loaded for this gameweek. */
    roster: TeamRoster | null;
}

export interface AutopickSkip {
    manager: ManagerId;
    reason: 'already submitted' | 'no squad found' | 'no eligible players';
}

export interface AutopickOutcome {
    /** Rows ready to append (rule 4.6 autopicks, marked as admin submissions). */
    rows: ProcessedCupSheetData[];
    autopicked: ManagerId[];
    skipped: AutopickSkip[];
}

/**
 * Plan autopicks (rule 4.6) for managers missing a submission in a round:
 * alphabetical picks from their squad, excluding players they cannot reuse
 * (the other leg, or earlier group games under rule 4.10).
 * Short squads still write what is available and are reported by the caller;
 * only an empty pick or a missing squad (or an existing submission) skips.
 */
export function planAutopicks(input: {
    candidates: AutopickCandidate[];
    submissions: ProcessedCupSheetData[];
    cupConfig: CupConfig;
    round: CupRound;
    gameweek: number;
    now: Date;
}): AutopickOutcome {
    const { candidates, submissions, cupConfig, round, gameweek, now } = input;
    const outcome: AutopickOutcome = { rows: [], autopicked: [], skipped: [] };

    for (const candidate of candidates) {
        if (findCountingSubmission(submissions, candidate.manager, gameweek)) {
            outcome.skipped.push({ manager: candidate.manager, reason: 'already submitted' });
            continue;
        }
        if (!candidate.roster) {
            outcome.skipped.push({ manager: candidate.manager, reason: 'no squad found' });
            continue;
        }
        const usedPlayers = findUsedPlayers(submissions, candidate.manager, cupConfig, round);
        const players = generateAutopick(getCupSquad(candidate.roster), round.playersRequired, usedPlayers);
        if (players.length === 0) {
            outcome.skipped.push({ manager: candidate.manager, reason: 'no eligible players' });
            continue;
        }
        outcome.rows.push({
            status: 'PENDING',
            timestamp: now,
            manager: candidate.manager,
            division: candidate.division,
            gameweek,
            stage: round.stage,
            leg: round.leg,
            players,
            submittedByAdmin: true,
            adminReason: AUTOPICK_ADMIN_REASON,
        });
        outcome.autopicked.push(candidate.manager);
    }

    return outcome;
}
