/* Location: app/cup/lib/cup-config.ts */

import type { CupConfigRow } from '../../_shared/types/sheets-types';
import type { CupGameweekOption, CupStageTab } from '../types/cup-page-types';
import type { CupConfig, CupMatchup, CupRound, CupStageId } from '../types/cup-types';
import { CUP_STAGES } from './cup-rules';

const TWO_LEGGED_STAGES = ['r16', 'qf', 'sf'] as const;

/**
 * Expand an admin CupConfig into the ordered list of concrete rounds, one per
 * gameweek played. This is the bridge between "which gameweek is which stage"
 * (config) and everything that keys off a single gameweek.
 */
export function resolveCupRounds(config: CupConfig): CupRound[] {
    const rounds: CupRound[] = [];

    for (const gameweek of config.league) {
        rounds.push({
            stage: 'league',
            leg: 1,
            gameweek,
            playersRequired: CUP_STAGES.league.playersRequired,
            twoLegged: false,
        });
    }

    for (const stage of TWO_LEGGED_STAGES) {
        const [leg1, leg2] = config[stage];
        rounds.push({
            stage,
            leg: 1,
            gameweek: leg1,
            playersRequired: CUP_STAGES[stage].playersRequired,
            twoLegged: true,
        });
        rounds.push({
            stage,
            leg: 2,
            gameweek: leg2,
            playersRequired: CUP_STAGES[stage].playersRequired,
            twoLegged: true,
        });
    }

    rounds.push({
        stage: 'final',
        leg: 1,
        gameweek: config.final,
        playersRequired: CUP_STAGES.final.playersRequired,
        twoLegged: false,
    });

    return rounds;
}

/**
 * The gameweek picker label: "R16 L2 · GW4", "Final · GW10", "Play-off · GW11".
 * One builder for the admin and submit pickers so they read alike.
 */
export function gameweekOptionLabel(round: CupRound): string {
    return `${CUP_STAGES[round.stage].label}${round.twoLegged ? ` L${round.leg}` : ''} · GW${round.gameweek}`;
}

/**
 * Combine configured cup rounds and extra (play-off) rounds into deduplicated
 * selector options sorted ascending by gameweek. Configured rounds win if an
 * extra round shares the same gameweek.
 */
export function buildGameweekOptions(cupConfig: CupConfig, extraRounds: CupRound[] = []): CupGameweekOption[] {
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

/** True when a configured gameweek number is a valid positive integer. */
export function isValidGameweek(gameweek: number): boolean {
    return Number.isInteger(gameweek) && gameweek > 0;
}

/** Sorted, deduplicated valid league-stage gameweeks from the cup config. */
export function getLeagueGameweeks(config: CupConfig): number[] {
    return [...new Set(config.league.filter(isValidGameweek))].sort((a, b) => a - b);
}

/**
 * Ordered stage tabs for the persistent `/cup` navigation bar: League Stage,
 * configured knockout stages (R16, QF, SF, Final), and Play-off when play-off
 * ties exist on the bracket.
 */
export function buildCupStageTabs(cupConfig: CupConfig, bracket: CupMatchup[] = []): CupStageTab[] {
    const tabs: CupStageTab[] = [];
    const leagueGws = getLeagueGameweeks(cupConfig);
    if (leagueGws.length > 0) {
        tabs.push({ stage: 'league', label: CUP_STAGES.league.label, gameweeks: leagueGws, hasDraw: true });
    }

    for (const stage of TWO_LEGGED_STAGES) {
        const gws = [...new Set(cupConfig[stage].filter(isValidGameweek))];
        if (gws.length > 0) {
            tabs.push({
                stage,
                label: CUP_STAGES[stage].label,
                gameweeks: gws,
                hasDraw: bracket.some((matchup) => matchup.stage === stage),
            });
        }
    }

    if (isValidGameweek(cupConfig.final)) {
        tabs.push({
            stage: 'final',
            label: CUP_STAGES.final.label,
            gameweeks: [cupConfig.final],
            hasDraw: bracket.some((matchup) => matchup.stage === 'final'),
        });
    }

    const playoffGws = [
        ...new Set(
            bracket
                .filter((matchup) => matchup.stage === 'playoff' && matchup.gameweek !== undefined)
                .map((matchup) => matchup.gameweek as number)
                .filter(isValidGameweek),
        ),
    ].sort((a, b) => a - b);
    if (playoffGws.length > 0) {
        tabs.push({ stage: 'playoff', label: CUP_STAGES.playoff.label, gameweeks: playoffGws, hasDraw: true });
    }

    return tabs;
}

/**
 * The round (stage + leg) played in a given gameweek, if any. `extraRounds`
 * covers rounds outside the config — play-off ties carry their own gameweek.
 */
export function getRoundForGameweek(
    config: CupConfig,
    gameweek: number,
    extraRounds: CupRound[] = [],
): CupRound | null {
    return (
        resolveCupRounds(config).find((round) => round.gameweek === gameweek) ??
        extraRounds.find((round) => round.gameweek === gameweek) ??
        null
    );
}

/** The gameweek a given stage/leg is played in, if configured. */
export function getGameweekForStage(config: CupConfig, stage: CupStageId, leg = 1): number | null {
    const round = resolveCupRounds(config).find((r) => r.stage === stage && r.leg === leg);
    return round ? round.gameweek : null;
}

/**
 * The gameweek of the other leg of a two-legged round, for the reuse ban.
 * Works in both directions: a leg-1 submission made after leg 2 must respect
 * leg 2's players just as much as the reverse. Null for single-leg stages.
 */
export function getOtherLegGameweek(config: CupConfig, round: CupRound): number | null {
    if (!round.twoLegged) return null;
    return getGameweekForStage(config, round.stage, round.leg === 1 ? 2 : 1);
}

/**
 * All gameweeks belonging to `round`'s stage:
 * - League: deduplicated and sorted ascending (e.g. `[12, 14, 15]`).
 * - Two-legged knockouts (`r16`/`qf`/`sf`): deduplicated in configured `[leg1, leg2]`
 *   order so `L1`/`L2` column labels always agree with `resolveCupRounds`.
 * - Final / play-off: the single gameweek.
 */
export function getStageGameweeks(config: CupConfig, round: CupRound): number[] {
    if (round.stage === 'league') {
        return getLeagueGameweeks(config);
    }
    if (round.stage === 'r16' || round.stage === 'qf' || round.stage === 'sf') {
        return [...new Set(config[round.stage].filter(isValidGameweek))];
    }
    if (round.stage === 'final') {
        return isValidGameweek(config.final) ? [config.final] : [];
    }
    return [round.gameweek];
}

/**
 * Config is stored in the sheet as simple key/value rows so an admin can edit
 * it by hand if needed. These pure helpers convert between that flat form and
 * the typed CupConfig, and are unit-tested independently of the sheet client.
 */
export type { CupConfigRow };

const STRICT_POSITIVE_INT = /^\d+$/;

function parseStrictPositiveInt(raw: string): number | null {
    const trimmed = raw.trim();
    if (!STRICT_POSITIVE_INT.test(trimmed)) return null;
    const parsed = Number.parseInt(trimmed, 10);
    return parsed > 0 ? parsed : null;
}

/**
 * Parse a comma-separated list of positive integer gameweeks strictly, returning
 * `null` if empty or if any token contains non-digit characters (e.g. `"3, foo, 4"` or `"5a"`).
 */
export function parseStrictGameweekList(value: string): number[] | null {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const result: number[] = [];
    for (const part of trimmed.split(',')) {
        const parsed = parseStrictPositiveInt(part);
        if (parsed === null) return null;
        result.push(parsed);
    }
    return result;
}

export type CupConfigValidationResult =
    | {
          valid: true;
          gameweeks: {
              league: number[];
              r16: [number, number];
              qf: [number, number];
              sf: [number, number];
              final: number;
          };
      }
    | { valid: false; error: string };

/** Validate raw admin form strings before saving CupConfig gameweeks. */
export function parseAndValidateCupConfigForm(fields: {
    league: string;
    r16: string;
    qf: string;
    sf: string;
    final: string;
}): CupConfigValidationResult {
    const league = parseStrictGameweekList(fields.league);
    if (!league || league.length === 0) {
        return { valid: false, error: 'Enter at least one valid gameweek for the league stage.' };
    }

    const r16 = parseStrictGameweekList(fields.r16);
    if (!r16 || r16.length !== 2) {
        return { valid: false, error: 'Round of 16 needs exactly two valid gameweeks (leg 1, leg 2).' };
    }
    const qf = parseStrictGameweekList(fields.qf);
    if (!qf || qf.length !== 2) {
        return { valid: false, error: 'Quarter Final needs exactly two valid gameweeks (leg 1, leg 2).' };
    }
    const sf = parseStrictGameweekList(fields.sf);
    if (!sf || sf.length !== 2) {
        return { valid: false, error: 'Semi Final needs exactly two valid gameweeks (leg 1, leg 2).' };
    }

    const final = parseStrictPositiveInt(fields.final);
    if (final === null) {
        return { valid: false, error: 'Enter a valid gameweek for the final.' };
    }

    const all = [...league, ...r16, ...qf, ...sf, final];
    if (new Set(all).size !== all.length) {
        return { valid: false, error: 'Each cup round must use a distinct gameweek.' };
    }

    return {
        valid: true,
        gameweeks: {
            league,
            r16: [r16[0] as number, r16[1] as number],
            qf: [qf[0] as number, qf[1] as number],
            sf: [sf[0] as number, sf[1] as number],
            final,
        },
    };
}

function parseGameweekList(value: string): number[] {
    return value
        .split(',')
        .map((part) => Number.parseInt(part.trim(), 10))
        .filter((n) => !Number.isNaN(n));
}

function parseLeggedPair(value: string): [number, number] {
    const gameweeks = parseGameweekList(value);
    return [gameweeks[0] ?? Number.NaN, gameweeks[1] ?? Number.NaN];
}

export function parseCupConfig(rows: CupConfigRow[]): CupConfig {
    const byKey = new Map(rows.map((row) => [row.key.trim().toLowerCase(), row.value]));
    const get = (key: string): string => byKey.get(key) ?? '';

    return {
        season: get('season'),
        league: parseGameweekList(get('league')),
        r16: parseLeggedPair(get('r16')),
        qf: parseLeggedPair(get('qf')),
        sf: parseLeggedPair(get('sf')),
        final: Number.parseInt(get('final').trim(), 10),
        leagueSize: Number.parseInt(get('leaguesize').trim(), 10) || 0,
        // One league per chunk: managers comma-separated, leagues semicolon-separated.
        leagues: get('leagues')
            .split(';')
            .map((league) =>
                league
                    .split(',')
                    .map((manager) => manager.trim())
                    .filter(Boolean),
            )
            .filter((league) => league.length > 0),
    };
}

export function serializeCupConfig(config: CupConfig): CupConfigRow[] {
    return [
        { key: 'season', value: config.season },
        { key: 'league', value: config.league.join(',') },
        { key: 'r16', value: config.r16.join(',') },
        { key: 'qf', value: config.qf.join(',') },
        { key: 'sf', value: config.sf.join(',') },
        { key: 'final', value: String(config.final) },
        { key: 'leagueSize', value: String(config.leagueSize ?? 0) },
        { key: 'leagues', value: (config.leagues ?? []).map((league) => league.join(',')).join(';') },
    ];
}
