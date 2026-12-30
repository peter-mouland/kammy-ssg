/* Location: app/cup/lib/cup-scoring.test.ts */

import { describe, expect, it } from 'vitest';
import {
    buildGameweekPointsMap,
    buildPlayerNameMap,
    buildRevealedPicks,
    hasGameweekPoints,
    type PlayerPointsRow,
    scoreSubmission,
    summarizePointsSheet,
} from './cup-scoring';

const ROWS: PlayerPointsRow[] = [
    { playerCode: 10, webName: 'Salah', 'gw-24': 6, 'gw-25': 2 },
    { playerCode: 11, webName: ' Saka ', 'gw-24': '4', 'gw-24-b': '3' }, // double gameweek, string values
    { playerCode: 12, webName: '   ', 'gw-25': 9 },
];

describe('buildGameweekPointsMap', () => {
    it('reads a gameweek column into a code->points map', () => {
        const map = buildGameweekPointsMap(ROWS, 24);
        expect(map.get(10)).toBe(6);
        expect(map.get(12)).toBe(0); // no gw-24 value
    });

    it('sums the double-gameweek second value', () => {
        const map = buildGameweekPointsMap(ROWS, 24);
        expect(map.get(11)).toBe(7); // 4 + 3
    });
});

describe('hasGameweekPoints', () => {
    it('returns false for empty rows, missing columns, blank strings, whitespace, and non-numeric cells', () => {
        expect(hasGameweekPoints([], 24)).toBe(false);
        expect(hasGameweekPoints(ROWS, 26)).toBe(false);
        expect(hasGameweekPoints([{ playerCode: 10, 'gw-26': '' }], 26)).toBe(false);
        expect(hasGameweekPoints([{ playerCode: 10, 'gw-26': '   ' }], 26)).toBe(false);
        expect(hasGameweekPoints([{ playerCode: 10, 'gw-26': '-' }], 26)).toBe(false);
    });

    it('returns true for legitimate zero scores (number 0 or string "0") and double-gameweek -b columns', () => {
        expect(hasGameweekPoints([{ playerCode: 10, 'gw-26': 0 }], 26)).toBe(true);
        expect(hasGameweekPoints([{ playerCode: 10, 'gw-26': '0' }], 26)).toBe(true);
        expect(hasGameweekPoints([{ playerCode: 10, 'gw-26-b': '2' }], 26)).toBe(true);
    });
});

describe('buildPlayerNameMap and buildRevealedPicks', () => {
    it('maps numeric player codes to trimmed webName and skips blank names', () => {
        const names = buildPlayerNameMap([...ROWS, { playerCode: '13' as unknown as number, webName: 'Palmer' }]);
        expect(names.get(10)).toBe('Salah');
        expect(names.get(11)).toBe('Saka');
        expect(names.has(12)).toBe(false);
        expect(names.get(13)).toBe('Palmer');
    });

    it('resolves picks in rank order with fallback #code and zero points for unknown codes', () => {
        const names = buildPlayerNameMap(ROWS);
        const points = buildGameweekPointsMap(ROWS, 24);
        expect(buildRevealedPicks([11, 10, 999], names, points)).toEqual([
            { code: 11, name: 'Saka', points: 7 },
            { code: 10, name: 'Salah', points: 6 },
            { code: 999, name: '#999', points: 0 },
        ]);
    });

    it('falls back to FPL player names when player-gw-points is empty or missing a player', () => {
        const fplPlayersByCode = {
            12: { web_name: ' Bogle ' },
            141746: { web_name: 'B.Fernandes' },
            999: { web_name: '   ' },
        };
        const fromEmptySheet = buildPlayerNameMap([], fplPlayersByCode);
        expect(fromEmptySheet.get(141746)).toBe('B.Fernandes');
        expect(fromEmptySheet.get(12)).toBe('Bogle');
        expect(fromEmptySheet.has(999)).toBe(false);

        // When pointsRows has blank webName for code 12, FPL name still survives; non-blank row name is kept.
        const merged = buildPlayerNameMap(ROWS, {
            ...fplPlayersByCode,
            10: { web_name: 'M.Salah' },
        });
        expect(merged.get(10)).toBe('Salah');
        expect(merged.get(12)).toBe('Bogle');
        expect(merged.get(141746)).toBe('B.Fernandes');
    });
});

describe('scoreSubmission', () => {
    it('sums the selected players league points', () => {
        const map = buildGameweekPointsMap(ROWS, 24);
        expect(scoreSubmission([10, 11], map)).toBe(13); // 6 + 7
    });

    it('matches numeric submission codes even when the sheet returns string playerCodes', () => {
        // The sheet delivers playerCode as a string; submission codes are numbers.
        const stringRows = [{ playerCode: '10' as unknown as number, 'gw-24': 6 }];
        const map = buildGameweekPointsMap(stringRows, 24);
        expect(scoreSubmission([10], map)).toBe(6);
    });

    it('treats missing players as zero', () => {
        const map = buildGameweekPointsMap(ROWS, 24);
        expect(scoreSubmission([10, 999], map)).toBe(6);
    });
});

describe('summarizePointsSheet', () => {
    it('returns zero players and null latestGameweek for empty rows', () => {
        expect(summarizePointsSheet([])).toEqual({ playerCount: 0, latestGameweek: null });
    });

    it('counts players and finds the highest populated numeric gameweek including double gameweeks', () => {
        expect(
            summarizePointsSheet([
                { playerCode: 10, 'gw-1': 3, 'gw-18-b': 2, 'gw-19': '' },
                { playerCode: 11, 'gw-17': 0, 'gw-20': '   ' },
            ]),
        ).toEqual({ playerCount: 2, latestGameweek: 18 });
    });
});
