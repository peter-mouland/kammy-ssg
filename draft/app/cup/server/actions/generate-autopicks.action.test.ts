/* Location: app/cup/server/actions/generate-autopicks.action.test.ts */

import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CACHE_KEYS } from '../../../_shared/lib/cache/cache-config';
import { dataCache } from '../../../_shared/lib/cache/data-cache.service';
import { resetInMemoryFirestore } from '../../../_shared/lib/firestore-cache/firestore-memory';
import { googleAuthHandler, sheetHandlers } from '../../../_shared/test/google-sheets-msw';
import { createDivisionTeamsDocument } from '../../../scoring/index.server';
import type { DivisionTeamsDocument, RosterByManagerId } from '../../../teams';
import { generateAutopicksAction } from './generate-autopicks.action';

process.env.KAMMY_FIXTURE_FIRESTORE = '1';

/**
 * Autopick generation (rule 4.6) runs from the admin page for managers missing
 * a submission. The squad lookup reads Firestore directly with no cache seam,
 * so — like the submit action tests — these cover the checks that run before
 * it. The planning itself (`planAutopicks`) is unit-tested with real rosters.
 */

const CUP_CONFIG_TAB = [
    ['Key', 'Value'],
    ['season', '2526'],
    ['league', '1,2'],
    ['r16', '3,4'],
    ['qf', '5,6'],
    ['sf', '7,8'],
    ['final', '10'],
];

const CUP_TAB = [
    [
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
    ],
];

const USER_TEAMS_TAB = [
    ['User ID', 'User Name', 'Team Name', 'Division ID', 'Last Updated'],
    ['ann', 'Ann', 'Ann FC', 'premierLeague', '2026-08-01'],
    ['bob', 'Bob', 'Bob FC', 'premierLeague', '2026-08-01'],
];

const DIVISIONS_TAB = [
    ['id', 'spreadsheetKey', 'label', 'order', 'url', 'promotion', 'relegation', 'cup'],
    ['premierLeague', 'premierLeague', 'Premier League', 1, 'premier-league', 'FALSE', 'TRUE', 'TRUE'],
];

const CUP_BRACKET_TAB = [
    ['Stage', 'Tie', 'Home', 'Away', 'HomeAggregate', 'AwayAggregate', 'Winner', 'Gameweek'],
    ['r16', '0', 'ann', 'cat', '', '', '', ''],
];

const { handlers, store } = sheetHandlers({
    CupConfig: CUP_CONFIG_TAB,
    Cup: CUP_TAB,
    CupBracket: CUP_BRACKET_TAB,
    UserTeams: USER_TEAMS_TAB,
    Divisions: DIVISIONS_TAB,
});
const server = setupServer(googleAuthHandler, ...handlers);

beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
});
beforeEach(() => dataCache.clear());
afterEach(() => {
    server.resetHandlers();
    resetInMemoryFirestore();
    store.reset();
});
afterAll(() => server.close());

describe('generateAutopicksAction', () => {
    it('rejects a gameweek that is not part of the cup', async () => {
        const result = await generateAutopicksAction({ gameweek: 11 });

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/not part of the cup/i);
    });

    it('rejects a missing gameweek', async () => {
        const result = await generateAutopicksAction({ gameweek: Number.NaN });

        expect(result.success).toBe(false);
    });

    it('refuses to autopick while the gameweek is still open', async () => {
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
            {
                fplEvent: { id: 1, finished: false },
                start: new Date('2026-08-01T00:00:00Z'),
                end: new Date('2099-01-01T00:00:00Z'),
            },
            {
                fplEvent: { id: 2, finished: false },
                start: new Date('2099-01-01T00:00:00Z'),
                end: new Date('2099-01-08T00:00:00Z'),
            },
        ]);

        const result = await generateAutopicksAction({ gameweek: 1 });

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/still open for submissions/i);
    });

    // The round's own gameweek (GW3, R16) has no division document yet; GW2's does.
    // Autopicks must generate from that earlier squad, and ONLY for managers on
    // the R16 bracket (ann is in R16; bob was eliminated and must not be autopicked).
    it('generates a team from the most recent earlier squad and skips eliminated managers in knockout rounds', async () => {
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
            {
                fplEvent: { id: 3, deadline_time: '2020-01-02T00:00:00Z', finished: true },
                start: new Date('2020-01-01T00:00:00Z'),
                end: new Date('2020-01-02T00:00:00Z'),
            },
        ]);
        const slot = (playerCode: number, playerName: string, playerPosition: string) => ({
            player: { playerCode, playerName, playerPosition },
        });
        await createDivisionTeamsDocument({
            divisionId: 'premierLeague',
            gameweek: 2,
            lastUpdated: '2026-01-01T00:00:00.000Z',
            teams: {
                ann: {
                    roster: {
                        gk_0: slot(101, 'Alpha', 'gk'),
                        cb_0: slot(102, 'Bravo', 'cb'),
                        fb_0: slot(103, 'Charlie', 'fb'),
                        mid_0: slot(104, 'Delta', 'mid'),
                    },
                },
                bob: {
                    roster: {
                        gk_0: slot(201, 'Echo', 'gk'),
                        cb_0: slot(202, 'Foxtrot', 'cb'),
                        fb_0: slot(203, 'Golf', 'fb'),
                        mid_0: slot(204, 'Hotel', 'mid'),
                    },
                },
            } as unknown as RosterByManagerId,
            metadata: {
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
                pointsLastUpdated: null,
                pointsLastGameweek: null,
            },
        } as DivisionTeamsDocument);

        const result = await generateAutopicksAction({ gameweek: 3 });

        expect(result.success).toBe(true);
        expect(result.message).toContain('Autopicked 1: ann');
        expect(store.values('Cup').some((row) => row.includes('ann'))).toBe(true);
        expect(store.values('Cup').some((row) => row.includes('bob'))).toBe(false);
    });

    it('refuses knockout autopicks when the bracket has not been drawn yet', async () => {
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
            {
                fplEvent: { id: 5, deadline_time: '2020-01-02T00:00:00Z', finished: true },
                start: new Date('2020-01-01T00:00:00Z'),
                end: new Date('2020-01-02T00:00:00Z'),
            },
        ]);

        const result = await generateAutopicksAction({ gameweek: 5 }); // QF has no ties yet

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/no quarter final ties on the bracket/i);
    });

    it('skips bye sides and already-resolved ties in knockout autopicks', async () => {
        store.append('CupBracket', [
            ['qf', '0', 'ann', '', '', '', '', ''], // bye side: no opponent
            ['qf', '1', 'bob', 'cat', '20', '10', 'bob', ''], // already resolved
        ]);
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
            {
                fplEvent: { id: 5, deadline_time: '2020-01-02T00:00:00Z', finished: true },
                start: new Date('2020-01-01T00:00:00Z'),
                end: new Date('2020-01-02T00:00:00Z'),
            },
        ]);

        const result = await generateAutopicksAction({ gameweek: 5 });

        expect(result.success).toBe(true);
        expect(result.message).toMatch(/everyone has submitted/i);
        expect(store.values('Cup')).toHaveLength(1); // header only, nobody autopicked
    });

    it('refuses autopicks for a play-off gameweek whose ties are all resolved', async () => {
        store.append('CupBracket', [['playoff', '0', 'ann', 'bob', '15', '10', 'ann', '11']]);
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
            {
                fplEvent: { id: 11, deadline_time: '2020-01-02T00:00:00Z', finished: true },
                start: new Date('2020-01-01T00:00:00Z'),
                end: new Date('2020-01-02T00:00:00Z'),
            },
        ]);

        const result = await generateAutopicksAction({ gameweek: 11 });

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/not part of the cup/i);
    });

    it('autopicks all eligible managers in a league-stage gameweek even when CupBracket is empty', async () => {
        store.values('CupBracket').splice(1);
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
            {
                fplEvent: { id: 1, deadline_time: '2020-01-02T00:00:00Z', finished: true },
                start: new Date('2020-01-01T00:00:00Z'),
                end: new Date('2020-01-02T00:00:00Z'),
            },
        ]);
        const slot = (playerCode: number, playerName: string, playerPosition: string) => ({
            player: { playerCode, playerName, playerPosition },
        });
        await createDivisionTeamsDocument({
            divisionId: 'premierLeague',
            gameweek: 1,
            lastUpdated: '2026-01-01T00:00:00.000Z',
            teams: {
                ann: {
                    roster: {
                        gk_0: slot(101, 'Alpha', 'gk'),
                        cb_0: slot(102, 'Bravo', 'cb'),
                        fb_0: slot(103, 'Charlie', 'fb'),
                        mid_0: slot(104, 'Delta', 'mid'),
                    },
                },
                bob: {
                    roster: {
                        gk_0: slot(201, 'Echo', 'gk'),
                        cb_0: slot(202, 'Foxtrot', 'cb'),
                        fb_0: slot(203, 'Golf', 'fb'),
                        mid_0: slot(204, 'Hotel', 'mid'),
                    },
                },
            } as unknown as RosterByManagerId,
            metadata: {
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
                pointsLastUpdated: null,
                pointsLastGameweek: null,
            },
        } as DivisionTeamsDocument);

        const result = await generateAutopicksAction({ gameweek: 1 });

        expect(result.success).toBe(true);
        expect(result.message).toContain('Autopicked 2: ann, bob');
    });

    it('supports autopicks for an open play-off gameweek', async () => {
        store.append('CupBracket', [['playoff', '0', 'ann', 'bob', '', '', '', '11']]);
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
            {
                fplEvent: { id: 11, deadline_time: '2020-01-02T00:00:00Z', finished: true },
                start: new Date('2020-01-01T00:00:00Z'),
                end: new Date('2020-01-02T00:00:00Z'),
            },
        ]);
        const slot = (playerCode: number, playerName: string, playerPosition: string) => ({
            player: { playerCode, playerName, playerPosition },
        });
        await createDivisionTeamsDocument({
            divisionId: 'premierLeague',
            gameweek: 10,
            lastUpdated: '2026-01-01T00:00:00.000Z',
            teams: {
                ann: {
                    roster: {
                        gk_0: slot(101, 'Alpha', 'gk'),
                        cb_0: slot(102, 'Bravo', 'cb'),
                        fb_0: slot(103, 'Charlie', 'fb'),
                        mid_0: slot(104, 'Delta', 'mid'),
                    },
                },
                bob: {
                    roster: {
                        gk_0: slot(201, 'Echo', 'gk'),
                        cb_0: slot(202, 'Foxtrot', 'cb'),
                        fb_0: slot(203, 'Golf', 'fb'),
                        mid_0: slot(204, 'Hotel', 'mid'),
                    },
                },
            } as unknown as RosterByManagerId,
            metadata: {
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
                pointsLastUpdated: null,
                pointsLastGameweek: null,
            },
        } as DivisionTeamsDocument);

        const result = await generateAutopicksAction({ gameweek: 11 });

        expect(result.success).toBe(true);
        expect(result.message).toContain('Autopicked 2: ann, bob');
    });

    // The two-document case: the latest scored document (GW2) has another
    // manager in it but not Ann; her most recent squad is GW1's. Autopick must
    // read the same squad the picker and submit read, or Ann can be neither
    // autopicked nor resolved.
    it('falls back per manager when the latest document does not contain them', async () => {
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
            {
                fplEvent: { id: 3, deadline_time: '2020-01-02T00:00:00Z', finished: true },
                start: new Date('2020-01-01T00:00:00Z'),
                end: new Date('2020-01-02T00:00:00Z'),
            },
        ]);
        const slot = (playerCode: number, playerName: string, playerPosition: string) => ({
            player: { playerCode, playerName, playerPosition },
        });
        const seedDoc = async (gameweek: number, teams: RosterByManagerId) =>
            createDivisionTeamsDocument({
                divisionId: 'premierLeague',
                gameweek,
                lastUpdated: '2026-01-01T00:00:00.000Z',
                teams,
                metadata: {
                    createdAt: '2026-01-01T00:00:00.000Z',
                    updatedAt: '2026-01-01T00:00:00.000Z',
                    pointsLastUpdated: null,
                    pointsLastGameweek: null,
                },
            } as DivisionTeamsDocument);
        await seedDoc(2, {
            bob: { roster: { gk_0: slot(201, 'Keeper', 'gk') } },
        } as unknown as RosterByManagerId);
        await seedDoc(1, {
            ann: {
                roster: {
                    gk_0: slot(101, 'Alpha', 'gk'),
                    cb_0: slot(102, 'Bravo', 'cb'),
                    fb_0: slot(103, 'Charlie', 'fb'),
                    mid_0: slot(104, 'Delta', 'mid'),
                },
            },
        } as unknown as RosterByManagerId);

        const result = await generateAutopicksAction({ gameweek: 3 });

        expect(result.success).toBe(true);
        expect(result.message).toContain('Autopicked 1: ann');
    });

    it('autopicks a manager whose only row for the round was REJECTED (#203)', async () => {
        store.append('Cup', [
            ['N', '2020-01-01T12:00:00Z', 'ann', 'premierLeague', '3', 'r16', '1', '101', 'FALSE', ''],
        ]);
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
            {
                fplEvent: { id: 3, deadline_time: '2020-01-02T00:00:00Z', finished: true },
                start: new Date('2020-01-01T00:00:00Z'),
                end: new Date('2020-01-02T00:00:00Z'),
            },
        ]);
        const slot = (playerCode: number, playerName: string, playerPosition: string) => ({
            player: { playerCode, playerName, playerPosition },
        });
        await createDivisionTeamsDocument({
            divisionId: 'premierLeague',
            gameweek: 2,
            lastUpdated: '2026-01-01T00:00:00.000Z',
            teams: {
                ann: {
                    roster: {
                        gk_0: slot(101, 'Alpha', 'gk'),
                        cb_0: slot(102, 'Bravo', 'cb'),
                        fb_0: slot(103, 'Charlie', 'fb'),
                        mid_0: slot(104, 'Delta', 'mid'),
                    },
                },
            } as unknown as RosterByManagerId,
            metadata: {
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
                pointsLastUpdated: null,
                pointsLastGameweek: null,
            },
        } as DivisionTeamsDocument);

        const result = await generateAutopicksAction({ gameweek: 3 });

        expect(result.success).toBe(true);
        expect(result.message).toContain('Autopicked 1: ann');
        const rows = store.values('Cup');
        expect(rows).toHaveLength(3); // header + rejected row + new autopick row
        expect(rows[2]?.[0]).toBe('');
        expect(rows[2]?.[2]).toBe('ann');
        expect(rows[2]?.[7]).toBe('101,102,103,104');
    });

    it('surfaces CupBracket read failures on knockout rounds instead of silently treating the bracket as empty', async () => {
        server.use(
            http.get('https://sheets.googleapis.com/v4/spreadsheets/:id/values/:range', ({ params }) => {
                if (!String(params.range).includes('CupBracket')) return;
                return HttpResponse.json({ error: { code: 403, message: 'denied' } }, { status: 403 });
            }),
        );

        await expect(generateAutopicksAction({ gameweek: 3 })).rejects.toThrow();
        expect(store.values('Cup')).toHaveLength(1);
    });

    it('autopicks only the open tie when a play-off gameweek has both open and resolved ties', async () => {
        store.append('UserTeams', [
            ['cat', 'Cat', 'Cat FC', 'premierLeague', '2026-08-01'],
            ['dee', 'Dee', 'Dee FC', 'premierLeague', '2026-08-01'],
        ]);
        store.append('CupBracket', [
            ['playoff', '0', 'ann', 'cat', '', '', '', '11'], // open
            ['playoff', '1', 'bob', 'dee', '12', '8', 'bob', '11'], // resolved
        ]);
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
            {
                fplEvent: { id: 11, deadline_time: '2020-01-02T00:00:00Z', finished: true },
                start: new Date('2020-01-01T00:00:00Z'),
                end: new Date('2020-01-02T00:00:00Z'),
            },
        ]);
        const slot = (playerCode: number, playerName: string, playerPosition: string) => ({
            player: { playerCode, playerName, playerPosition },
        });
        await createDivisionTeamsDocument({
            divisionId: 'premierLeague',
            gameweek: 10,
            lastUpdated: '2026-01-01T00:00:00.000Z',
            teams: {
                ann: {
                    roster: {
                        gk_0: slot(101, 'Alpha', 'gk'),
                        cb_0: slot(102, 'Bravo', 'cb'),
                        fb_0: slot(103, 'Charlie', 'fb'),
                        mid_0: slot(104, 'Delta', 'mid'),
                    },
                },
                cat: {
                    roster: {
                        gk_0: slot(301, 'India', 'gk'),
                        cb_0: slot(302, 'Juliet', 'cb'),
                        fb_0: slot(303, 'Kilo', 'fb'),
                        mid_0: slot(304, 'Lima', 'mid'),
                    },
                },
                bob: {
                    roster: {
                        gk_0: slot(201, 'Echo', 'gk'),
                        cb_0: slot(202, 'Foxtrot', 'cb'),
                        fb_0: slot(203, 'Golf', 'fb'),
                        mid_0: slot(204, 'Hotel', 'mid'),
                    },
                },
            } as unknown as RosterByManagerId,
            metadata: {
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
                pointsLastUpdated: null,
                pointsLastGameweek: null,
            },
        } as DivisionTeamsDocument);

        const result = await generateAutopicksAction({ gameweek: 11 });

        expect(result.success).toBe(true);
        expect(result.message).toContain('Autopicked 2: ann, cat');
        expect(store.values('Cup').some((row) => row.includes('bob'))).toBe(false);
        expect(store.values('Cup').some((row) => row.includes('dee'))).toBe(false);
    });
});
