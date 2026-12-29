/* Location: app/cup/server/cup-squad.server.test.ts */

import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CACHE_KEYS } from '../../_shared/lib/cache/cache-config';
import { dataCache } from '../../_shared/lib/cache/data-cache.service';
import { resetInMemoryFirestore } from '../../_shared/lib/firestore-cache/firestore-memory';
import type { GameWeekData } from '../../_shared/lib/fpl/fpl-types';
import { googleAuthHandler, sheetHandlers } from '../../_shared/test/google-sheets-msw';
import { createDivisionTeamsDocument } from '../../scoring/index.server';
import type { DivisionTeamsDocument, RosterByManagerId } from '../../teams';
import { getProjectedCupSquad } from './cup-squad.server';

process.env.KAMMY_FIXTURE_FIRESTORE = '1';

const TRANSFERS_HEADER = [
    'Status',
    'Timestamp',
    'Manager',
    'Transfer Out',
    'Code Out',
    'Transfer In',
    'Code In',
    'Transfer Type',
    'Comment',
    'Loan To',
    'Loan From',
];

const { handlers, store } = sheetHandlers({
    'premierLeague-transfers': [TRANSFERS_HEADER],
});
const server = setupServer(googleAuthHandler, ...handlers);

const makeEvent = (id: number, start: string, end: string): GameWeekData =>
    ({
        fplEvent: { id, name: `Gameweek ${id}`, is_current: id === 3, deadline_time: end, finished: id < 3 },
        gameWeekIndex: id - 1,
        start: new Date(start),
        end: new Date(end),
        isCurrent: id === 3,
        isNext: id === 4,
        hasPassed: id < 3,
    }) as unknown as GameWeekData;

const GW2 = makeEvent(2, '2020-01-02T00:00:00Z', '2020-01-03T00:00:00Z');
const GW3 = makeEvent(3, '2020-01-03T00:00:00Z', '2099-01-01T00:00:00Z');
const GW4 = makeEvent(4, '2099-01-01T00:00:00Z', '2099-02-01T00:00:00Z');

const makePlayer = (code: number, webName: string, position: string) => ({
    id: code,
    code,
    web_name: webName,
    first_name: webName,
    second_name: webName,
    team_code: code,
    draft: { position, isHidden: false, isNew: false, pointsTotal: 0 },
});

const slot = (playerCode: number, playerName: string, playerPosition: string) => ({
    player: { playerCode, playerName, playerPosition, isSub: false },
});

async function seedWorld() {
    await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
        makeEvent(1, '2020-01-01T00:00:00Z', '2020-01-02T00:00:00Z'),
        GW2,
        GW3,
        GW4,
    ]);
    await dataCache.get(CACHE_KEYS.FPL.PLAYERS, async () => [
        makePlayer(101, 'Keeper', 'gk'),
        makePlayer(102, 'Back', 'cb'),
        makePlayer(103, 'Fullback', 'fb'),
        makePlayer(104, 'MidOut', 'mid'),
        makePlayer(205, 'MidIn', 'mid'),
        makePlayer(301, 'BobKeeper', 'gk'),
        makePlayer(304, 'BobMid', 'mid'),
    ]);

    await createDivisionTeamsDocument({
        divisionId: 'premierLeague',
        gameweek: 2,
        lastUpdated: '2026-01-01T00:00:00.000Z',
        teams: {
            ann: {
                roster: {
                    gk_0: slot(101, 'Keeper', 'gk'),
                    cb_0: slot(102, 'Back', 'cb'),
                    fb_0: slot(103, 'Fullback', 'fb'),
                    mid_0: slot(104, 'MidOut', 'mid'),
                },
            },
            bob: {
                roster: {
                    gk_0: slot(301, 'BobKeeper', 'gk'),
                    mid_0: slot(304, 'BobMid', 'mid'),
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
}

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
beforeEach(() => dataCache.clear());
afterEach(() => {
    server.resetHandlers();
    resetInMemoryFirestore();
    store.reset();
});
afterAll(() => server.close());

describe('getProjectedCupSquad', () => {
    it('projects a pending transfer and badges the incoming player as pending', async () => {
        await seedWorld();
        store.append('premierLeague-transfers', [
            ['', '2026-01-05T12:00:00Z', 'ann', 'MidOut', '104', 'MidIn', '205', 'Transfer', '', '', ''],
        ]);

        const result = await getProjectedCupSquad({
            divisionId: 'premierLeague',
            managerId: 'ann',
            roundGameweek: 3,
            selectionGameweekData: GW3,
        });

        expect(result).not.toBeNull();
        expect(result?.hasPendingTransfers).toBe(true);
        expect(result?.squadGameweek).toBe(2);
        expect(result?.squad.map((p) => p.code)).toEqual([101, 102, 103, 205]);
        expect(result?.squad.find((p) => p.code === 205)?.isPending).toBe(true);
        expect(result?.squad.find((p) => p.code === 205)?.replacingPlayerName).toBe('MidOut');
        expect(result?.squad.find((p) => p.code === 101)?.isPending).toBe(false);
        expect(result?.squad.find((p) => p.code === 101)?.replacingPlayerName).toBeUndefined();
    });

    it('projects current open-gameweek transfers when viewing a future cup round', async () => {
        await seedWorld();
        store.append('premierLeague-transfers', [
            ['', '2026-01-05T12:00:00Z', 'ann', 'MidOut', '104', 'MidIn', '205', 'Transfer', '', '', ''],
        ]);

        const result = await getProjectedCupSquad({
            divisionId: 'premierLeague',
            managerId: 'ann',
            roundGameweek: 4,
            selectionGameweekData: GW3,
        });

        expect(result?.hasPendingTransfers).toBe(true);
        expect(result?.squad.map((p) => p.code)).toContain(205);
        expect(result?.squad.map((p) => p.code)).not.toContain(104);
    });

    it('does not project open-gameweek transfers onto a past committed gameweek', async () => {
        await seedWorld();
        store.append('premierLeague-transfers', [
            ['', '2026-01-05T12:00:00Z', 'ann', 'MidOut', '104', 'MidIn', '205', 'Transfer', '', '', ''],
        ]);

        const result = await getProjectedCupSquad({
            divisionId: 'premierLeague',
            managerId: 'ann',
            roundGameweek: 2,
            selectionGameweekData: GW3,
        });

        expect(result?.hasPendingTransfers).toBe(false);
        expect(result?.squadGameweek).toBeNull();
        expect(result?.squad.map((p) => p.code)).toEqual([101, 102, 103, 104]);
    });

    it('does not project next open-gameweek transfers onto a past uncommitted round', async () => {
        await seedWorld();
        // GW3 deadline has passed and selection rolled over to GW4, while GW3 is not committed yet (latest doc is GW2).
        const gw3Closed = makeEvent(3, '2020-01-03T00:00:00Z', '2020-01-04T00:00:00Z');
        const gw4Open = makeEvent(4, '2020-01-04T00:00:00Z', '2099-01-01T00:00:00Z');
        dataCache.clear();
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
            makeEvent(1, '2020-01-01T00:00:00Z', '2020-01-02T00:00:00Z'),
            GW2,
            gw3Closed,
            gw4Open,
        ]);
        await dataCache.get(CACHE_KEYS.FPL.PLAYERS, async () => [
            makePlayer(101, 'Keeper', 'gk'),
            makePlayer(102, 'Back', 'cb'),
            makePlayer(103, 'Fullback', 'fb'),
            makePlayer(104, 'MidOut', 'mid'),
            makePlayer(205, 'MidIn', 'mid'),
        ]);
        store.append('premierLeague-transfers', [
            ['', '2026-01-05T12:00:00Z', 'ann', 'MidOut', '104', 'MidIn', '205', 'Transfer', '', '', ''],
        ]);

        const result = await getProjectedCupSquad({
            divisionId: 'premierLeague',
            managerId: 'ann',
            roundGameweek: 3,
            selectionGameweekData: gw4Open,
        });

        expect(result?.hasPendingTransfers).toBe(false);
        expect(result?.squadGameweek).toBe(2);
        expect(result?.squad.map((p) => p.code)).toEqual([101, 102, 103, 104]);
    });

    it('projects a contested pending transfer only onto the first valid claimant', async () => {
        await seedWorld();
        store.append('premierLeague-transfers', [
            ['', '2026-01-05T12:00:00Z', 'ann', 'MidOut', '104', 'MidIn', '205', 'Transfer', '', '', ''],
            ['', '2026-01-05T12:05:00Z', 'bob', 'BobMid', '304', 'MidIn', '205', 'Transfer', '', '', ''],
        ]);

        const ann = await getProjectedCupSquad({
            divisionId: 'premierLeague',
            managerId: 'ann',
            roundGameweek: 3,
            selectionGameweekData: GW3,
        });
        const bob = await getProjectedCupSquad({
            divisionId: 'premierLeague',
            managerId: 'bob',
            roundGameweek: 3,
            selectionGameweekData: GW3,
        });

        expect(ann?.squad.map((p) => p.code)).toContain(205);
        expect(ann?.squad.find((p) => p.code === 205)?.isPending).toBe(true);
        expect(bob?.hasPendingTransfers).toBe(false);
        expect(bob?.squad.map((p) => p.code)).toEqual([301, 304]);
    });

    it('projects a pending loan-in onto the borrower squad and marks the loaned player as pending', async () => {
        await seedWorld();
        store.append('premierLeague-transfers', [
            ['', '2026-01-05T12:00:00Z', 'ann', 'MidOut', '104', 'BobMid', '304', 'Loan Start', '', '', 'bob'],
        ]);

        const ann = await getProjectedCupSquad({
            divisionId: 'premierLeague',
            managerId: 'ann',
            roundGameweek: 3,
            selectionGameweekData: GW3,
        });

        expect(ann?.hasPendingTransfers).toBe(true);
        expect(ann?.squad.map((p) => p.code)).toContain(304);
        expect(ann?.squad.find((p) => p.code === 304)?.isPending).toBe(true);
        expect(ann?.squad.map((p) => p.code)).not.toContain(104);
    });

    it('keeps both players selectable on a pending starter/sub SWAP without false pending badges', async () => {
        await seedWorld();
        await createDivisionTeamsDocument({
            divisionId: 'premierLeague',
            gameweek: 2,
            lastUpdated: '2026-01-01T00:00:00.000Z',
            teams: {
                ann: {
                    roster: {
                        gk_0: slot(101, 'Keeper', 'gk'),
                        cb_0: slot(102, 'Back', 'cb'),
                        fb_0: slot(103, 'Fullback', 'fb'),
                        mid_0: slot(104, 'MidOut', 'mid'),
                        sub_0: { player: { playerCode: 205, playerName: 'MidIn', playerPosition: 'mid', isSub: true } },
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

        store.append('premierLeague-transfers', [
            ['', '2026-01-05T12:00:00Z', 'ann', 'MidOut', '104', 'MidIn', '205', 'Swap', '', '', ''],
        ]);

        const ann = await getProjectedCupSquad({
            divisionId: 'premierLeague',
            managerId: 'ann',
            roundGameweek: 3,
            selectionGameweekData: GW3,
        });

        expect(ann?.squad.map((p) => p.code)).toEqual([101, 102, 103, 205, 104]);
        expect(ann?.squad.every((p) => !p.isPending)).toBe(true);
    });

    it('falls back cleanly to the committed squad if the transfer sheet fails', async () => {
        await seedWorld();
        server.use(
            http.get('https://sheets.googleapis.com/v4/spreadsheets/:id/values/:range', ({ params }) => {
                if (!String(params.range).includes('premierLeague-transfers')) return;
                return HttpResponse.json({ error: { code: 500, message: 'boom' } }, { status: 500 });
            }),
        );

        const result = await getProjectedCupSquad({
            divisionId: 'premierLeague',
            managerId: 'ann',
            roundGameweek: 3,
            selectionGameweekData: GW3,
        });

        expect(result?.hasPendingTransfers).toBe(false);
        expect(result?.squad.map((p) => p.code)).toEqual([101, 102, 103, 104]);
    });
});
