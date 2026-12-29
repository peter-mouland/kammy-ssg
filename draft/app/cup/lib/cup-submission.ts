/* Location: app/cup/lib/cup-submission.ts */

import type { ManagerId } from '../../_shared/types/league-types';
import type { CupConfig, CupRound, ProcessedCupSheetData } from '../types/cup-types';
import { getOtherLegGameweek } from './cup-config';
import { findReusedPlayers } from './cup-rules';

/**
 * The latest submission that counts for a manager+gameweek — the single source
 * of truth shared by resolve, standings, autopick, the reuse ban, overview,
 * bracket scores and the submit page.
 *
 * Resubmits append a new row rather than overwriting, so the last valid match
 * wins and earlier rows stay on record as history. A `REJECTED` ('N') row is a
 * manual correction, not a team, so it is skipped: an earlier valid row still
 * stands, and a manager with only rejected rows reads as having no submission.
 */
export function findCountingSubmission(
    submissions: ProcessedCupSheetData[],
    manager: ManagerId,
    gameweek: number,
): ProcessedCupSheetData | undefined {
    for (let i = submissions.length - 1; i >= 0; i--) {
        const submission = submissions[i];
        if (submission?.manager === manager && submission.gameweek === gameweek && submission.status !== 'REJECTED') {
            return submission;
        }
    }
    return undefined;
}

export interface CupSubmissionValidation {
    valid: boolean;
    errors: string[];
}

/**
 * Deduplicate submissions to the latest counting (non-`REJECTED`) row per
 * manager+gameweek. Resubmits append rows, so later counting rows supersede
 * earlier ones while `REJECTED` ('N') rows are skipped so earlier valid rows
 * still stand.
 */
export function latestCountingSubmissions(submissions: ProcessedCupSheetData[]): ProcessedCupSheetData[] {
    const latestByKey = new Map<string, ProcessedCupSheetData>();
    for (const submission of submissions) {
        if (submission.status === 'REJECTED') continue;
        latestByKey.set(`${submission.manager}:${submission.gameweek}`, submission);
    }
    return [...latestByKey.values()];
}

/**
 * Players a manager cannot reuse in a league-stage gameweek: the counting picks
 * from every other league gameweek (rule 4.10, once across the group games).
 * Both directions — submitting gameweeks out of order cannot dodge the ban.
 */
export function findGroupUsedPlayers(
    submissions: ProcessedCupSheetData[],
    manager: ManagerId,
    cupConfig: CupConfig,
    gameweek: number,
): number[] {
    const used = new Set<number>();
    for (const other of cupConfig.league) {
        if (other === gameweek) continue;
        for (const code of findCountingSubmission(submissions, manager, other)?.players ?? []) {
            used.add(code);
        }
    }
    return [...used];
}

/**
 * Map of `playerCode -> gameweek` for every player a manager cannot reuse in
 * this round (the other leg of a two-legged knockout, or every other gameweek
 * of the league stage, rule 4.10). Empty for single-leg Final / play-off.
 */
export function findUsedPlayersByGameweek(
    submissions: ProcessedCupSheetData[],
    manager: ManagerId,
    cupConfig: CupConfig,
    round: CupRound,
): Record<number, number> {
    const usedByGameweek: Record<number, number> = {};
    const otherGameweek = getOtherLegGameweek(cupConfig, round);
    if (otherGameweek !== null) {
        for (const code of findCountingSubmission(submissions, manager, otherGameweek)?.players ?? []) {
            usedByGameweek[code] = otherGameweek;
        }
        return usedByGameweek;
    }
    if (round.stage === 'league') {
        for (const other of cupConfig.league) {
            if (other === round.gameweek) continue;
            for (const code of findCountingSubmission(submissions, manager, other)?.players ?? []) {
                usedByGameweek[code] = other;
            }
        }
    }
    return usedByGameweek;
}

/**
 * Players a manager cannot pick in this round.
 *
 * The single source for the submit path, the picker UI data and autopicks, so
 * the three cannot drift apart: the other leg's team in a two-legged round,
 * every other league gameweek's team (rule 4.10, once across the group games,
 * both directions), and nothing anywhere else (a play-off allows any four).
 */
export function findUsedPlayers(
    submissions: ProcessedCupSheetData[],
    manager: ManagerId,
    cupConfig: CupConfig,
    round: CupRound,
): number[] {
    return Object.keys(findUsedPlayersByGameweek(submissions, manager, cupConfig, round)).map(Number);
}

/**
 * Validate a manager's cup team selection against the round's rules:
 * - exactly the required number of players
 * - no duplicate picks
 * - every pick is in the manager's squad
 * - no player reused from elsewhere in the same stage (other leg, other group game)
 */
export function validateCupSubmission(params: {
    players: number[];
    playersRequired: number;
    squadCodes: number[];
    usedPlayers?: number[];
}): CupSubmissionValidation {
    const { players, playersRequired, squadCodes, usedPlayers = [] } = params;
    const errors: string[] = [];

    if (players.length !== playersRequired) {
        errors.push(`Select exactly ${playersRequired} players (you selected ${players.length}).`);
    }

    if (new Set(players).size !== players.length) {
        errors.push('You cannot pick the same player more than once.');
    }

    const squad = new Set(squadCodes);
    const notInSquad = players.filter((code) => !squad.has(code));
    if (notInSquad.length > 0) {
        errors.push(`These players are not in your squad: ${notInSquad.join(', ')}.`);
    }

    const reused = findReusedPlayers(players, usedPlayers);
    if (reused.length > 0) {
        errors.push(`These players were already used in this stage: ${reused.join(', ')}.`);
    }

    return { valid: errors.length === 0, errors };
}
