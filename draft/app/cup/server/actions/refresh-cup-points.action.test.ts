/* Location: app/cup/server/actions/refresh-cup-points.action.test.ts */

import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CACHE_KEYS } from '../../../_shared/lib/cache/cache-config';
import { dataCache } from '../../../_shared/lib/cache/data-cache.service';
import { googleAuthHandler, sheetHandlers } from '../../../_shared/test/google-sheets-msw';
import { refreshCupPointsAction } from './refresh-cup-points.action';

const PLAYERS_TAB = [
    ['code', 'position', 'team', 'webName', 'isHidden', 'new'],
    ['118748', 'mid', 'Liverpool', 'Salah', '', ''],
    ['223340', 'cb', 'Arsenal', 'Saliba', '', ''],
];

const FPL_TEAMS = [
    { code: 14, name: 'Liverpool', short_name: 'LIV', id: 1 },
    { code: 3, name: 'Arsenal', short_name: 'ARS', id: 2 },
];

const FPL_PLAYERS = [
    { code: 118748, id: 1, web_name: 'Salah', team_code: 14 },
    { code: 223340, id: 2, web_name: 'Saliba', team_code: 3 },
];

const history = (round: number, over: Record<string, number> = {}) => ({
    round,
    minutes: 90,
    goals_scored: 0,
    assists: 0,
    clean_sheets: 0,
    goals_conceded: 0,
    own_goals: 0,
    penalties_saved: 0,
    penalties_missed: 0,
    yellow_cards: 0,
    red_cards: 0,
    saves: 0,
    bonus: 0,
    clearances_blocks_interceptions: 0,
    tackles: 0,
    recoveries: 0,
    defensive_contribution: 0,
    total_points: 0,
    ...over,
});

const { handlers, store } = sheetHandlers({
    Players: PLAYERS_TAB,
    'player-gw-points': [['playerCode', 'webName', 'position', 'teamName']],
});

const server = setupServer(
    googleAuthHandler,
    ...handlers,
    http.get('https://fantasy.premierleague.com/api/element-summary/:id/', ({ params }) => {
        const id = Number(params.id);
        if (id === 1) {
            return HttpResponse.json({ history: [history(18, { goals_scored: 1 })] });
        }
        return HttpResponse.json({ history: [history(18, { clean_sheets: 1 })] });
    }),
);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
beforeEach(async () => {
    dataCache.clear();
    await dataCache.get(CACHE_KEYS.FPL.PLAYERS, async () => FPL_PLAYERS);
    await dataCache.get(CACHE_KEYS.FPL.TEAMS, async () => FPL_TEAMS);
});
afterEach(() => {
    server.resetHandlers();
    store.reset();
});
afterAll(() => server.close());

describe('refreshCupPointsAction', () => {
    it('evicts stale cached player stats and Players sheet, fetches fresh FPL history, and writes player-gw-points', async () => {
        // Seed stale GW17 stats and stale 1-player Players cache so the test proves CUP_POINTS_REFRESH evicts both.
        dataCache.set(CACHE_KEYS.FPL.PLAYER_STATS('1'), { history: [history(17)] }, 60_000);
        dataCache.set(CACHE_KEYS.FPL.PLAYER_STATS('2'), { history: [history(17)] }, 60_000);
        dataCache.set(
            CACHE_KEYS.SHEETS.PLAYERS,
            [{ code: 118748, position: 'mid', team: 'Liverpool', webName: 'Salah', isHidden: false, isNew: false }],
            60_000,
        );

        const result = await refreshCupPointsAction();

        expect(result.success).toBe(true);
        expect(result.message).toContain('2 players');
        expect(result.message).toContain('GW18');

        const written = store.values('player-gw-points');
        expect(written[0]).toEqual(['playerCode', 'webName', 'position', 'teamName', 'gw-18']);
        expect(written.slice(1)).toHaveLength(2);
        const salahRow = written.find((row) => String(row[0]) === '118748');
        expect(salahRow?.[1]).toBe('Salah');
        expect(Number(salahRow?.[4])).toBeGreaterThan(0);
    });

    it('aborts without overwriting player-gw-points on a partial FPL fetch failure', async () => {
        const existing = [
            ['playerCode', 'webName', 'position', 'teamName', 'gw-17'],
            ['118748', 'Salah', 'mid', 'Liverpool', '9'],
            ['223340', 'Saliba', 'cb', 'Arsenal', '6'],
        ];
        store.update('player-gw-points', 1, existing);

        server.use(
            http.get('https://fantasy.premierleague.com/api/element-summary/:id/', ({ params }) => {
                if (Number(params.id) === 2) {
                    return HttpResponse.json({ error: 'rate limited' }, { status: 429 });
                }
                return HttpResponse.json({ history: [history(18, { goals_scored: 1 })] });
            }),
        );

        const result = await refreshCupPointsAction();

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/1 of 2 players/i);
        expect(store.values('player-gw-points')).toEqual(existing);
    });

    it('aborts without overwriting player-gw-points on a total FPL outage', async () => {
        const existing = [
            ['playerCode', 'webName', 'position', 'teamName', 'gw-17'],
            ['118748', 'Salah', 'mid', 'Liverpool', '9'],
        ];
        store.update('player-gw-points', 1, existing);

        server.use(
            http.get('https://fantasy.premierleague.com/api/element-summary/:id/', () =>
                HttpResponse.json({ error: 'upstream error' }, { status: 500 }),
            ),
        );

        const result = await refreshCupPointsAction();

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/2 of 2 players/i);
        expect(store.values('player-gw-points')).toEqual(existing);
    });

    it('aborts without overwriting player-gw-points when FPL returns no gameweek history yet', async () => {
        const existing = [
            ['playerCode', 'webName', 'position', 'teamName', 'gw-17'],
            ['118748', 'Salah', 'mid', 'Liverpool', '9'],
        ];
        store.update('player-gw-points', 1, existing);

        server.use(
            http.get('https://fantasy.premierleague.com/api/element-summary/:id/', () =>
                HttpResponse.json({ history: [] }),
            ),
        );

        const result = await refreshCupPointsAction();

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/No gameweek points were returned/i);
        expect(store.values('player-gw-points')).toEqual(existing);
    });

    it('surfaces the underlying sheet write error when updating player-gw-points fails', async () => {
        server.use(
            http.put('https://sheets.googleapis.com/v4/spreadsheets/:id/values/:range', () =>
                HttpResponse.json({ error: { code: 403, message: 'write forbidden' } }, { status: 403 }),
            ),
        );

        const result = await refreshCupPointsAction();

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/Failed to write player round points|write forbidden/i);
    });
});
