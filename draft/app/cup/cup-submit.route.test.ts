/* Location: app/cup/cup-submit.route.test.ts */

import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CACHE_KEYS } from '../_shared/lib/cache/cache-config';
import { dataCache } from '../_shared/lib/cache/data-cache.service';
import { resetInMemoryFirestore } from '../_shared/lib/firestore-cache/firestore-memory';
import { googleAuthHandler, sheetHandlers } from '../_shared/test/google-sheets-msw';
import { createDivisionTeamsDocument } from '../scoring/index.server';
import type { DivisionTeamsDocument, RosterByManagerId } from '../teams';
import * as route from './cup-submit.route';
import type { CupSubmitPageData } from './types/cup-page-types';

process.env.KAMMY_FIXTURE_FIRESTORE = '1';

const CUP_CONFIG_TAB = [
    ['Key', 'Value'],
    ['season', '2526'],
    ['league', '1,2,3'],
    ['r16', '4,5'],
    ['qf', '6,7'],
    ['sf', '8,9'],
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
];

const DIVISIONS_TAB = [
    ['id', 'spreadsheetKey', 'label', 'order', 'url', 'promotion', 'relegation', 'cup'],
    ['premierLeague', 'premierLeague', 'Premier League', 1, 'premier-league', 'FALSE', 'TRUE', 'TRUE'],
];

const CUP_BRACKET_TAB = [['Stage', 'Tie', 'Home', 'Away', 'HomeAggregate', 'AwayAggregate', 'Winner', 'Gameweek']];

const TRANSFERS_TAB = [
    [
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
    ],
];

const { handlers, store } = sheetHandlers({
    CupConfig: CUP_CONFIG_TAB,
    Cup: CUP_TAB,
    CupBracket: CUP_BRACKET_TAB,
    UserTeams: USER_TEAMS_TAB,
    Divisions: DIVISIONS_TAB,
    'premierLeague-transfers': TRANSFERS_TAB,
});
const server = setupServer(googleAuthHandler, ...handlers);

const makeEvent = (id: number, start: string, end: string) => ({
    fplEvent: { id, name: `Gameweek ${id}`, is_current: id === 3, deadline_time: end, finished: id < 3 },
    gameWeekIndex: id - 1,
    start: new Date(start),
    end: new Date(end),
    isCurrent: id === 3,
    isNext: id === 4,
    hasPassed: id < 3,
});

const makePlayer = (code: number, webName: string, position: string) => ({
    id: code,
    code,
    web_name: webName,
    first_name: webName,
    second_name: webName,
    team_code: code,
    draft: { position, isHidden: false, isNew: false, pointsTotal: 0 },
});

const load = async (search = '') => {
    const result = await route.loader({
        request: new Request(`http://localhost/cup/submit${search}`),
    } as Parameters<typeof route.loader>[0]);
    return (result as unknown as { data: CupSubmitPageData }).data;
};

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
beforeEach(() => dataCache.clear());
afterEach(() => {
    server.resetHandlers();
    resetInMemoryFirestore();
    store.reset();
});
afterAll(() => server.close());

describe('/cup/submit loader — projected squad', () => {
    it('passes selectionGameweekData through to getCupSubmitData and surfaces pending transfers', async () => {
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
            makeEvent(1, '2020-01-01T00:00:00Z', '2020-01-02T00:00:00Z'),
            makeEvent(2, '2020-01-02T00:00:00Z', '2020-01-03T00:00:00Z'),
            makeEvent(3, '2020-01-03T00:00:00Z', '2099-01-01T00:00:00Z'),
        ]);
        await dataCache.get(CACHE_KEYS.FPL.FIXTURES, async () => []);
        await dataCache.get(CACHE_KEYS.FPL.TEAMS, async () => []);
        await dataCache.get(CACHE_KEYS.FPL.PLAYERS, async () => [
            makePlayer(101, 'Keeper', 'gk'),
            makePlayer(102, 'Back', 'cb'),
            makePlayer(103, 'Fullback', 'fb'),
            makePlayer(104, 'MidOut', 'mid'),
            makePlayer(205, 'MidIn', 'mid'),
        ]);

        const slot = (playerCode: number, playerName: string, playerPosition: string) => ({
            player: { playerCode, playerName, playerPosition, isSub: false },
        });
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
            } as unknown as RosterByManagerId,
            metadata: {
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
                pointsLastUpdated: null,
                pointsLastGameweek: null,
            },
        } as DivisionTeamsDocument);

        store.append('premierLeague-transfers', [
            ['', '2026-01-05T12:00:00Z', 'ann', 'MidOut', '104', 'MidIn', '205', 'Transfer', '', '', ''],
        ]);

        const pageData = await load('?userId=ann&gameweek=3');

        expect(pageData.selectedGameweek).toBe(3);
        expect(pageData.squadGameweek).toBe(2);
        expect(pageData.hasPendingTransfers).toBe(true);
        expect(pageData.squad.map((p) => p.code)).toEqual([101, 102, 103, 205]);
        expect(pageData.squad.find((p) => p.code === 205)?.isPending).toBe(true);
        expect(pageData.squad.find((p) => p.code === 205)?.replacingPlayerName).toBe('MidOut');
        expect(pageData.squad.find((p) => p.code === 101)?.isPending).toBe(false);
        expect(pageData.squad.find((p) => p.code === 101)?.replacingPlayerName).toBeUndefined();
    });

    it('returns per-stage gameweeks, club fixtures, used-in-GW map, and player club metadata', async () => {
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
            makeEvent(1, '2020-01-01T00:00:00Z', '2020-01-02T00:00:00Z'),
            makeEvent(2, '2020-01-02T00:00:00Z', '2020-01-03T00:00:00Z'),
            makeEvent(3, '2020-01-03T00:00:00Z', '2099-01-01T00:00:00Z'),
        ]);
        await dataCache.get(CACHE_KEYS.FPL.TEAMS, async () => [
            { id: 1, code: 101, name: 'Arsenal', short_name: 'ARS' },
            { id: 2, code: 102, name: 'Chelsea', short_name: 'CHE' },
        ]);
        await dataCache.get(CACHE_KEYS.FPL.FIXTURES, async () => [
            {
                event: 1,
                team_h: 1,
                team_a: 2,
                team_h_difficulty: 3,
                team_a_difficulty: 4,
                kickoff_time: '2020-01-01T15:00:00Z',
                started: true,
                finished: true,
                team_h_score: 1,
                team_a_score: 0,
            },
            {
                event: 3,
                team_h: 2,
                team_a: 1,
                team_h_difficulty: 4,
                team_a_difficulty: 3,
                kickoff_time: '2099-01-01T15:00:00Z',
                started: false,
                finished: false,
                team_h_score: 0,
                team_a_score: 0,
            },
        ]);
        await dataCache.get(CACHE_KEYS.FPL.PLAYERS, async () => [
            makePlayer(101, 'Keeper', 'gk'),
            makePlayer(102, 'Back', 'cb'),
            {
                ...makePlayer(999, 'Hidden', 'mid'),
                draft: { position: 'mid', isHidden: true, isNew: false, pointsTotal: 0 },
            },
        ]);

        const slot = (playerCode: number, playerName: string, playerPosition: string) => ({
            player: { playerCode, playerName, playerPosition, isSub: false },
        });
        await createDivisionTeamsDocument({
            divisionId: 'premierLeague',
            gameweek: 2,
            lastUpdated: '2026-01-01T00:00:00.000Z',
            teams: {
                ann: {
                    roster: {
                        gk_0: slot(101, 'Keeper', 'gk'),
                        cb_0: slot(102, 'Back', 'cb'),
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

        store.append('Cup', [
            ['CONFIRMED', '2020-01-01T10:00:00Z', 'ann', 'premierLeague', '1', 'league', '1', '101', 'FALSE', ''],
        ]);

        const pageData = await load('?userId=ann&gameweek=3');

        expect(pageData.stageGameweeks).toEqual([
            { gameweek: 1, label: 'GW1', isCurrent: false, isCompleted: true },
            { gameweek: 2, label: 'GW2', isCurrent: false, isCompleted: true },
            { gameweek: 3, label: 'GW3', isCurrent: true, isCompleted: false },
        ]);
        expect(pageData.usedPlayersByGameweek).toEqual({ 101: 1 });
        expect(pageData.squad[0]).toMatchObject({ code: 101, teamCode: 101, clubShortName: 'ARS' });
        expect(pageData.allPlayers).toEqual([
            { code: 102, name: 'Back', position: 'cb', teamCode: 102, clubShortName: 'CHE' },
            { code: 101, name: 'Keeper', position: 'gk', teamCode: 101, clubShortName: 'ARS' },
        ]);
        expect(pageData.stageFixturesByTeamCode[101]).toEqual([
            { gameweek: 1, fixtures: [{ opponent: 'CHE', isHome: true, difficulty: 3 }] },
            { gameweek: 2, fixtures: [] },
            { gameweek: 3, fixtures: [{ opponent: 'CHE', isHome: false, difficulty: 3 }] },
        ]);
    });

    it('returns L1/L2 stage headers and leg-1 reuse lock for a two-legged knockout round, even if FPL players lookup fails', async () => {
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
            makeEvent(3, '2020-01-03T00:00:00Z', '2020-01-04T00:00:00Z'),
            makeEvent(4, '2020-01-04T00:00:00Z', '2020-01-05T00:00:00Z'),
            makeEvent(5, '2020-01-05T00:00:00Z', '2099-01-01T00:00:00Z'),
        ]);
        await dataCache.get(CACHE_KEYS.FPL.TEAMS, async () => []);
        await dataCache.get(CACHE_KEYS.FPL.FIXTURES, async () => []);
        // Leave CACHE_KEYS.FPL.PLAYERS unseeded so getPlayersByCode() hits empty Firestore and degrades gracefully.

        const slot = (playerCode: number, playerName: string, playerPosition: string) => ({
            player: { playerCode, playerName, playerPosition, isSub: false },
        });
        await createDivisionTeamsDocument({
            divisionId: 'premierLeague',
            gameweek: 4,
            lastUpdated: '2026-01-01T00:00:00.000Z',
            teams: {
                ann: {
                    roster: {
                        gk_0: slot(101, 'Keeper', 'gk'),
                        cb_0: slot(102, 'Back', 'cb'),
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

        store.append('Cup', [
            ['CONFIRMED', '2020-01-04T10:00:00Z', 'ann', 'premierLeague', '4', 'r16', '1', '101', 'FALSE', ''],
        ]);

        const pageData = await load('?userId=ann&gameweek=5');

        expect(pageData.stageGameweeks).toEqual([
            { gameweek: 4, label: 'L1 · GW4', legLabel: 'L1', isCurrent: false, isCompleted: true },
            { gameweek: 5, label: 'L2 · GW5', legLabel: 'L2', isCurrent: true, isCompleted: false },
        ]);
        expect(pageData.usedPlayersByGameweek).toEqual({ 101: 4 });
        expect(pageData.squad.map((p) => p.code)).toEqual([101, 102]);
        expect(pageData.squad[0]?.teamCode).toBeUndefined();
    });

    it('strips open-round submitted picks and unrevealed other-round picks from loader output, and forwards submissionId from action', async () => {
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
            makeEvent(1, '2020-01-01T00:00:00Z', '2020-01-02T00:00:00Z'), // deadline passed
            makeEvent(2, '2020-01-02T00:00:00Z', '2099-01-01T00:00:00Z'), // currently open
            makeEvent(3, '2099-01-01T00:00:00Z', '2099-02-01T00:00:00Z'), // future league GW (open while stage is open)
            makeEvent(4, '2099-02-01T00:00:00Z', '2099-03-01T00:00:00Z'), // undrawn R16 (closed until drawn)
        ]);
        await dataCache.get(CACHE_KEYS.FPL.TEAMS, async () => []);
        await dataCache.get(CACHE_KEYS.FPL.FIXTURES, async () => []);
        await dataCache.get(CACHE_KEYS.FPL.PLAYERS, async () => [
            makePlayer(101, 'Keeper', 'gk'),
            makePlayer(102, 'Back', 'cb'),
            makePlayer(103, 'Fullback', 'fb'),
            makePlayer(104, 'Mid', 'mid'),
            makePlayer(105, 'Wing', 'wa'),
        ]);

        const slot = (playerCode: number, playerName: string, playerPosition: string) => ({
            player: { playerCode, playerName, playerPosition, isSub: false },
        });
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
                        mid_0: slot(104, 'Mid', 'mid'),
                        wa_0: slot(105, 'Wing', 'wa'),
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

        store.append('Cup', [
            ['CONFIRMED', '2020-01-01T10:00:00Z', 'ann', 'premierLeague', '1', 'league', '1', '101', 'FALSE', ''],
            [
                'PENDING',
                '2026-01-05T10:00:00Z',
                'ann',
                'premierLeague',
                '2',
                'league',
                '1',
                '102,103,104,105',
                'FALSE',
                '',
            ],
        ]);

        // Viewing open GW2: hasExistingSubmission is true, submitted player codes are absent, closed GW1 is in usedPlayersByGameweek.
        const gw2 = await load('?userId=ann&gameweek=2');
        expect(gw2.hasExistingSubmission).toBe(true);
        expect(gw2.submissionOpen).toBe(true);
        expect(gw2.deadlinePassed).toBe(false);
        expect('existingPlayers' in gw2).toBe(false);
        expect(gw2.usedPlayersByGameweek).toEqual({ 101: 1 });

        // Viewing future league GW3: open immediately so managers can submit all league legs, while GW2's picks stay hidden.
        const gw3 = await load('?userId=ann&gameweek=3');
        expect(gw3.submissionOpen).toBe(true);
        expect(gw3.deadlinePassed).toBe(false);
        expect(gw3.usedPlayersByGameweek).toEqual({ 101: 1 });

        // Viewing undrawn R16 GW4 while League is open: stays closed until the draw is made.
        const gw4 = await load('?userId=ann&gameweek=4');
        expect(gw4.submissionOpen).toBe(false);
        expect(gw4.deadlinePassed).toBe(false);
        expect(gw4.submissionClosedReason).toBe('stage_not_open');

        // Route action forwards a non-empty submissionId on successful submit.
        const form = new FormData();
        form.set('manager', 'ann');
        form.set('division', 'premierLeague');
        form.set('gameweek', '2');
        form.set('players', '102,103,104,105');
        const actionResult = await route.action({
            request: new Request('http://localhost/cup/submit', { method: 'POST', body: form }),
            params: {},
            context: {} as never,
            unstable_pattern: '',
        });
        expect((actionResult as { data: { success?: boolean; submissionId?: string } }).data).toMatchObject({
            success: true,
            submissionId: expect.any(String),
        });
    });
});
