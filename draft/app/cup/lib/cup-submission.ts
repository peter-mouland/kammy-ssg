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
    /** Valid catalog picks not present in the manager's loaded squad (flagged in AdminReason for review). */
    outOfSquadPlayers: number[];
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
    return Object.keys(
        findUsedPlayersByGameweek(submissions, manager, cupConfig, {
            stage: 'league',
            leg: 1,
            gameweek,
            playersRequired: 4,
            twoLegged: false,
        }),
    ).map(Number);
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
 * - every pick is in the manager's squad (or in `catalogCodes` when the
 *   full-player-list fallback is available, in which case out-of-squad picks
 *   are reported in `outOfSquadPlayers` so admins can verify them at deadline)
 * - no player reused from elsewhere in the same stage (other leg, other group game)
 */
export function validateCupSubmission(params: {
    players: number[];
    playersRequired: number;
    squadCodes: number[];
    /** All valid league player codes; when provided, out-of-squad catalog picks are allowed and flagged. */
    catalogCodes?: number[];
    /** Players used in completed (revealed) stage rounds — safe to name in validation errors. */
    usedPlayers?: number[];
    /** Players used in unrevealed (still-open) stage rounds — enforced without echoing codes. */
    hiddenUsedPlayers?: number[];
}): CupSubmissionValidation {
    const { players, playersRequired, squadCodes, catalogCodes, usedPlayers = [], hiddenUsedPlayers = [] } = params;
    const errors: string[] = [];

    if (players.length !== playersRequired) {
        errors.push(`Select exactly ${playersRequired} players (you selected ${players.length}).`);
    }

    if (new Set(players).size !== players.length) {
        errors.push('You cannot pick the same player more than once.');
    }

    const squad = new Set(squadCodes);
    let outOfSquadPlayers: number[] = [];

    if (catalogCodes && catalogCodes.length > 0) {
        const catalog = new Set(catalogCodes);
        const unknown = players.filter((code) => !squad.has(code) && !catalog.has(code));
        if (unknown.length > 0) {
            errors.push(`These players were not found in the player list: ${unknown.join(', ')}.`);
        }
        outOfSquadPlayers = players.filter((code) => !squad.has(code) && catalog.has(code));
    } else {
        const notInSquad = players.filter((code) => !squad.has(code));
        if (notInSquad.length > 0) {
            errors.push(`These players are not in your squad: ${notInSquad.join(', ')}.`);
        }
    }

    const reused = findReusedPlayers(players, usedPlayers);
    if (reused.length > 0) {
        errors.push(`These players were already used in this stage: ${reused.join(', ')}.`);
    }

    // Only check unrevealed-round reuse once basic shape/membership rules pass
    // (blocking non-mutating bulk/duplicate probes) and never echo colliding codes.
    if (errors.length === 0 && hiddenUsedPlayers.length > 0) {
        const reusedHidden = findReusedPlayers(players, hiddenUsedPlayers);
        if (reusedHidden.length > 0) {
            errors.push('One or more selected players are already used in another round of this stage.');
        }
    }

    return { valid: errors.length === 0, errors, outOfSquadPlayers };
}

/**
 * Format the audit note written to `AdminReason` when a manager submits players
 * from the full-player-list fallback that are not in their loaded squad.
 */
export function formatOutOfSquadReason(outOfSquadPlayers: number[], nameByCode: Map<number, string>): string {
    if (outOfSquadPlayers.length === 0) return '';
    const labels = outOfSquadPlayers.map((code) => {
        const name = nameByCode.get(code);
        return name ? `${name} (${code})` : String(code);
    });
    return `Out-of-squad pick: ${labels.join(', ')}`;
}

/** Audit reason written to `AdminReason` for rule 4.6 auto-generated submissions. */
export const AUTOPICK_ADMIN_REASON = 'autopick';

/** Whether a submission was auto-generated for a manager who missed the deadline (rule 4.6). */
export function isAutopickSubmission(submission: Pick<ProcessedCupSheetData, 'adminReason'>): boolean {
    return (submission.adminReason ?? '').trim().toLowerCase() === AUTOPICK_ADMIN_REASON;
}
