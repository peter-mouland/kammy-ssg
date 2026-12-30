/* Location: app/cup/lib/cup-config.test.ts */

import { describe, expect, it } from 'vitest';
import type { CupConfig, CupRound } from '../types/cup-types';
import {
    buildCupStageTabs,
    buildGameweekOptions,
    getGameweekForStage,
    getOtherLegGameweek,
    getRoundForGameweek,
    getStageGameweeks,
    parseAndValidateCupConfigForm,
    parseCupConfig,
    parseStrictGameweekList,
    resolveCupRounds,
    serializeCupConfig,
} from './cup-config';

const CONFIG: CupConfig = {
    season: '2526',
    league: [21, 22, 23],
    r16: [24, 25],
    qf: [27, 28],
    sf: [30, 32],
    final: 33,
    leagueSize: 2,
    leagues: [['ann', 'bob'], ['cat']],
};

describe('resolveCupRounds', () => {
    it('flattens the config into one round per gameweek played', () => {
        const rounds = resolveCupRounds(CONFIG);
        // 3 league + 2 + 2 + 2 knockout legs + 1 final = 10
        expect(rounds).toHaveLength(10);
        expect(rounds.map((r) => r.gameweek)).toEqual([21, 22, 23, 24, 25, 27, 28, 30, 32, 33]);
    });

    it('carries the correct players-required and leg numbers per stage', () => {
        const rounds = resolveCupRounds(CONFIG);
        const final = rounds.find((r) => r.stage === 'final');
        expect(final).toMatchObject({ gameweek: 33, leg: 1, playersRequired: 6, twoLegged: false });

        const r16Leg2 = rounds.find((r) => r.stage === 'r16' && r.leg === 2);
        expect(r16Leg2).toMatchObject({ gameweek: 25, playersRequired: 4, twoLegged: true });
    });
});

describe('gameweek <-> stage lookups', () => {
    it('finds the round played in a gameweek', () => {
        expect(getRoundForGameweek(CONFIG, 27)).toMatchObject({ stage: 'qf', leg: 1 });
        expect(getRoundForGameweek(CONFIG, 99)).toBeNull();
    });

    it('finds extra rounds outside the config, such as play-offs', () => {
        const playoff: CupRound = { stage: 'playoff', leg: 1, gameweek: 35, playersRequired: 4, twoLegged: false };
        expect(getRoundForGameweek(CONFIG, 35, [playoff])).toMatchObject({ stage: 'playoff', gameweek: 35 });
        expect(getRoundForGameweek(CONFIG, 35)).toBeNull();
    });

    it('finds the gameweek for a stage/leg', () => {
        expect(getGameweekForStage(CONFIG, 'sf', 2)).toBe(32);
        expect(getGameweekForStage(CONFIG, 'final')).toBe(33);
        expect(getGameweekForStage(CONFIG, 'qf', 3)).toBeNull();
    });
});

describe('getOtherLegGameweek', () => {
    const leg = (stage: CupRound['stage'], legNum: number, gameweek: number): CupRound => ({
        stage,
        leg: legNum,
        gameweek,
        playersRequired: 4,
        twoLegged: true,
    });

    it('returns the other leg in both directions', () => {
        expect(getOtherLegGameweek(CONFIG, leg('r16', 1, 24))).toBe(25);
        expect(getOtherLegGameweek(CONFIG, leg('r16', 2, 25))).toBe(24);
    });

    it('returns null for single-leg stages', () => {
        expect(
            getOtherLegGameweek(CONFIG, {
                stage: 'league',
                leg: 1,
                gameweek: 21,
                playersRequired: 4,
                twoLegged: false,
            }),
        ).toBeNull();
        expect(
            getOtherLegGameweek(CONFIG, { stage: 'final', leg: 1, gameweek: 33, playersRequired: 6, twoLegged: false }),
        ).toBeNull();
    });
});

describe('parseStrictGameweekList and parseAndValidateCupConfigForm', () => {
    it('rejects non-digit tokens, empty tokens, and non-positive numbers', () => {
        expect(parseStrictGameweekList('3, 4')).toEqual([3, 4]);
        expect(parseStrictGameweekList('3, foo, 4')).toBeNull();
        expect(parseStrictGameweekList('5a, 6')).toBeNull();
        expect(parseStrictGameweekList('3,,4')).toBeNull();
        expect(parseStrictGameweekList('0, 1')).toBeNull();
        expect(parseStrictGameweekList('-2, 3')).toBeNull();
        expect(parseStrictGameweekList('')).toBeNull();
    });

    it('validates complete distinct gameweek configs and rejects invalid fields', () => {
        const valid = parseAndValidateCupConfigForm({
            league: '1, 2, 3',
            r16: '4, 5',
            qf: '6, 7',
            sf: '8, 9',
            final: '10',
        });
        expect(valid).toEqual({
            valid: true,
            gameweeks: { league: [1, 2, 3], r16: [4, 5], qf: [6, 7], sf: [8, 9], final: 10 },
        });

        expect(
            parseAndValidateCupConfigForm({ league: '3, foo, 4', r16: '5,6', qf: '7,8', sf: '9,10', final: '11' }),
        ).toMatchObject({ valid: false });
        expect(
            parseAndValidateCupConfigForm({ league: '3,4', r16: '5a,6', qf: '7,8', sf: '9,10', final: '11' }),
        ).toMatchObject({ valid: false });
        expect(
            parseAndValidateCupConfigForm({ league: '3,4', r16: '5,6', qf: '7,8', sf: '9,10', final: '0' }),
        ).toMatchObject({ valid: false });
        expect(
            parseAndValidateCupConfigForm({ league: '3,4', r16: '4,6', qf: '7,8', sf: '9,10', final: '11' }),
        ).toMatchObject({ valid: false });
    });
});

describe('parse/serialize config rows (sheet round-trip)', () => {
    it('parses key/value rows into a typed config', () => {
        const parsed = parseCupConfig([
            { key: 'season', value: '2526' },
            { key: 'league', value: '21, 22, 23' },
            { key: 'r16', value: '24,25' },
            { key: 'qf', value: '27,28' },
            { key: 'sf', value: '30,32' },
            { key: 'final', value: '33' },
            { key: 'leagueSize', value: '2' },
            { key: 'leagues', value: 'ann,bob;cat' },
        ]);
        expect(parsed).toEqual(CONFIG);
    });

    it('defaults league generation fields when older rows do not have them', () => {
        const parsed = parseCupConfig([{ key: 'season', value: '2526' }]);

        expect(parsed.leagueSize).toBe(0);
        expect(parsed.leagues).toEqual([]);
    });

    it('round-trips through serialize -> parse unchanged', () => {
        expect(parseCupConfig(serializeCupConfig(CONFIG))).toEqual(CONFIG);
    });
});

describe('getStageGameweeks', () => {
    it('returns sorted deduplicated league gameweeks, configured knockout leg pairs, final, and play-off gameweeks', () => {
        expect(
            getStageGameweeks(
                { ...CONFIG, league: [23, 21, 21, 22] },
                { stage: 'league', leg: 1, gameweek: 22, playersRequired: 4, twoLegged: false },
            ),
        ).toEqual([21, 22, 23]);
        // Preserves configured [leg1, leg2] order so L1/L2 column labels match resolveCupRounds.
        expect(
            getStageGameweeks(
                { ...CONFIG, sf: [32, 30] },
                { stage: 'sf', leg: 2, gameweek: 30, playersRequired: 4, twoLegged: true },
            ),
        ).toEqual([32, 30]);
        expect(
            getStageGameweeks(CONFIG, { stage: 'final', leg: 1, gameweek: 33, playersRequired: 6, twoLegged: false }),
        ).toEqual([33]);
        expect(
            getStageGameweeks(CONFIG, { stage: 'playoff', leg: 1, gameweek: 29, playersRequired: 4, twoLegged: false }),
        ).toEqual([29]);
    });
});

describe('buildCupStageTabs', () => {
    it('builds ordered tabs for configured stages and reflects whether knockout draws exist', () => {
        const tabs = buildCupStageTabs(CONFIG, [
            { stage: 'r16', tie: 0, home: 'ann', away: 'bob', winner: null },
            { stage: 'playoff', tie: 0, home: 'cat', away: 'dan', winner: null, gameweek: 29 },
        ]);
        expect(tabs).toEqual([
            { stage: 'league', label: 'League Stage', gameweeks: [21, 22, 23], hasDraw: true },
            { stage: 'r16', label: 'Round of 16', gameweeks: [24, 25], hasDraw: true },
            { stage: 'qf', label: 'Quarter Final', gameweeks: [27, 28], hasDraw: false },
            { stage: 'sf', label: 'Semi Final', gameweeks: [30, 32], hasDraw: false },
            { stage: 'final', label: 'Grand Final', gameweeks: [33], hasDraw: false },
            { stage: 'playoff', label: 'Play-off', gameweeks: [29], hasDraw: true },
        ]);
    });

    it('omits Play-off tab when no play-off ties exist and returns empty list for unconfigured cup', () => {
        expect(buildCupStageTabs(CONFIG).map((tab) => tab.stage)).toEqual(['league', 'r16', 'qf', 'sf', 'final']);
        expect(buildCupStageTabs(parseCupConfig([]))).toEqual([]);
    });
});

describe('buildGameweekOptions', () => {
    it('sorts and deduplicates configured rounds with extra play-off rounds', () => {
        const options = buildGameweekOptions(CONFIG, [
            { stage: 'playoff', leg: 1, gameweek: 26, playersRequired: 4, twoLegged: false },
            // Duplicate of configured GW24 should keep the configured round label.
            { stage: 'playoff', leg: 1, gameweek: 24, playersRequired: 4, twoLegged: false },
        ]);

        expect(options.map((o) => o.gameweek)).toEqual([21, 22, 23, 24, 25, 26, 27, 28, 30, 32, 33]);
        expect(options.find((o) => o.gameweek === 26)?.label).toContain('Play-off');
        expect(options.find((o) => o.gameweek === 24)?.label).toContain('Round of 16');
    });
});
