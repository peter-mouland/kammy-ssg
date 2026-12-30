/* Location: app/cup/lib/cup-scoring.ts */

import type { EnhancedPlayerData } from '../../_shared/types/player-types';
import type { CupRevealedPick } from '../types/cup-page-types';

/**
 * Cup scoring reuses the site's existing per-player league points (the
 * `player-gw-points` sheet, columns `gw-1`, `gw-2`, …). We never recompute
 * points here, so there is a single source of truth and no double counting.
 */

export interface PlayerPointsRow {
    playerCode: number;
    [key: string]: string | number;
}

function toNumber(value: string | number | undefined): number {
    if (typeof value === 'number') return value;
    if (typeof value === 'string') {
        const parsed = Number.parseFloat(value);
        return Number.isNaN(parsed) ? 0 : parsed;
    }
    return 0;
}

/**
 * Build a code -> points map for a single gameweek. Double gameweeks store a
 * second value under `gw-N-b`, so both are summed.
 */
export function buildGameweekPointsMap(rows: PlayerPointsRow[], gameweek: number): Map<number, number> {
    const base = `gw-${gameweek}`;
    const second = `gw-${gameweek}-b`;
    const map = new Map<number, number>();
    for (const row of rows) {
        // playerCode may arrive as a string from the sheet; submission codes are
        // numbers, so key the map by Number to keep lookups matching.
        map.set(Number(row.playerCode), toNumber(row[base]) + toNumber(row[second]));
    }
    return map;
}

function isNumericPointValue(value: string | number | undefined): boolean {
    if (typeof value === 'number') return Number.isFinite(value);
    if (typeof value === 'string') {
        const trimmed = value.trim();
        return trimmed !== '' && Number.isFinite(Number(trimmed));
    }
    return false;
}

/**
 * Whether `player-gw-points` contains processed scores for this gameweek.
 * Used by tie resolution (#204): FPL marking a gameweek finished proves the
 * matches were played, not that our points sheet has been generated yet.
 */
export function hasGameweekPoints(rows: PlayerPointsRow[], gameweek: number): boolean {
    const base = `gw-${gameweek}`;
    const second = `gw-${gameweek}-b`;
    return rows.some((row) => isNumericPointValue(row[base]) || isNumericPointValue(row[second]));
}

/**
 * Build a playerCode -> webName lookup from `player-gw-points` rows and FPL
 * player data so revealed cup picks display readable names even before the
 * points sheet has been generated or for players missing from it.
 */
export function buildPlayerNameMap(
    rows: PlayerPointsRow[],
    fplPlayersByCode?: Record<number, Partial<EnhancedPlayerData>>,
): Map<number, string> {
    const map = new Map<number, string>();
    if (fplPlayersByCode) {
        for (const [code, player] of Object.entries(fplPlayersByCode)) {
            const name = typeof player?.web_name === 'string' ? player.web_name.trim() : '';
            const numericCode = Number(code);
            if (name && Number.isFinite(numericCode)) map.set(numericCode, name);
        }
    }
    for (const row of rows) {
        const name = typeof row.webName === 'string' ? row.webName.trim() : '';
        if (name) map.set(Number(row.playerCode), name);
    }
    return map;
}

/** Resolve picked player codes into displayable picks in rank order. */
export function buildRevealedPicks(
    players: number[],
    playerNameByCode: Map<number, string>,
    pointsByCode: Map<number, number>,
): CupRevealedPick[] {
    return players.map((code) => ({
        code,
        name: playerNameByCode.get(code) ?? `#${code}`,
        points: pointsByCode.get(code) ?? 0,
    }));
}

/** Total points for a submission = sum of its players' league points that gameweek. */
export function scoreSubmission(players: number[], pointsByCode: Map<number, number>): number {
    return players.reduce((total, code) => total + (pointsByCode.get(code) ?? 0), 0);
}

export interface CupPointsSummary {
    playerCount: number;
    latestGameweek: number | null;
}

const GW_COLUMN_PATTERN = /^gw-(\d+)(?:-b)?$/;

/**
 * Summarize the `player-gw-points` sheet for the Cup Admin panel: how many
 * players are stored and the highest gameweek column with at least one numeric
 * score (ignoring blank cells, matching `hasGameweekPoints`).
 */
export function summarizePointsSheet(rows: PlayerPointsRow[]): CupPointsSummary {
    let latestGameweek: number | null = null;
    for (const row of rows) {
        for (const [key, value] of Object.entries(row)) {
            const match = GW_COLUMN_PATTERN.exec(key);
            if (!match || !isNumericPointValue(value)) continue;
            const gameweek = Number.parseInt(match[1], 10);
            if (latestGameweek === null || gameweek > latestGameweek) {
                latestGameweek = gameweek;
            }
        }
    }
    return { playerCount: rows.length, latestGameweek };
}
