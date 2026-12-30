/* Location: app/cup/cup-admin.route.test.ts */

import { HttpResponse, http, passthrough } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CACHE_KEYS } from '../_shared/lib/cache/cache-config';
import { dataCache } from '../_shared/lib/cache/data-cache.service';
import { googleAuthHandler, sheetHandlers } from '../_shared/test/google-sheets-msw';
import * as route from './cup-admin.route';

/**
 * Cup admin actions against the stateful sheet harness: writes land in the
 * store, so a test can read the CupConfig back and check what actually
 * persisted, not just that a request was made.
 */

const CUP_CONFIG_TAB = [
    ['Key', 'Value'],
    ['season', '2526'],
    ['league', '3,4'],
    ['r16', '5,6'],
    ['qf', '7,8'],
    ['sf', '9,10'],
    ['final', '11'],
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

const USER_TEAMS_TAB = [
    ['User ID', 'User Name', 'Team Name', 'Division ID', 'Last Updated'],
    ['ann', 'Ann', 'Ann FC', 'premierLeague', '2026-08-01'],
    ['bob', 'Bob', 'Bob FC', 'premierLeague', '2026-08-01'],
    ['cat', 'Cat', 'Cat FC', 'premierLeague', '2026-08-01'],
    ['dee', 'Dee', 'Dee FC', 'premierLeague', '2026-08-01'],
];

const DIVISIONS_TAB = [
    ['id', 'spreadsheetKey', 'label', 'order', 'url', 'promotion', 'relegation', 'cup'],
    ['premierLeague', 'premierLeague', 'Premier League', 1, 'premier-league', 'FALSE', 'TRUE', 'TRUE'],
];

const { handlers, store } = sheetHandlers({
    CupConfig: CUP_CONFIG_TAB,
    Cup: [CUP_HEADERS],
    CupBracket: [['Stage', 'Tie', 'Home', 'Away']],
    'player-gw-points': [['playerCode']],
    Players: [['code', 'position', 'team', 'webName', 'isHidden', 'new']],
    UserTeams: USER_TEAMS_TAB,
    Divisions: DIVISIONS_TAB,
});
const server = setupServer(googleAuthHandler, ...handlers);

const post = async (fields: Record<string, string>) => {
    const result = await route.action({
        request: new Request('http://localhost/cup/admin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams(fields),
        }),
        context: undefined,
    } as unknown as Parameters<typeof route.action>[0]);
    return (result as { data: { success?: boolean; error?: string; message?: string } }).data;
};

const seedEvents = (gw3End: string) =>
    dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
        {
            fplEvent: { id: 3, deadline_time: gw3End, finished: false },
            start: new Date('2020-01-01T00:00:00Z'),
            end: new Date(gw3End),
        },
        {
            fplEvent: { id: 4, deadline_time: '2099-01-08T00:00:00Z', finished: false },
            start: new Date(gw3End),
            end: new Date('2099-01-08T00:00:00Z'),
        },
    ]);

const configValue = (key: string) => store.values('CupConfig').find((row) => row[0] === key)?.[1];

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
beforeEach(() => dataCache.clear());
afterEach(() => {
    server.resetHandlers();
    store.reset();
});
afterAll(() => server.close());

describe('cup admin league generation', () => {
    it('generates leagues of the chosen size covering every cup manager', async () => {
        await seedEvents('2099-01-01T00:00:00Z');

        const result = await post({ actionType: 'generateLeagues', leagueSize: '2' });

        expect(result.success).toBe(true);
        expect(configValue('leagueSize')).toBe('2');
        const leagues = String(configValue('leagues')).split(';');
        expect(leagues).toHaveLength(2);
        expect(leagues.flatMap((league) => league.split(','))).toEqual(
            expect.arrayContaining(['ann', 'bob', 'cat', 'dee']),
        );
    });

    it('keeps the generated leagues when the gameweeks are saved again', async () => {
        await seedEvents('2099-01-01T00:00:00Z');
        await post({ actionType: 'generateLeagues', leagueSize: '2' });
        const leaguesBefore = configValue('leagues');
        dataCache.clear();

        const result = await post({
            actionType: 'setConfig',
            season: '2526',
            league: '3,4',
            r16: '5,6',
            qf: '7,8',
            sf: '9,10',
            final: '11',
        });

        expect(result.success).toBe(true);
        expect(configValue('leagues')).toBe(leaguesBefore);
        expect(configValue('leagueSize')).toBe('2');
    });

    it('refuses to regenerate once the first league gameweek deadline has passed', async () => {
        await seedEvents('2020-01-02T00:00:00Z');

        const result = await post({ actionType: 'generateLeagues', leagueSize: '2' });

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/can no longer be regenerated/i);
        expect(configValue('leagues')).toBeUndefined();
    });

    it('fails the gameweek save when the existing config cannot be read, keeping the leagues', async () => {
        await seedEvents('2099-01-01T00:00:00Z');
        await post({ actionType: 'generateLeagues', leagueSize: '2' });
        const leaguesBefore = configValue('leagues');
        dataCache.clear();
        server.use(
            http.get('https://sheets.googleapis.com/v4/spreadsheets/:id/values/:range', ({ params }) =>
                String(params.range).includes('CupConfig')
                    ? HttpResponse.json({ error: { code: 500, message: 'boom' } }, { status: 500 })
                    : passthrough(),
            ),
        );

        const result = await post({
            actionType: 'setConfig',
            season: '2526',
            league: '3,4',
            r16: '5,6',
            qf: '7,8',
            sf: '9,10',
            final: '11',
        });

        expect(result.success).toBe(false);
        expect(configValue('leagues')).toBe(leaguesBefore);
    });

    it('refuses to generate when the earliest league gameweek is not in the calendar', async () => {
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
            {
                fplEvent: { id: 4, deadline_time: '2099-01-08T00:00:00Z', finished: false },
                start: new Date('2020-01-01T00:00:00Z'),
                end: new Date('2099-01-08T00:00:00Z'),
            },
        ]);

        const result = await post({ actionType: 'generateLeagues', leagueSize: '2' });

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/not in the FPL calendar/i);
    });

    it('locks on the earliest league gameweek even when the saved list is unsorted', async () => {
        await seedEvents('2020-01-02T00:00:00Z');
        await post({
            actionType: 'setConfig',
            season: '2526',
            league: '4,3',
            r16: '5,6',
            qf: '7,8',
            sf: '9,10',
            final: '11',
        });
        dataCache.clear();
        await seedEvents('2020-01-02T00:00:00Z');

        const result = await post({ actionType: 'generateLeagues', leagueSize: '2' });

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/can no longer be regenerated/i);
    });
});

describe('cup admin config validation and draw safety', () => {
    it('rejects malformed or duplicate gameweeks on setConfig without overwriting CupConfig', async () => {
        const before = store.values('CupConfig').map((row) => [...row]);

        const missingLeg = await post({
            actionType: 'setConfig',
            season: '2526',
            league: '3,4',
            r16: '5',
            qf: '7,8',
            sf: '9,10',
            final: '11',
        });
        expect(missingLeg.success).toBe(false);
        expect(missingLeg.error).toMatch(/Round of 16.*two valid gameweeks/i);

        const duplicateGw = await post({
            actionType: 'setConfig',
            season: '2526',
            league: '3,4',
            r16: '4,6',
            qf: '7,8',
            sf: '9,10',
            final: '11',
        });
        expect(duplicateGw.success).toBe(false);
        expect(duplicateGw.error).toMatch(/distinct gameweek/i);

        const nonNumericToken = await post({
            actionType: 'setConfig',
            season: '2526',
            league: '3, foo, 4',
            r16: '5,6',
            qf: '7,8',
            sf: '9,10',
            final: '11',
        });
        expect(nonNumericToken.success).toBe(false);

        const trailingAlpha = await post({
            actionType: 'setConfig',
            season: '2526',
            league: '3,4',
            r16: '5a,6',
            qf: '7,8',
            sf: '9,10',
            final: '11',
        });
        expect(trailingAlpha.success).toBe(false);

        const zeroFinal = await post({
            actionType: 'setConfig',
            season: '2526',
            league: '3,4',
            r16: '5,6',
            qf: '7,8',
            sf: '9,10',
            final: '0',
        });
        expect(zeroFinal.success).toBe(false);
        expect(store.values('CupConfig')).toEqual(before);
    });

    it('refuses generateDraw once knockout results have been recorded', async () => {
        store.append('CupBracket', [['r16', '0', 'ann', 'bob', '12', '8', 'ann']]);

        const result = await post({ actionType: 'generateDraw' });

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/once knockout results have been recorded/i);
    });

    it('aborts generateDraw and leaves CupBracket untouched if reading CupBracket fails', async () => {
        store.append('CupBracket', [['r16', '0', 'ann', 'bob', '12', '8', 'ann']]);
        store.append('Cup', [
            ['Y', '2026-08-15T12:00:00Z', 'ann', 'premierLeague', '3', 'league', '1', '101', 'FALSE', ''],
            ['Y', '2026-08-15T12:00:00Z', 'bob', 'premierLeague', '3', 'league', '1', '102', 'FALSE', ''],
        ]);
        const bracketBefore = store.values('CupBracket').map((row) => [...row]);

        server.use(
            http.get('https://sheets.googleapis.com/v4/spreadsheets/:id/values/:range', ({ params }) => {
                if (!String(params.range).includes('CupBracket')) return;
                return HttpResponse.json({ error: { code: 403, message: 'denied' } }, { status: 403 });
            }),
        );

        const result = await post({ actionType: 'generateDraw' });

        expect(result.success).toBe(false);
        expect(store.values('CupBracket')).toEqual(bracketBefore);
    });

    it('generates an R16 draw on an empty bracket and excludes non-cup divisions from loader and draw', async () => {
        store.append('Divisions', [
            ['greatScott', 'greatScott', 'Great Scott', 2, 'great-scott', 'FALSE', 'FALSE', 'FALSE'],
        ]);
        store.append('UserTeams', [['eve', 'Eve', 'Eve FC', 'greatScott', '2026-08-01']]);
        store.update('player-gw-points', 1, [
            ['playerCode', 'gw-3'],
            ['101', '10'],
            ['102', '8'],
            ['103', '99'],
        ]);
        store.append('Cup', [
            ['Y', '2026-08-15T12:00:00Z', 'ann', 'premierLeague', '3', 'league', '1', '101', 'FALSE', ''],
            ['Y', '2026-08-15T12:00:00Z', 'bob', 'premierLeague', '3', 'league', '1', '102', 'FALSE', ''],
            ['Y', '2026-08-15T12:00:00Z', 'eve', 'greatScott', '3', 'league', '1', '103', 'FALSE', ''],
        ]);

        const loaded = (await route.loader({} as Parameters<typeof route.loader>[0])) as {
            data: { qualifiers: { manager: string }[] };
        };
        expect(loaded.data.qualifiers.map((q) => q.manager)).toEqual(['ann', 'bob']);

        const drawResult = await post({ actionType: 'generateDraw' });
        expect(drawResult.success).toBe(true);
        const bracketRows = store.values('CupBracket').slice(1);
        expect(bracketRows).toHaveLength(1);
        expect(bracketRows.flat()).not.toContain('eve');
    });

    it('leaves qualifiers empty and sets divisionsError when Divisions sheet fails in loader', async () => {
        store.append('Cup', [
            ['Y', '2026-08-15T12:00:00Z', 'ann', 'premierLeague', '3', 'league', '1', '101', 'FALSE', ''],
        ]);
        server.use(
            http.get('https://sheets.googleapis.com/v4/spreadsheets/:id/values/:range', ({ params }) => {
                if (!String(params.range).includes('Divisions')) return;
                return HttpResponse.json({ error: { code: 403, message: 'denied' } }, { status: 403 });
            }),
        );

        const loaded = (await route.loader({} as Parameters<typeof route.loader>[0])) as {
            data: { qualifiers: { manager: string }[]; managerCount: number; divisionsError?: boolean };
        };
        expect(loaded.data.divisionsError).toBe(true);
        expect(loaded.data.managerCount).toBe(0);
        expect(loaded.data.qualifiers).toEqual([]);
    });

    it('includes open play-off gameweeks sorted in admin gameweekOptions', async () => {
        store.append('CupBracket', [
            ['playoff', '0', 'ann', 'bob', '', '', '', '12'],
            ['playoff', '1', 'cat', 'dee', '10', '5', 'cat', '13'],
        ]);

        const loaded = (await route.loader({} as Parameters<typeof route.loader>[0])) as {
            data: { gameweekOptions: { gameweek: number; label: string }[] };
        };

        expect(loaded.data.gameweekOptions.some((o) => o.gameweek === 12 && o.label.includes('Play-off'))).toBe(true);
        expect(loaded.data.gameweekOptions.some((o) => o.gameweek === 13)).toBe(false);
        const gws = loaded.data.gameweekOptions.map((o) => o.gameweek);
        expect(gws).toEqual([...gws].sort((a, b) => a - b));
    });

    it('reports player-gw-points coverage in loader and refreshes the sheet via actionType=refreshPoints', async () => {
        const initial = (await route.loader({} as Parameters<typeof route.loader>[0])) as {
            data: { pointsSummary: { playerCount: number; latestGameweek: number | null } };
        };
        expect(initial.data.pointsSummary).toEqual({ playerCount: 0, latestGameweek: null });

        store.update('Players', 1, [
            ['code', 'position', 'team', 'webName', 'isHidden', 'new'],
            ['118748', 'mid', 'Liverpool', 'Salah', '', ''],
        ]);
        await dataCache.get(CACHE_KEYS.FPL.PLAYERS, async () => [
            { code: 118748, id: 1, web_name: 'Salah', team_code: 14 },
        ]);
        await dataCache.get(CACHE_KEYS.FPL.TEAMS, async () => [
            { code: 14, name: 'Liverpool', short_name: 'LIV', id: 1 },
        ]);
        server.use(
            http.get('https://fantasy.premierleague.com/api/element-summary/:id/', () =>
                HttpResponse.json({
                    history: [
                        {
                            round: 18,
                            minutes: 90,
                            goals_scored: 1,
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
                            total_points: 7,
                        },
                    ],
                }),
            ),
        );

        const refreshed = await post({ actionType: 'refreshPoints' });
        expect(refreshed.success).toBe(true);
        expect(refreshed.message).toContain('1 player');
        expect(refreshed.message).toContain('GW18');

        const after = (await route.loader({} as Parameters<typeof route.loader>[0])) as {
            data: { pointsSummary: { playerCount: number; latestGameweek: number | null } };
        };
        expect(after.data.pointsSummary).toEqual({ playerCount: 1, latestGameweek: 18 });
    });

    it('sets pointsError and still loads cup config when reading player-gw-points fails', async () => {
        server.use(
            http.get('https://sheets.googleapis.com/v4/spreadsheets/:id/values/:range', ({ params }) => {
                if (!String(params.range).includes('player-gw-points')) return;
                return HttpResponse.json({ error: { code: 500, message: 'sheets outage' } }, { status: 500 });
            }),
        );

        const loaded = (await route.loader({} as Parameters<typeof route.loader>[0])) as {
            data: {
                config: { season: string } | null;
                pointsError?: boolean;
                pointsSummary: { playerCount: number; latestGameweek: number | null };
            };
        };

        expect(loaded.data.config?.season).toBe('2526');
        expect(loaded.data.pointsError).toBe(true);
        expect(loaded.data.pointsSummary).toEqual({ playerCount: 0, latestGameweek: null });
    });
});
