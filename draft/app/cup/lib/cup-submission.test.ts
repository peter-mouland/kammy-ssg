/* Location: app/cup/lib/cup-submission.test.ts */

import { describe, expect, it } from 'vitest';
import type { CupConfig, CupRound, CupSubmissionStatus, ProcessedCupSheetData } from '../types/cup-types';
import {
    findCountingSubmission,
    findGroupUsedPlayers,
    findUsedPlayers,
    findUsedPlayersByGameweek,
    formatOutOfSquadReason,
    isAutopickSubmission,
    latestCountingSubmissions,
    validateCupSubmission,
} from './cup-submission';

const SQUAD = [10, 11, 12, 13, 14, 15];

describe('validateCupSubmission', () => {
    it('accepts a valid selection of the required size', () => {
        const result = validateCupSubmission({ players: [10, 11, 12, 13], playersRequired: 4, squadCodes: SQUAD });
        expect(result).toEqual({ valid: true, errors: [], outOfSquadPlayers: [] });
    });

    it('rejects the wrong number of players', () => {
        const result = validateCupSubmission({ players: [10, 11, 12], playersRequired: 4, squadCodes: SQUAD });
        expect(result.valid).toBe(false);
        expect(result.errors[0]).toContain('exactly 4');
    });

    it('rejects duplicate picks', () => {
        const result = validateCupSubmission({ players: [10, 10, 11, 12], playersRequired: 4, squadCodes: SQUAD });
        expect(result.valid).toBe(false);
        expect(result.errors.some((e) => e.includes('same player'))).toBe(true);
    });

    it('rejects players not in the squad', () => {
        const result = validateCupSubmission({ players: [10, 11, 12, 99], playersRequired: 4, squadCodes: SQUAD });
        expect(result.valid).toBe(false);
        expect(result.errors.some((e) => e.includes('not in your squad'))).toBe(true);
    });

    it('rejects players already used in the stage', () => {
        const result = validateCupSubmission({
            players: [10, 11, 12, 13],
            playersRequired: 4,
            squadCodes: SQUAD,
            usedPlayers: [13],
        });
        expect(result.valid).toBe(false);
        expect(result.errors.some((e) => e.includes('already used in this stage'))).toBe(true);
    });

    it('allows out-of-squad picks present in catalogCodes and reports them in outOfSquadPlayers', () => {
        const result = validateCupSubmission({
            players: [10, 11, 12, 205],
            playersRequired: 4,
            squadCodes: SQUAD,
            catalogCodes: [...SQUAD, 205, 206],
        });
        expect(result).toEqual({ valid: true, errors: [], outOfSquadPlayers: [205] });
    });

    it('rejects unknown player codes outside squadCodes and catalogCodes, and still enforces reuse ban on catalog picks', () => {
        const unknown = validateCupSubmission({
            players: [10, 11, 12, 999999],
            playersRequired: 4,
            squadCodes: SQUAD,
            catalogCodes: [...SQUAD, 205],
        });
        expect(unknown.valid).toBe(false);
        expect(unknown.errors.some((e) => e.includes('999999'))).toBe(true);

        const reused = validateCupSubmission({
            players: [10, 11, 12, 205],
            playersRequired: 4,
            squadCodes: SQUAD,
            catalogCodes: [...SQUAD, 205],
            usedPlayers: [205],
        });
        expect(reused.valid).toBe(false);
        expect(reused.errors.some((e) => e.includes('205'))).toBe(true);
    });

    it('formats out-of-squad audit reasons with player names and codes', () => {
        expect(formatOutOfSquadReason([], new Map())).toBe('');
        expect(formatOutOfSquadReason([205, 301], new Map([[205, 'Palmer']]))).toBe(
            'Out-of-squad pick: Palmer (205), 301',
        );
    });
});

describe('findCountingSubmission and latestCountingSubmissions', () => {
    const row = (
        manager: string,
        gameweek: number,
        players: number[],
        status: CupSubmissionStatus = 'PENDING',
    ): ProcessedCupSheetData => ({
        status,
        timestamp: new Date('2026-08-12T10:00:00Z'),
        manager,
        division: 'premierLeague',
        gameweek,
        stage: 'league',
        leg: 1,
        players,
        submittedByAdmin: false,
        adminReason: '',
    });

    it('returns the last matching counting row, keeping earlier rows as history', () => {
        const submissions = [row('ann', 3, [10]), row('ann', 3, [11]), row('bob', 3, [12])];
        expect(findCountingSubmission(submissions, 'ann', 3)?.players).toEqual([11]);
    });

    it('returns undefined when nothing matches', () => {
        expect(findCountingSubmission([row('ann', 3, [10])], 'ann', 4)).toBeUndefined();
    });

    it('skips REJECTED rows so an earlier valid row stands (#203)', () => {
        const submissions = [row('ann', 3, [10], 'CONFIRMED'), row('ann', 3, [99], 'REJECTED')];
        expect(findCountingSubmission(submissions, 'ann', 3)?.players).toEqual([10]);
    });

    it('returns undefined when a manager only has REJECTED rows (#203)', () => {
        expect(findCountingSubmission([row('ann', 3, [99], 'REJECTED')], 'ann', 3)).toBeUndefined();
    });

    it('deduplicates to the latest counting row per manager+gameweek while skipping REJECTED rows (#203)', () => {
        const submissions = [
            row('ann', 3, [10], 'CONFIRMED'),
            row('ann', 3, [11], 'PENDING'),
            row('ann', 3, [99], 'REJECTED'),
            row('bob', 3, [20], 'REJECTED'),
            row('ann', 4, [12], 'CONFIRMED'),
        ];
        expect(latestCountingSubmissions(submissions).map((r) => [r.manager, r.gameweek, r.players])).toEqual([
            ['ann', 3, [11]],
            ['ann', 4, [12]],
        ]);
    });
});

describe('findGroupUsedPlayers', () => {
    const CONFIG: CupConfig = {
        season: '2526',
        league: [21, 22, 23],
        r16: [24, 25],
        qf: [27, 28],
        sf: [30, 32],
        final: 33,
    };
    const leagueRow = (
        manager: string,
        gameweek: number,
        players: number[],
        status: CupSubmissionStatus = 'CONFIRMED',
    ): ProcessedCupSheetData => ({
        status,
        timestamp: new Date('2026-08-12T10:00:00Z'),
        manager,
        division: 'premierLeague',
        gameweek,
        stage: 'league',
        leg: 1,
        players,
        submittedByAdmin: false,
        adminReason: '',
    });

    it('unions the latest picks from every other league gameweek', () => {
        const submissions = [leagueRow('ann', 21, [10, 11]), leagueRow('ann', 23, [12])];
        expect(findGroupUsedPlayers(submissions, 'ann', CONFIG, 22).sort()).toEqual([10, 11, 12]);
    });

    it('ignores the current gameweek, other managers and knockout rounds', () => {
        const submissions = [
            leagueRow('ann', 22, [10]),
            leagueRow('bob', 21, [11]),
            { ...leagueRow('ann', 24, [13]), stage: 'r16' as const },
        ];
        expect(findGroupUsedPlayers(submissions, 'ann', CONFIG, 22)).toEqual([]);
    });

    it('uses the latest counting row and ignores REJECTED rows (#203)', () => {
        const submissions = [
            leagueRow('ann', 21, [10]),
            leagueRow('ann', 21, [11]),
            leagueRow('ann', 21, [99], 'REJECTED'),
            leagueRow('ann', 23, [88], 'REJECTED'),
        ];
        expect(findGroupUsedPlayers(submissions, 'ann', CONFIG, 22)).toEqual([11]);
    });
});

describe('findUsedPlayers', () => {
    const CONFIG: CupConfig = {
        season: '2526',
        league: [21, 22],
        r16: [24, 25],
        qf: [27, 28],
        sf: [30, 32],
        final: 33,
    };
    const row = (
        manager: string,
        gameweek: number,
        players: number[],
        status: CupSubmissionStatus = 'CONFIRMED',
    ): ProcessedCupSheetData => ({
        status,
        timestamp: new Date('2026-08-12T10:00:00Z'),
        manager,
        division: 'premierLeague',
        gameweek,
        stage: 'r16',
        leg: gameweek === 24 ? 1 : 2,
        players,
        submittedByAdmin: false,
        adminReason: '',
    });
    const round = (overrides: Partial<CupRound>): CupRound => ({
        stage: 'r16',
        leg: 2,
        gameweek: 25,
        playersRequired: 4,
        twoLegged: true,
        ...overrides,
    });

    it('returns the other leg’s counting team in a two-legged round, skipping REJECTED rows (#203)', () => {
        const submissions = [row('ann', 24, [10, 11], 'CONFIRMED'), row('ann', 24, [99, 98], 'REJECTED')];
        expect(findUsedPlayers(submissions, 'ann', CONFIG, round({}))).toEqual([10, 11]);
    });

    it('returns empty for a two-legged round when the other leg only has a REJECTED row (#203)', () => {
        expect(findUsedPlayers([row('ann', 24, [99], 'REJECTED')], 'ann', CONFIG, round({}))).toEqual([]);
    });

    it('returns every other league gameweek’s team in a league round', () => {
        const submissions = [row('ann', 21, [10]), row('ann', 22, [11])];
        expect(
            findUsedPlayers(
                submissions,
                'ann',
                CONFIG,
                round({ stage: 'league', leg: 1, gameweek: 22, twoLegged: false }),
            ),
        ).toEqual([10]);
    });

    it('returns nothing for a play-off round', () => {
        const submissions = [row('ann', 24, [10]), row('ann', 21, [11])];
        expect(
            findUsedPlayers(
                submissions,
                'ann',
                CONFIG,
                round({ stage: 'playoff', leg: 1, gameweek: 26, twoLegged: false }),
            ),
        ).toEqual([]);
    });

    it('maps each used player to the exact gameweek they were played in across league and knockout stages', () => {
        const leagueSubmissions = [row('ann', 21, [10, 11]), row('ann', 21, [99], 'REJECTED'), row('ann', 22, [12])];
        expect(
            findUsedPlayersByGameweek(
                leagueSubmissions,
                'ann',
                { ...CONFIG, league: [21, 22, 23] },
                round({ stage: 'league', leg: 1, gameweek: 23, twoLegged: false }),
            ),
        ).toEqual({ 10: 21, 11: 21, 12: 22 });

        const knockoutSubmissions = [row('ann', 24, [10, 11]), row('ann', 25, [12])];
        expect(findUsedPlayersByGameweek(knockoutSubmissions, 'ann', CONFIG, round({ leg: 2, gameweek: 25 }))).toEqual({
            10: 24,
            11: 24,
        });
        expect(findUsedPlayersByGameweek(knockoutSubmissions, 'ann', CONFIG, round({ leg: 1, gameweek: 24 }))).toEqual({
            12: 25,
        });
        expect(
            findUsedPlayersByGameweek(
                knockoutSubmissions,
                'ann',
                CONFIG,
                round({ stage: 'final', leg: 1, gameweek: 33, twoLegged: false }),
            ),
        ).toEqual({});
    });
});

describe('isAutopickSubmission', () => {
    it('recognises autopick adminReason regardless of case or surrounding whitespace', () => {
        expect(isAutopickSubmission({ adminReason: 'autopick' })).toBe(true);
        expect(isAutopickSubmission({ adminReason: ' Autopick ' })).toBe(true);
    });

    it('returns false for manual submissions, omitted cells, and non-autopick admin reasons', () => {
        expect(isAutopickSubmission({ adminReason: '' })).toBe(false);
        expect(isAutopickSubmission({ adminReason: undefined as unknown as string })).toBe(false);
        expect(isAutopickSubmission({ adminReason: 'Out-of-squad pick: Palmer (1)' })).toBe(false);
    });
});
