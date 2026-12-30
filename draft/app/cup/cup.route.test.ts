/* Location: app/cup/cup.route.test.ts */

import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CACHE_KEYS } from '../_shared/lib/cache/cache-config';
import { dataCache } from '../_shared/lib/cache/data-cache.service';
import { googleAuthHandler, sheetValuesHandler } from '../_shared/test/google-sheets-msw';
import type { EnhancedPlayerData } from '../_shared/types/player-types';
import * as route from './cup.route';

/**
 * The first route-loader test — the boundary `testing-conventions.md` names as the most
 * valuable place to test, and the one that had no coverage at all.
 *
 * The loader is exercised end to end: the real sheets client and its parsing run behind
 * MSW, the real cup config parsing runs, and the real (pure) `getCupPageData` computes
 * the page. Nothing is module-mocked. The FPL side reads Firestore over gRPC, which MSW
 * cannot intercept, so those values are seeded through the app's own in-memory cache.
 *
 * What it asserts is what the page receives for a given URL — not how the loader is
 * assembled — so it should survive the loader being refactored.
 */

/**
 * A gameweek's `end` is what decides whether submitted squads are revealed —
 * `isDeadlinePassed` compares it against now, not `deadline_time`. The loader takes no
 * clock, so moving `end` either side of the real `now` is the lever these tests pull.
 */
const gameweek = (id: number, end: string) => ({
    fplEvent: { id, name: `Gameweek ${id}`, is_current: false, deadline_time: end },
    gameWeekIndex: id - 1,
    start: new Date('2020-01-01T11:00:00Z'),
    end: new Date(end),
    isCurrent: false,
    isNext: false,
    hasPassed: false,
});

const FUTURE = '2099-01-01T11:00:00Z';
const FINISHED = '2020-01-02T11:00:00Z';

/**
 * A coherent calendar, not a flag.
 *
 * Which gameweek is in focus is derived from the deadlines rather than read off a stored
 * `isCurrent` — see `findSelectionGameweek` — so these have to be a real season: GW1 and
 * GW2 behind us, GW3 the one still open, GW4 and GW5 ahead. Setting `isCurrent` on a
 * gameweek whose deadline was in 2099, as this used to, no longer means anything.
 *
 * GW3 is the round in focus. It is still open unless a test says otherwise.
 */
const PLAYED = ['2020-01-01T11:00:00Z', '2020-01-01T12:00:00Z'];
const AHEAD = ['2099-06-01T11:00:00Z', '2099-12-01T11:00:00Z'];

const events = (gw3End = FUTURE) => [
    gameweek(1, PLAYED[0]),
    gameweek(2, PLAYED[1]),
    gameweek(3, gw3End),
    gameweek(4, AHEAD[0]),
    gameweek(5, AHEAD[1]),
];

const USER_TEAMS_TAB = [
    ['User ID', 'User Name', 'Team Name', 'Division ID', 'Last Updated'],
    ['ann', 'Ann', 'Ann FC', 'premierLeague', '2026-08-01'],
    ['bob', 'Bob', 'Bob FC', 'championship', '2026-08-01'],
    // Cat is in a division that does not play in the cup. She is here deliberately: every
    // assertion in this file that expects Ann and Bob is now also a guard that she was
    // filtered out. If the loader stops filtering, they all fail at once.
    ['cat', 'Cat', 'Cat FC', 'greatScott', '2026-08-01'],
];

/** Which divisions play in the cup is data. greatScott does not. */
const DIVISIONS_TAB = [
    ['id', 'spreadsheetKey', 'label', 'order', 'url', 'promotion', 'relegation', 'cup'],
    ['premierLeague', 'premierLeague', 'Premier League', 1, 'premier-league', 'FALSE', 'TRUE', 'TRUE'],
    ['championship', 'championship', 'Championship', 2, 'championship', 'TRUE', 'TRUE', 'TRUE'],
    ['leagueOne', 'leagueOne', 'League One', 3, 'league-one', 'TRUE', 'FALSE', 'TRUE'],
    ['greatScott', 'greatScott', 'Great Scott League', 4, 'great-scott', 'FALSE', 'FALSE', 'FALSE'],
];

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
    ['Y', '2026-08-12T10:00:00Z', 'ann', 'premierLeague', '3', 'league', '1', '118748,223340', 'FALSE', ''],
];

const POINTS_TAB = [
    ['playerCode', 'webName', 'position', 'teamName', 'gw-1', 'gw-2', 'gw-3'],
    ['118748', 'Salah', 'mid', 'Liverpool', '7', '3', '9'],
    ['223340', 'Saliba', 'cb', 'Arsenal', '11', '5', '6'],
];

const CUP_BRACKET_TAB = [['Stage', 'Tie', 'Home', 'Away', 'HomeAggregate', 'AwayAggregate', 'Winner']];

const allTabs = (over: Record<string, (string | number)[][]> = {}) =>
    sheetValuesHandler({
        UserTeams: USER_TEAMS_TAB,
        Divisions: DIVISIONS_TAB,
        CupConfig: CUP_CONFIG_TAB,
        Cup: CUP_TAB,
        'player-gw-points': POINTS_TAB,
        CupBracket: CUP_BRACKET_TAB,
        ...over,
    });

const server = setupServer(googleAuthHandler, allTabs());

/** The FPL reads sit behind Firestore; seed them through the real cache API. */
async function seedFpl(gw3End?: string, players: Partial<EnhancedPlayerData>[] = []) {
    await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => events(gw3End));
    await dataCache.get(CACHE_KEYS.FPL.PLAYERS, async () => players);
}

/** A request for the cup page, optionally at a specific gameweek. */
const cupRequest = (search = '') => new Request(`http://localhost/cup${search}`);

const load = async (search = '') => {
    // The loader only reads `request`; params/context are required by the signature.
    const result = await route.loader({ request: cupRequest(search) } as Parameters<typeof route.loader>[0]);
    return (result as { data: Awaited<ReturnType<typeof route.loader>>['data'] }).data;
};

beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
});
beforeEach(async () => {
    dataCache.clear();
    await seedFpl();
});
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe('the cup page loader', () => {
    it('returns the page the managers and their teams', async () => {
        const pageData = await load();

        expect(pageData.hasConfig).toBe(true);
        expect(pageData.userTeams.map((team) => team.userName)).toEqual(['Ann', 'Bob']);
    });

    // With no ?gameweek, the loader shows the current gameweek when it is a cup
    // gameweek. GW3 is current and is in the league stage, so that is what should load.
    it('defaults to the current gameweek when it is a cup gameweek', async () => {
        const pageData = await load();

        expect(pageData.selectedGameweek).toBe(3);
    });

    // An explicit ?gameweek always wins -- that is what the leg switcher and deep links send.
    it('honours an explicit ?gameweek even when ?stage is also supplied', async () => {
        const pageData = await load('?gameweek=2&stage=r16');

        expect(pageData.selectedGameweek).toBe(2);
        expect(pageData.activeStage).toBe('league');
    });

    it('returns stage tabs, per-GW league rounds, honours ?stage=r16, and ignores unknown ?stage values', async () => {
        const leaguePage = await load();

        expect(leaguePage.activeStage).toBe('league');
        expect(leaguePage.stageTabs.map((tab) => tab.stage)).toEqual(['league', 'r16', 'qf', 'sf', 'final']);
        expect(leaguePage.leagueGameweeks).toEqual([1, 2, 3]);
        const ann = leaguePage.rows.find((row) => row.manager === 'ann');
        expect(ann?.rounds.map((r) => [r.gameweek, r.visibility])).toEqual([
            [1, 'not_submitted'],
            [2, 'not_submitted'],
            [3, 'submitted_hidden'],
        ]);

        const knockoutPage = await load('?stage=r16');
        expect(knockoutPage.activeStage).toBe('r16');
        expect(knockoutPage.round?.stage).toBe('r16');

        const bogusStagePage = await load('?stage=bogus');
        expect(bogusStagePage.activeStage).toBe('league');
        expect(bogusStagePage.selectedGameweek).toBe(3);
    });

    it('reads the configured cup rounds from the sheet', async () => {
        const pageData = await load();

        expect(pageData.round?.gameweek).toBe(3);
        expect(pageData.round?.stage).toBe('league');
    });

    // The point of the cup's visibility mechanic: before the deadline nobody can see
    // anyone else's squad, so points stay hidden even though they are computable. This
    // is what issue #60 is about -- the server, not the UI, has to hold this line.
    it('hides a submitted squad and its points until the deadline passes', async () => {
        const pageData = await load();
        const ann = pageData.rows.find((row) => row.manager === 'ann');

        expect(pageData.deadlinePassed).toBe(false);
        expect(ann?.players).toBeNull();
        expect(ann?.points).toBeNull();
    });

    // Once the deadline has gone, the squad is revealed and scored from that gameweek's
    // column only: Salah 9 + Saliba 6 in GW3.
    // `?gameweek=3` because once GW3's deadline passes the page's default moves on to
    // GW4, the round now open. Looking back at a finished round is what the gameweek
    // selector is for, and it is the round with submissions on it that this is about.
    it('reveals and scores a submitted squad once the deadline has passed', async () => {
        dataCache.clear();
        await seedFpl(FINISHED);

        const pageData = await load('?gameweek=3');
        const ann = pageData.rows.find((row) => row.manager === 'ann');

        expect(pageData.deadlinePassed).toBe(true);
        expect(ann?.players).toEqual([118748, 223340]);
        expect(ann?.picks).toEqual([
            { code: 118748, name: 'Salah', points: 9 },
            { code: 223340, name: 'Saliba', points: 6 },
        ]);
        expect(ann?.points).toBe(15);
        expect(ann?.isAutopick).toBe(false);
    });

    it('resolves revealed player names from FPL players even when player-gw-points is empty and flags autopicks', async () => {
        dataCache.clear();
        await seedFpl(FINISHED, [
            { code: 141746, web_name: 'B.Fernandes' },
            { code: 226182, web_name: 'Bogle' },
        ]);
        server.use(
            allTabs({
                CupConfig: [...CUP_CONFIG_TAB, ['leagueSize', '2'], ['leagues', 'ann,bob']],
                'player-gw-points': [['playerCode', 'webName', 'position', 'teamName']],
                Cup: [
                    CUP_TAB[0],
                    [
                        '',
                        '2026-08-12T10:00:00Z',
                        'ann',
                        'premierLeague',
                        '3',
                        'league',
                        '1',
                        '141746,226182',
                        'TRUE',
                        'autopick',
                    ],
                    // Google Sheets omits trailing empty cells, so AdminReason is absent on manual rows.
                    ['', '2026-08-12T10:05:00Z', 'bob', 'championship', '3', 'league', '1', '141746', 'FALSE'],
                ],
            }),
        );

        const pageData = await load('?gameweek=3');
        const ann = pageData.rows.find((row) => row.manager === 'ann');
        const bob = pageData.rows.find((row) => row.manager === 'bob');
        const leagueAnn = pageData.leagueTables[0]?.entries.find((entry) => entry.manager === 'ann');
        const leagueBob = pageData.leagueTables[0]?.entries.find((entry) => entry.manager === 'bob');

        expect(ann?.picks).toEqual([
            { code: 141746, name: 'B.Fernandes', points: 0 },
            { code: 226182, name: 'Bogle', points: 0 },
        ]);
        expect(ann?.isAutopick).toBe(true);
        expect(bob?.picks).toEqual([{ code: 141746, name: 'B.Fernandes', points: 0 }]);
        expect(bob?.isAutopick).toBe(false);
        expect(leagueAnn?.isAutopick).toBe(true);
        expect(leagueAnn?.picks).toEqual(ann?.picks);
        expect(leagueBob?.isAutopick).toBe(false);
    });

    it('degrades gracefully to player-gw-points names when FPL players cache is unavailable', async () => {
        dataCache.clear();
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => events(FINISHED));
        // Leave CACHE_KEYS.FPL.PLAYERS unseeded so getPlayersByCode() rejects/degrades to {}.

        const pageData = await load('?gameweek=3');
        const ann = pageData.rows.find((row) => row.manager === 'ann');

        expect(ann?.picks).toEqual([
            { code: 118748, name: 'Salah', points: 9 },
            { code: 223340, name: 'Saliba', points: 6 },
        ]);
    });

    it('includes a Play-off stage tab and scores play-off matchups via ?stage=playoff once revealed', async () => {
        dataCache.clear();
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [...events(FINISHED), gameweek(11, FINISHED)]);
        await dataCache.get(CACHE_KEYS.FPL.PLAYERS, async () => [{ code: 226182, web_name: 'Bogle' }]);
        server.use(
            allTabs({
                CupBracket: [
                    ['Stage', 'Tie', 'Home', 'Away', 'HomeAggregate', 'AwayAggregate', 'Winner', 'Gameweek'],
                    ['playoff', '0', 'ann', 'bob', '', '', '', '11'],
                ],
                Cup: [
                    CUP_TAB[0],
                    ['Y', '2026-08-12T10:00:00Z', 'ann', 'premierLeague', '11', 'playoff', '1', '118748', 'FALSE', ''],
                    [
                        '',
                        '2026-08-12T10:00:00Z',
                        'bob',
                        'championship',
                        '11',
                        'playoff',
                        '1',
                        '223340,226182',
                        'TRUE',
                        'autopick',
                    ],
                ],
                'player-gw-points': [
                    ['playerCode', 'webName', 'position', 'teamName', 'gw-11'],
                    ['118748', 'Salah', 'mid', 'Liverpool', '12'],
                    ['223340', 'Saliba', 'cb', 'Arsenal', '5'],
                ],
            }),
        );

        const pageData = await load('?stage=playoff');

        expect(pageData.stageTabs.find((tab) => tab.stage === 'playoff')).toEqual({
            stage: 'playoff',
            label: 'Play-off',
            gameweeks: [11],
            hasDraw: true,
        });
        expect(pageData.activeStage).toBe('playoff');
        expect(pageData.round?.stage).toBe('playoff');
        expect(pageData.stageMatchups).toHaveLength(1);
        expect(pageData.stageMatchups[0]?.twoLegged).toBe(false);
        expect(pageData.stageMatchups[0]?.gameweeks).toEqual([11]);
        expect(pageData.stageMatchups[0]?.home.points).toBe(12);
        expect(pageData.stageMatchups[0]?.home.picks).toEqual([{ code: 118748, name: 'Salah', points: 12 }]);
        expect(pageData.stageMatchups[0]?.home.isAutopick).toBe(false);
        expect(pageData.stageMatchups[0]?.home.legs).toEqual([
            {
                gameweek: 11,
                visibility: 'revealed',
                points: 12,
                picks: [{ code: 118748, name: 'Salah', points: 12 }],
                isAutopick: false,
            },
        ]);
        expect(pageData.stageMatchups[0]?.away.points).toBe(5);
        expect(pageData.stageMatchups[0]?.away.isAutopick).toBe(true);
        expect(pageData.stageMatchups[0]?.away.picks).toEqual([
            { code: 223340, name: 'Saliba', points: 5 },
            { code: 226182, name: 'Bogle', points: 0 },
        ]);
    });

    it('builds two-legged knockout ties with independent Leg 1 / Leg 2 deadlines in the loader', async () => {
        dataCache.clear();
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
            gameweek(1, PLAYED[0]),
            gameweek(2, PLAYED[1]),
            gameweek(3, FINISHED),
            // Leg 1 (GW4) has passed; Leg 2 (GW5) is still open.
            gameweek(4, FINISHED),
            gameweek(5, FUTURE),
        ]);
        await dataCache.get(CACHE_KEYS.FPL.PLAYERS, async () => []);
        server.use(
            allTabs({
                CupBracket: [
                    ['Stage', 'Tie', 'Home', 'Away', 'HomeAggregate', 'AwayAggregate', 'Winner'],
                    ['r16', '0', 'ann', 'bob', '', '', ''],
                ],
                Cup: [
                    CUP_TAB[0],
                    [
                        'Y',
                        '2026-08-12T10:00:00Z',
                        'ann',
                        'premierLeague',
                        '4',
                        'r16',
                        '1',
                        '118748',
                        'TRUE',
                        'autopick',
                    ],
                    ['Y', '2026-08-19T10:00:00Z', 'ann', 'premierLeague', '5', 'r16', '2', '223340', 'FALSE', ''],
                    ['Y', '2026-08-12T10:00:00Z', 'bob', 'championship', '4', 'r16', '1', '223340', 'FALSE', ''],
                ],
                'player-gw-points': [
                    ['playerCode', 'webName', 'position', 'teamName', 'gw-4', 'gw-5'],
                    ['118748', 'Salah', 'mid', 'Liverpool', '14', '9'],
                    ['223340', 'Saliba', 'cb', 'Arsenal', '6', '8'],
                ],
            }),
        );

        const pageData = await load('?stage=r16');
        const [tie] = pageData.stageMatchups;

        expect(pageData.activeStage).toBe('r16');
        expect(tie?.twoLegged).toBe(true);
        expect(tie?.gameweeks).toEqual([4, 5]);
        expect(tie?.home.legs).toEqual([
            {
                gameweek: 4,
                visibility: 'revealed',
                points: 14,
                picks: [{ code: 118748, name: 'Salah', points: 14 }],
                isAutopick: true,
            },
            {
                gameweek: 5,
                visibility: 'submitted_hidden',
                points: null,
                picks: null,
                isAutopick: false,
            },
        ]);
        expect(tie?.away.legs).toEqual([
            {
                gameweek: 4,
                visibility: 'revealed',
                points: 6,
                picks: [{ code: 223340, name: 'Saliba', points: 6 }],
                isAutopick: false,
            },
            {
                gameweek: 5,
                visibility: 'not_submitted',
                points: null,
                picks: null,
                isAutopick: false,
            },
        ]);
    });

    // There is no admin approval flow: a normal submission sits at status '' and
    // still has to reveal after the deadline. Only an explicit 'N' stays hidden.
    it('reveals a pending (unconfirmed) submission once the deadline has passed', async () => {
        dataCache.clear();
        await seedFpl(FINISHED);
        server.use(
            allTabs({
                Cup: [
                    CUP_TAB[0],
                    [
                        '',
                        '2026-08-12T10:00:00Z',
                        'ann',
                        'premierLeague',
                        '3',
                        'league',
                        '1',
                        '118748,223340',
                        'FALSE',
                        '',
                    ],
                ],
            }),
        );

        const pageData = await load('?gameweek=3');
        const ann = pageData.rows.find((row) => row.manager === 'ann');

        expect(pageData.deadlinePassed).toBe(true);
        expect(ann?.players).toEqual([118748, 223340]);
        expect(ann?.points).toBe(15);
    });

    // Resubmits append a new row rather than overwriting; the latest one is
    // what counts, the earlier rows stay as history.
    it('reveals the latest submission when a manager resubmits', async () => {
        dataCache.clear();
        await seedFpl(FINISHED);
        server.use(
            allTabs({
                Cup: [
                    CUP_TAB[0],
                    [
                        'Y',
                        '2026-08-12T10:00:00Z',
                        'ann',
                        'premierLeague',
                        '3',
                        'league',
                        '1',
                        '118748,223340',
                        'FALSE',
                        '',
                    ],
                    ['Y', '2026-08-13T10:00:00Z', 'ann', 'premierLeague', '3', 'league', '1', '223340', 'FALSE', ''],
                ],
            }),
        );

        const pageData = await load('?gameweek=3');
        const ann = pageData.rows.find((row) => row.manager === 'ann');

        expect(ann?.players).toEqual([223340]);
        expect(ann?.points).toBe(6); // Saliba's gw3, not the earlier 15
    });

    it('shows a manager who never submitted with no players, even after the deadline', async () => {
        dataCache.clear();
        await seedFpl(FINISHED);

        // Same reason as above -- and without naming the round this passes vacuously on
        // GW4, where nobody has submitted anything.
        const pageData = await load('?gameweek=3');
        const bob = pageData.rows.find((row) => row.manager === 'bob');

        expect(bob?.players).toBeNull();
        expect(bob?.points).toBeNull();
    });

    // The cup is optional. With no configured round the page reports hasConfig: false
    // and no round -- but it still lists the managers, which is the intended design
    // rather than an empty screen.
    it('reports no config when the selected gameweek is not a cup gameweek', async () => {
        server.use(allTabs({ CupConfig: [['Key', 'Value']] }));

        const pageData = await load();

        expect(pageData.hasConfig).toBe(false);
        expect(pageData.round).toBeNull();
        expect(pageData.userTeams.map((team) => team.userName)).toEqual(['Ann', 'Bob']);
    });

    // Nobody knows what a manager sees when a sheet read fails. Now they do: the page
    // still renders, rather than the route throwing.
    it('still renders when the cup sheet is unavailable', async () => {
        server.use(allTabs({ Cup: [] }));

        const pageData = await load();

        expect(pageData.userTeams).toHaveLength(2);
    });
});

describe('who is in the cup', () => {
    /**
     * The cup is cross-division but not all-division. Before this filter existed the
     * loader passed every manager in the league into the standings, so a division that
     * does not play was still ranked for the 16 qualifying places -- no crash, just the
     * wrong competition. `greatScott` is that division; Cat is in it.
     */
    it('leaves out managers from a division whose cup flag is off', async () => {
        const pageData = await load();

        expect(pageData.userTeams.map((team) => team.userName)).toEqual(['Ann', 'Bob']);
    });

    it('includes a division once its cup flag is on', async () => {
        server.use(
            allTabs({
                Divisions: DIVISIONS_TAB.map((row) => (row[0] === 'greatScott' ? [...row.slice(0, 7), 'TRUE'] : row)),
            }),
        );

        const pageData = await load();

        expect(pageData.userTeams.map((team) => team.userName)).toEqual(['Ann', 'Bob', 'Cat']);
    });

    it('falls back to including everyone when no division is configured for the cup', async () => {
        // An unconfigured sheet should not silently empty the cup -- that fails worse, and
        // less visibly, than including too many.
        server.use(allTabs({ Divisions: [DIVISIONS_TAB[0]] }));

        const pageData = await load();

        expect(pageData.userTeams.map((team) => team.userName)).toEqual(['Ann', 'Bob', 'Cat']);
    });
});
