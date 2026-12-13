/* Location: app/cup/lib/cup-scoring.test.ts */

import { describe, expect, it } from 'vitest';
import { buildGameweekPointsMap, hasGameweekPoints, type PlayerPointsRow, scoreSubmission } from './cup-scoring';

const ROWS: PlayerPointsRow[] = [
    { playerCode: 10, 'gw-24': 6, 'gw-25': 2 },
    { playerCode: 11, 'gw-24': '4', 'gw-24-b': '3' }, // double gameweek, string values
    { playerCode: 12, 'gw-25': 9 },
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
