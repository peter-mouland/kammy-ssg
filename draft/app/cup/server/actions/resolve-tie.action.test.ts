/* Location: app/cup/server/actions/resolve-tie.action.test.ts */

import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CACHE_KEYS } from '../../../_shared/lib/cache/cache-config';
import { dataCache } from '../../../_shared/lib/cache/data-cache.service';
import { googleAuthHandler, sheetHandlers, sheetValuesHandler } from '../../../_shared/test/google-sheets-msw';
import { advanceRoundAction } from './advance-round.action';
import { createPlayoffAction } from './create-playoff.action';
import { resolveTieAction } from './resolve-tie.action';

/**
 * Resolving a knockout tie from the managers' submitted teams (rule 4.8).
 *
 * Scores come from league points, so the tests run the real sheets client and
 * the real scoring behind MSW; only the network is substituted. The FPL side
 * reads Firestore over gRPC, which MSW cannot intercept, so deadlines are
 * seeded through the app's own in-memory cache.
 */

const gameweek = (
    id: number,
    { start = '2020-01-01T00:00:00Z', end = '2020-01-02T00:00:00Z', finished = true } = {},
) => ({
    fplEvent: { id, name: `Gameweek ${id}`, is_current: false, finished, deadline_time: end },
    gameWeekIndex: id - 1,
    start: new Date(start),
    end: new Date(end),
    isCurrent: false,
    isNext: false,
    hasPassed: false,
});

const FINISHED = { start: '2020-01-01T00:00:00Z', end: '2020-01-02T00:00:00Z', finished: true };
const OPEN = { start: '2020-01-01T00:00:00Z', end: '2099-01-01T00:00:00Z', finished: false };
// Deadline passed but the matches have not been played yet.
const UNFINISHED = { start: '2020-01-01T00:00:00Z', end: '2020-01-02T00:00:00Z', finished: false };

const CUP_CONFIG_TAB = [
    ['Key', 'Value'],
    ['season', '2526'],
    ['league', '1,2'],
    ['r16', '3,4'],
    ['qf', '5,6'],
    ['sf', '7,8'],
    ['final', '10'],
];

const CUP_HEADERS = [
    'Status',
    'Timestamp',
    'Manager',
    'Division',
    'Gameweek',
    'Stage',
    'Leg',
    'Players',
    'SubmittedByAdmin',
    'AdminReason',
];

const sub = (manager: string, gameweekId: number, leg: number, players: string): (string | number)[][] => [
    [
        'Y',
        '2026-08-12T10:00:00Z',
        manager,
        'premierLeague',
        String(gameweekId),
        'r16',
        String(leg),
        players,
        'FALSE',
        '',
    ],
];

// Tie 0 is level 12-12 on aggregate; first-entered players split it 11-6 for ann.
// Tie 1 is decisive: 18-2 for cat.
const CUP_TAB = [
    CUP_HEADERS,
    ...sub('ann', 3, 1, '101,102'),
    ...sub('bob', 3, 1, '103,104'),
    ...sub('ann', 4, 2, '105,106'),
    ...sub('bob', 4, 2, '107,108'),
    ...sub('cat', 3, 1, '201,202'),
    ...sub('dee', 3, 1, '203,204'),
    ...sub('cat', 4, 2, '201,202'),
    ...sub('dee', 4, 2, '203,204'),
];

const CUP_BRACKET_TAB = [
    ['Stage', 'Tie', 'Home', 'Away', 'HomeAggregate', 'AwayAggregate', 'Winner'],
    ['r16', '0', 'ann', 'bob', '', '', ''],
    ['r16', '1', 'cat', 'dee', '', '', ''],
];

const POINTS_TAB = [
    ['playerCode', 'webName', 'position', 'teamName', 'gw-3', 'gw-4', 'gw-11'],
    ['101', 'A', 'mid', 'LIV', '5', '6', '5'],
    ['102', 'B', 'mid', 'LIV', '1', '0', '1'],
    ['103', 'C', 'mid', 'ARS', '4', '2', '4'],
    ['104', 'D', 'mid', 'ARS', '4', '2', '4'],
    ['201', 'E', 'mid', 'LIV', '9', '0', '0'],
    ['202', 'F', 'mid', 'LIV', '0', '0', '0'],
    ['203', 'G', 'mid', 'ARS', '1', '0', '0'],
    ['204', 'H', 'mid', 'ARS', '0', '0', '0'],
    ['105', 'I', 'mid', 'LIV', '0', '6', '0'],
    ['106', 'J', 'mid', 'LIV', '0', '0', '0'],
    ['107', 'K', 'mid', 'ARS', '0', '2', '0'],
    ['108', 'L', 'mid', 'ARS', '0', '2', '0'],
];

const server = setupServer(
    googleAuthHandler,
    sheetValuesHandler({
        CupConfig: CUP_CONFIG_TAB,
        Cup: CUP_TAB,
        CupBracket: CUP_BRACKET_TAB,
        'player-gw-points': POINTS_TAB,
    }),
);

const seed = (gw4: { start: string; end: string; finished?: boolean } = FINISHED) =>
    dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
        gameweek(1),
        gameweek(2),
        gameweek(3, FINISHED),
        gameweek(4, gw4),
        gameweek(5),
        gameweek(11, FINISHED),
    ]);

/** Captures the cell values a bracket write sends to the Sheets API. */
const captureWrite = () => {
    const sent: (string | number)[][][] = [];
    server.use(
        http.post('https://sheets.googleapis.com/v4/spreadsheets/:id/values/:range\\:clear', ({ params }) =>
            HttpResponse.json({ clearedRange: String(params.range) }),
        ),
        http.put('https://sheets.googleapis.com/v4/spreadsheets/:id/values/:range', async ({ request }) => {
            const body = (await request.json()) as { values: (string | number)[][] };
            sent.push(body.values);
            return HttpResponse.json({ updatedCells: body.values.length });
        }),
    );
    return sent;
};

beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
});
beforeEach(async () => {
    dataCache.clear();
    await seed();
});
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe('resolveTieAction', () => {
    it('refuses to resolve when FPL finished a leg but our gameweek points are not processed yet (#204)', async () => {
        // GW3 has points processed; GW4 does not exist on player-gw-points yet.
        server.use(
            sheetValuesHandler({
                CupConfig: CUP_CONFIG_TAB,
                Cup: CUP_TAB,
                CupBracket: CUP_BRACKET_TAB,
                'player-gw-points': [
                    ['playerCode', 'webName', 'position', 'teamName', 'gw-3'],
                    ['101', 'A', 'mid', 'LIV', '5'],
                ],
            }),
        );
        const sent = captureWrite();

        const result = await resolveTieAction({ stage: 'r16', tie: 0 });

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/GW4.*points haven't been processed yet/i);
        expect(sent).toHaveLength(0);
    });

    it('refuses when the gw-4 header exists but every cell in that column is blank (#204)', async () => {
        server.use(
            sheetValuesHandler({
                CupConfig: CUP_CONFIG_TAB,
                Cup: CUP_TAB,
                CupBracket: CUP_BRACKET_TAB,
                'player-gw-points': [
                    ['playerCode', 'webName', 'position', 'teamName', 'gw-3', 'gw-4'],
                    ['101', 'A', 'mid', 'LIV', '5', ''],
                ],
            }),
        );
        const sent = captureWrite();

        const result = await resolveTieAction({ stage: 'r16', tie: 0 });

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/GW4.*points haven't been processed yet/i);
        expect(sent).toHaveLength(0);
    });

    it('still resolves when a processed leg legitimately scores all zeros (#204)', async () => {
        server.use(
            sheetValuesHandler({
                CupConfig: CUP_CONFIG_TAB,
                Cup: CUP_TAB,
                CupBracket: CUP_BRACKET_TAB,
                'player-gw-points': [
                    ['playerCode', 'webName', 'position', 'teamName', 'gw-3', 'gw-4'],
                    ['201', 'E', 'mid', 'LIV', '9', '0'],
                    ['202', 'F', 'mid', 'LIV', '0', '0'],
                    ['203', 'G', 'mid', 'ARS', '1', '0'],
                    ['204', 'H', 'mid', 'ARS', '0', '0'],
                ],
            }),
        );
        const sent = captureWrite();

        const result = await resolveTieAction({ stage: 'r16', tie: 1 });

        expect(result.success).toBe(true);
        expect(sent).toHaveLength(1);
    });

    it('resolves a level aggregate on the first-entered players (rule 4.8)', async () => {
        const sent = captureWrite();

        const result = await resolveTieAction({ stage: 'r16', tie: 0 });

        expect(result.success).toBe(true);
        expect(result.message).toContain('ann');
        const [rows] = sent;
        expect(rows[1]).toEqual(['r16', 0, 'ann', 'bob', 12, 12, 'ann', '', '', '']);
    });

    it('resolves a decisive aggregate directly', async () => {
        const sent = captureWrite();

        const result = await resolveTieAction({ stage: 'r16', tie: 1 });

        expect(result.success).toBe(true);
        const [rows] = sent;
        expect(rows[2]).toEqual(['r16', 1, 'cat', 'dee', 9, 1, 'cat', '', '', '']);
    });

    it('advances the present manager on a bye', async () => {
        server.use(
            sheetValuesHandler({
                CupConfig: CUP_CONFIG_TAB,
                Cup: [CUP_HEADERS],
                CupBracket: [
                    ['Stage', 'Tie', 'Home', 'Away', 'HomeAggregate', 'AwayAggregate', 'Winner'],
                    ['r16', '5', 'zed', '', '', '', ''],
                ],
                'player-gw-points': POINTS_TAB,
            }),
        );
        const sent = captureWrite();

        const result = await resolveTieAction({ stage: 'r16', tie: 5 });

        expect(result.success).toBe(true);
        expect(result.message).toContain('zed');
        const [rows] = sent;
        expect(rows[1]?.[6]).toBe('zed');
    });

    it('flags a play-off when first, second and third-entered are all level', async () => {
        server.use(
            sheetValuesHandler({
                CupConfig: CUP_CONFIG_TAB,
                Cup: [
                    CUP_HEADERS,
                    ...sub('eve', 3, 1, '101,102'),
                    ...sub('fin', 3, 1, '101,102'),
                    ...sub('eve', 4, 2, '101,102'),
                    ...sub('fin', 4, 2, '101,102'),
                ],
                CupBracket: [
                    ['Stage', 'Tie', 'Home', 'Away', 'HomeAggregate', 'AwayAggregate', 'Winner'],
                    ['r16', '0', 'eve', 'fin', '', '', ''],
                ],
                'player-gw-points': POINTS_TAB,
            }),
        );
        const sent = captureWrite();

        const result = await resolveTieAction({ stage: 'r16', tie: 0 });

        expect(result.success).toBe(true);
        expect(result.message).toMatch(/play-off/i);
        // Aggregates are recorded; the winner stays unset for the play-off.
        const [rows] = sent;
        expect(rows[1]).toEqual(['r16', 0, 'eve', 'fin', 12, 12, '', '', '', '']);
    });

    it('refuses a tie with a leg still open', async () => {
        dataCache.clear();
        await seed(OPEN);

        const result = await resolveTieAction({ stage: 'r16', tie: 0 });

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/must finish before this tie/i);
    });

    it('refuses a tie whose leg-2 deadline passed but whose matches are unplayed', async () => {
        dataCache.clear();
        await seed(UNFINISHED);

        const result = await resolveTieAction({ stage: 'r16', tie: 0 });

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/must finish before this tie/i);
    });

    it('refuses when a side has no submission', async () => {
        server.use(
            sheetValuesHandler({
                CupConfig: CUP_CONFIG_TAB,
                Cup: [CUP_HEADERS, ...sub('ann', 3, 1, '101,102')],
                CupBracket: CUP_BRACKET_TAB,
                'player-gw-points': POINTS_TAB,
            }),
        );

        const result = await resolveTieAction({ stage: 'r16', tie: 0 });

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/autopick first/i);
    });

    it('ignores a rejected leg-2 row and scores the earlier valid team', async () => {
        // A manual 'N' on bob's leg 2 names a 14-point team. It must not count:
        // ann still advances on first-entered players from the valid rows.
        server.use(
            sheetValuesHandler({
                CupConfig: CUP_CONFIG_TAB,
                Cup: [
                    ...CUP_TAB,
                    ['N', '2026-08-13T10:00:00Z', 'bob', 'premierLeague', '4', 'r16', '2', '101,102', 'FALSE', ''],
                ],
                CupBracket: CUP_BRACKET_TAB,
                'player-gw-points': POINTS_TAB,
            }),
        );
        const sent = captureWrite();

        const result = await resolveTieAction({ stage: 'r16', tie: 0 });

        expect(result.success).toBe(true);
        expect(result.message).toContain('ann');
        const [rows] = sent;
        expect(rows[1]).toEqual(['r16', 0, 'ann', 'bob', 12, 12, 'ann', '', '', '']);
    });

    it('refuses a non-knockout stage and an unknown tie', async () => {
        expect((await resolveTieAction({ stage: 'league', tie: 0 })).success).toBe(false);
        expect((await resolveTieAction({ stage: 'r16', tie: 99 })).error).toMatch(/no r16 tie 99/i);
    });

    it('clears the winner when a re-resolve after a correction leaves the tie level', async () => {
        // dee resubmits leg 1 with cat's own players, levelling the aggregate 9-9
        // with identical ranks. The play-off message must not keep cat's old win.
        server.use(
            sheetValuesHandler({
                CupConfig: CUP_CONFIG_TAB,
                Cup: [
                    ...CUP_TAB,
                    ['Y', '2026-08-13T10:00:00Z', 'dee', 'premierLeague', '3', 'r16', '1', '201,202', 'FALSE', ''],
                ],
                CupBracket: [
                    CUP_BRACKET_TAB[0],
                    ['r16', '0', 'ann', 'bob', '12', '12', 'ann'],
                    ['r16', '1', 'cat', 'dee', '9', '1', 'cat'],
                ],
                'player-gw-points': POINTS_TAB,
            }),
        );
        const sent = captureWrite();

        const result = await resolveTieAction({ stage: 'r16', tie: 1 });

        expect(result.success).toBe(true);
        expect(result.message).toMatch(/play-off/i);
        const [rows] = sent;
        expect(rows[2]?.[4]).toBe(9);
        expect(rows[2]?.[5]).toBe(9);
        expect(rows[2]?.[6]).toBe('');
    });

    it('carries a play-off winner back to the parent tie so the stage can advance', async () => {
        // ann and bob pick identically in both legs: level 12-12 at every rank,
        // so r16 tie 0 needs a play-off. The writes persist in the fake store,
        // so each step below reads what the previous step wrote.
        const { handlers, store } = sheetHandlers({
            CupConfig: CUP_CONFIG_TAB,
            Cup: [
                CUP_HEADERS,
                ...sub('ann', 3, 1, '101,102'),
                ...sub('bob', 3, 1, '101,102'),
                ...sub('ann', 4, 2, '101,102'),
                ...sub('bob', 4, 2, '101,102'),
                ['Y', '2026-08-12T10:00:00Z', 'ann', 'premierLeague', '11', 'playoff', '1', '101,102', 'FALSE', ''],
                ['Y', '2026-08-12T10:00:00Z', 'bob', 'premierLeague', '11', 'playoff', '1', '103,104', 'FALSE', ''],
            ],
            CupBracket: [
                ['Stage', 'Tie', 'Home', 'Away', 'HomeAggregate', 'AwayAggregate', 'Winner', 'Gameweek'],
                ['r16', '0', 'ann', 'bob', '', '', '', ''],
            ],
            'player-gw-points': POINTS_TAB,
        });
        server.use(...handlers);

        const level = await resolveTieAction({ stage: 'r16', tie: 0 });
        expect(level.message).toMatch(/play-off/i);

        const created = await createPlayoffAction({ stage: 'r16', tie: 0, gameweek: 11 });
        expect(created.success).toBe(true);

        // bob outscores ann 8-6 in the play-off gameweek.
        const decided = await resolveTieAction({ stage: 'playoff', tie: 0 });
        expect(decided.success).toBe(true);
        expect(decided.message).toContain('bob');

        const parent = store.values('CupBracket').find((row) => row[0] === 'r16');
        expect(parent?.[6]).toBe('bob');

        const advanced = await advanceRoundAction({ stage: 'r16' });
        expect(advanced.success).toBe(true);
        expect(advanced.message).toContain('bob v TBC');
    });

    it('resolves a play-off tie as a single leg in its own gameweek', async () => {
        server.use(
            sheetValuesHandler({
                CupConfig: CUP_CONFIG_TAB,
                Cup: [
                    CUP_TAB[0],
                    ['Y', '2026-08-12T10:00:00Z', 'ann', 'premierLeague', '11', 'playoff', '1', '101,102', 'FALSE', ''],
                    ['Y', '2026-08-12T10:00:00Z', 'bob', 'premierLeague', '11', 'playoff', '1', '103,104', 'FALSE', ''],
                ],
                CupBracket: [
                    ['Stage', 'Tie', 'Home', 'Away', 'HomeAggregate', 'AwayAggregate', 'Winner', 'Gameweek'],
                    ['playoff', '0', 'ann', 'bob', '', '', '', '11'],
                ],
                'player-gw-points': POINTS_TAB,
            }),
        );
        const sent = captureWrite();

        const result = await resolveTieAction({ stage: 'playoff', tie: 0 });

        expect(result.success).toBe(true);
        const [rows] = sent;
        expect(rows[1]).toEqual(['playoff', 0, 'ann', 'bob', 6, 8, 'bob', 11, '', '']);
    });
});
