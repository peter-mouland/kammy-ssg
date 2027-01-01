/* Location: app/cup/server/actions/submit-cup-team.action.test.ts */

import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CACHE_KEYS } from '../../../_shared/lib/cache/cache-config';
import { dataCache } from '../../../_shared/lib/cache/data-cache.service';
import { resetInMemoryFirestore } from '../../../_shared/lib/firestore-cache/firestore-memory';
import { googleAuthHandler, sheetHandlers } from '../../../_shared/test/google-sheets-msw';
import { createDivisionTeamsDocument } from '../../../scoring/index.server';
import type { DivisionTeamsDocument, RosterByManagerId } from '../../../teams';
import * as action from './submit-cup-team.action';

process.env.KAMMY_FIXTURE_FIRESTORE = '1';

/**
 * Server-side rules for a cup submission.
 *
 * The UI disables the submit button once the window closes, but the UI is not a rule.
 * A direct POST has to be refused too, or a manager can wait for the deadline to pass,
 * look at everyone else's revealed squads, and then submit a team picked with that
 * knowledge — which defeats the entire visibility mechanic the cup is built on.
 *
 * See https://github.com/peter-mouland/kammy-ssg/issues/60.
 *
 * Note on scope: most tests cover the checks that run *before* the squad lookup
 * — the deadline check belongs before an expensive lookup for a request that is
 * already doomed. The fallback-squad test at the end runs the real lookup against
 * the in-memory Firestore, because that is the path the picker depends on.
 */

/** `start`/`end` bracket the submission window — see `cup/lib/cup-deadlines.ts`. */
const gameweek = (id: number, { start = '2020-01-01T00:00:00Z', end = '2099-01-01T00:00:00Z' } = {}) => ({
    fplEvent: { id, name: `Gameweek ${id}`, is_current: id === 3, deadline_time: end },
    gameWeekIndex: id - 1,
    start: new Date(start),
    end: new Date(end),
    isCurrent: id === 3,
    isNext: false,
    hasPassed: false,
});

const OPEN = { start: '2020-01-01T00:00:00Z', end: '2099-01-01T00:00:00Z' };
const CLOSED = { start: '2020-01-01T00:00:00Z', end: '2020-01-02T00:00:00Z' };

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
    ['bob', 'Bob', 'Bob FC', 'premierLeague', '2026-08-01'],
    ['cat', 'Cat', 'Cat FC', 'greatScott', '2026-08-01'],
];

const DIVISIONS_TAB = [
    ['id', 'spreadsheetKey', 'label', 'order', 'url', 'promotion', 'relegation', 'cup'],
    ['premierLeague', 'premierLeague', 'Premier League', 1, 'premier-league', 'FALSE', 'TRUE', 'TRUE'],
    ['greatScott', 'greatScott', 'Great Scott', 2, 'great-scott', 'FALSE', 'FALSE', 'FALSE'],
];

const CUP_BRACKET_TAB = [
    ['Stage', 'Tie', 'Home', 'Away', 'HomeAggregate', 'AwayAggregate', 'Winner', 'Gameweek'],
    ['r16', '0', 'ann', 'dee', '', '', '', ''],
];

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

const SQUAD = [101, 102, 103, 104];

/** Seed the gameweek calendar, with gameweek 3's window set open or closed. */
const FUTURE_START = { start: '2098-01-01T00:00:00Z', end: '2099-01-01T00:00:00Z' };

const seed = (window: { start: string; end: string }) =>
    dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
        gameweek(1),
        gameweek(2),
        gameweek(3, window),
        gameweek(4, OPEN),
        gameweek(5, FUTURE_START),
        gameweek(6, OPEN),
    ]);

/** Submitting reaches Firestore if it gets far enough; surface that as an error string. */
const submit = (
    over: Partial<Parameters<typeof action.handleCupSubmission>[0]> = {},
): Promise<action.CupSubmissionResult> =>
    action
        .handleCupSubmission({ manager: 'ann', division: 'premierLeague', gameweek: 3, players: SQUAD, ...over })
        .catch((error: Error) => ({ success: false, error: error.message, message: undefined }));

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

describe('handleCupSubmission — the submission window', () => {
    // THE BUG (#60). The UI hid the button; a direct POST ignored that entirely, so a
    // manager could submit after seeing everyone else's revealed teams.
    it('refuses a submission once the window has closed', async () => {
        await seed(CLOSED);

        const result = await submit();

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/closed/i);
    });

    // The counterpart, and the reason this is not just `return false`: a legitimate
    // submission must still get through. It goes on to the squad lookup (which needs
    // Firestore, so it fails there) -- the point is that it is NOT refused for timing.
    it('lets a submission through the window check while it is open', async () => {
        await seed(OPEN);

        const result = await submit();

        expect(result.error).not.toMatch(/closed/i);
    });

    it('lets a manager submit for a future league gameweek before its previous deadline passes', async () => {
        await seed(FUTURE_START);

        const result = await submit({ gameweek: 3 });

        expect(result.error).not.toMatch(/closed|not open/i);
    });

    it('lets a drawn manager submit for a future second leg once the knockout stage draw exists', async () => {
        await seed(OPEN);

        const result = await submit({ manager: 'ann', gameweek: 5 }); // R16 Leg 2 has FUTURE_START

        expect(result.error).not.toMatch(/closed|not open|not in the/i);
    });

    // A gameweek with no calendar entry must not be treated as open by default.
    it('refuses when the gameweek is not in the calendar at all', async () => {
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => []);

        const result = await submit();

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/closed|not part of the cup|could not/i);
    });
});

describe('handleCupSubmission — eligibility and knockout guards', () => {
    it('rejects a gameweek that is not part of the cup', async () => {
        await seed(OPEN);

        const result = await submit({ gameweek: 11 });

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/not part of the cup/i);
    });

    it('rejects a submission missing its manager', async () => {
        await seed(OPEN);

        const result = await submit({ manager: '' });

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/missing/i);
    });

    it('refuses a manager from a division excluded from the cup', async () => {
        await seed(OPEN);

        const result = await submit({ manager: 'cat', division: 'greatScott' });

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/not entered in the cup/i);
    });

    it('refuses an undrawn knockout stage (e.g. QF while only R16 is drawn)', async () => {
        await seed(OPEN);

        const result = await submit({ manager: 'ann', gameweek: 6 }); // QF has no ties on CupBracket

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/quarter final.*not open yet/i);
    });

    it('refuses an eliminated manager submitting for a knockout round', async () => {
        await seed(OPEN);

        const result = await submit({ manager: 'bob', gameweek: 4 }); // R16: only ann vs dee

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/not in the round of 16 draw/i);
    });
});

describe('handleCupSubmission — the fallback squad', () => {
    // The live picker state: GW3 is the cup round, picked before its deadline,
    // and only GW2's division document exists. A pick from the GW2 squad must
    // be accepted, because that is the squad the picker offered.
    it('accepts a pick from the most recent earlier squad when the round has no document yet', async () => {
        await seed(OPEN);
        const slot = (playerCode: number, playerPosition: string) => ({
            player: { playerCode, playerName: `Player ${playerCode}`, playerPosition },
        });
        await createDivisionTeamsDocument({
            divisionId: 'premierLeague',
            gameweek: 2,
            lastUpdated: '2026-01-01T00:00:00.000Z',
            teams: {
                ann: {
                    roster: {
                        gk_0: slot(101, 'gk'),
                        cb_0: slot(102, 'cb'),
                        fb_0: slot(103, 'fb'),
                        mid_0: slot(104, 'mid'),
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

        const result = await submit();

        expect(result.success).toBe(true);
        expect(store.values('Cup').some((row) => row.includes('101,102,103,104'))).toBe(true);
    });

    it('accepts a legitimate R16 participant and overrides a spoofed client division with the manager’s real division', async () => {
        await seed(OPEN);
        const slot = (playerCode: number, playerPosition: string) => ({
            player: { playerCode, playerName: `Player ${playerCode}`, playerPosition },
        });
        await createDivisionTeamsDocument({
            divisionId: 'premierLeague',
            gameweek: 4,
            lastUpdated: '2026-01-01T00:00:00.000Z',
            teams: {
                ann: {
                    roster: {
                        gk_0: slot(101, 'gk'),
                        cb_0: slot(102, 'cb'),
                        fb_0: slot(103, 'fb'),
                        mid_0: slot(104, 'mid'),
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

        const result = await submit({ manager: 'ann', division: 'championship', gameweek: 4 });

        expect(result.success).toBe(true);
        const rows = store.values('Cup');
        expect(rows).toHaveLength(2);
        expect(rows[1]?.[2]).toBe('ann');
        expect(rows[1]?.[3]).toBe('premierLeague');
        expect(rows[1]?.[5]).toBe('r16');
    });

    it('surfaces CupBracket read failures on knockout rounds instead of silently treating the bracket as empty', async () => {
        await seed(OPEN);
        server.use(
            http.get('https://sheets.googleapis.com/v4/spreadsheets/:id/values/:range', ({ params }) => {
                if (!String(params.range).includes('CupBracket')) return;
                return HttpResponse.json({ error: { code: 403, message: 'denied' } }, { status: 403 });
            }),
        );

        const result = await submit({ manager: 'ann', gameweek: 4 });
        expect(result.success).toBe(false);
        expect(result.error).toMatch(/failed to read cup bracket/i);
        expect(store.values('Cup')).toHaveLength(1);
    });
});

describe('handleCupSubmission — projected transfers', () => {
    const seedEventsAndPlayers = async () => {
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
            gameweek(1, { start: '2020-01-01T00:00:00Z', end: '2020-01-02T00:00:00Z' }),
            gameweek(2, { start: '2020-01-02T00:00:00Z', end: '2020-01-03T00:00:00Z' }),
            gameweek(3, { start: '2020-01-03T00:00:00Z', end: '2099-01-01T00:00:00Z' }),
            gameweek(4, { start: '2099-01-01T00:00:00Z', end: '2099-02-01T00:00:00Z' }),
        ]);
        const makePlayer = (code: number, webName: string, position: string) => ({
            id: code,
            code,
            web_name: webName,
            first_name: webName,
            second_name: webName,
            team_code: code,
            draft: { position, isHidden: false, isNew: false, pointsTotal: 0 },
        });
        await dataCache.get(CACHE_KEYS.FPL.PLAYERS, async () => [
            makePlayer(101, 'Keeper', 'gk'),
            makePlayer(102, 'Back', 'cb'),
            makePlayer(103, 'Fullback', 'fb'),
            makePlayer(104, 'MidOut', 'mid'),
            makePlayer(205, 'MidIn', 'mid'),
        ]);
    };

    const seedGw2Squad = async () => {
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
    };

    it('accepts an incoming pending transfer cleanly and flags the transferred-out player as out-of-squad', async () => {
        await seedEventsAndPlayers();
        await seedGw2Squad();
        store.append('premierLeague-transfers', [
            ['', '2026-01-05T12:00:00Z', 'ann', 'MidOut', '104', 'MidIn', '205', 'Transfer', '', '', ''],
        ]);

        const withIncoming = await submit({ players: [101, 102, 103, 205] });
        expect(withIncoming.success).toBe(true);
        const cupRowsAfterIncoming = store.values('Cup');
        expect(cupRowsAfterIncoming[cupRowsAfterIncoming.length - 1]?.[9]).toBe('');

        // Picking 104 via All Players fallback is permitted but flagged in AdminReason for review.
        const withOutgoing = await submit({ players: [101, 102, 103, 104] });
        expect(withOutgoing.success).toBe(true);
        expect(withOutgoing.message).toMatch(/flagged for admin review/i);
        const cupRowsAfterOutgoing = store.values('Cup');
        expect(cupRowsAfterOutgoing[cupRowsAfterOutgoing.length - 1]?.[9]).toBe('Out-of-squad pick: MidOut (104)');
    });

    it('does not apply a REJECTED transfer (original squad stays clean, rejected incoming is flagged out-of-squad)', async () => {
        await seedEventsAndPlayers();
        await seedGw2Squad();
        store.append('premierLeague-transfers', [
            ['N', '2026-01-05T12:00:00Z', 'ann', 'MidOut', '104', 'MidIn', '205', 'Transfer', '', '', ''],
        ]);

        const withIncoming = await submit({ players: [101, 102, 103, 205] });
        expect(withIncoming.success).toBe(true);
        const rowsAfterIncoming = store.values('Cup');
        expect(rowsAfterIncoming[rowsAfterIncoming.length - 1]?.[9]).toBe('Out-of-squad pick: MidIn (205)');

        const withOriginal = await submit({ players: [101, 102, 103, 104] });
        expect(withOriginal.success).toBe(true);
        const rowsAfterOriginal = store.values('Cup');
        expect(rowsAfterOriginal[rowsAfterOriginal.length - 1]?.[9]).toBe('');
    });

    it('rejects unknown player codes and stage-reused catalog picks, and allows catalog fallback when no squad doc exists', async () => {
        await seedEventsAndPlayers();
        store.append('Cup', [
            ['CONFIRMED', '2020-01-01T10:00:00Z', 'ann', 'premierLeague', '1', 'league', '1', '205', 'FALSE', ''],
        ]);
        // No division-teams document seeded at all — manager picks from All Players fallback.
        const unknown = await submit({ players: [101, 102, 103, 999999] });
        expect(unknown.success).toBe(false);
        expect(unknown.error).toMatch(/not found in the player list: 999999/i);

        const reused = await submit({ players: [101, 102, 103, 205] });
        expect(reused.success).toBe(false);
        expect(reused.error).toMatch(/already used in this stage: 205/i);

        const fallback = await submit({ players: [101, 102, 103, 104] });
        expect(fallback.success).toBe(true);
        const rows = store.values('Cup');
        expect(rows[rows.length - 1]?.[9]).toBe(
            'Out-of-squad pick: Keeper (101), Back (102), Fullback (103), MidOut (104)',
        );
    });

    it('falls back to strict squad-only validation when the FPL player catalog is unavailable', async () => {
        await seed(OPEN);
        await seedGw2Squad();
        // CACHE_KEYS.FPL.PLAYERS is empty -> catalogCodes is undefined -> non-squad picks are rejected.
        const rejected = await submit({ players: [101, 102, 103, 999] });
        expect(rejected.success).toBe(false);
        expect(rejected.error).toMatch(/not in your squad: 999/i);
    });

    it('appends every resubmission as a logged row with a distinct submissionId so the latest submission counts', async () => {
        await seedEventsAndPlayers();
        await seedGw2Squad();

        const first = await submit({ players: [101, 102, 103, 104] });
        const second = await submit({ players: [104, 103, 102, 101] });

        expect(first.success).toBe(true);
        expect(second.success).toBe(true);
        expect(first.submissionId).toBeTruthy();
        expect(second.submissionId).toBeTruthy();
        expect(second.submissionId).not.toBe(first.submissionId);

        const cupRows = store.values('Cup');
        expect(cupRows).toHaveLength(3); // header + 2 logged submissions
        expect(cupRows[1]?.[7]).toBe('101,102,103,104');
        expect(cupRows[2]?.[7]).toBe('104,103,102,101');
    });

    it('does not echo player codes from an unrevealed round in reuse validation errors or on wrong-count probes', async () => {
        await seedEventsAndPlayers();
        await seedGw2Squad();
        // Admin pre-entered a submission for unrevealed open GW2 (deadline 2099 -> not yet passed),
        // while GW3 is also open. Reusing those codes in GW3 must still be blocked without echoing codes.
        store.append('Cup', [
            ['PENDING', '2026-01-05T10:00:00Z', 'ann', 'premierLeague', '2', 'league', '1', '104', 'FALSE', ''],
        ]);
        // Override GW2 to still be unrevealed (future deadline) alongside open GW3.
        dataCache.clear();
        await dataCache.get(CACHE_KEYS.FPL.EVENTS, async () => [
            gameweek(1, CLOSED),
            gameweek(2, OPEN),
            gameweek(3, OPEN),
            gameweek(4, OPEN),
        ]);
        await dataCache.get(CACHE_KEYS.FPL.PLAYERS, async () => [
            { id: 101, code: 101, web_name: 'Keeper', team_code: 101, draft: { position: 'gk', isHidden: false } },
            { id: 102, code: 102, web_name: 'Back', team_code: 102, draft: { position: 'cb', isHidden: false } },
            { id: 103, code: 103, web_name: 'Fullback', team_code: 103, draft: { position: 'fb', isHidden: false } },
            { id: 104, code: 104, web_name: 'MidOut', team_code: 104, draft: { position: 'mid', isHidden: false } },
            { id: 205, code: 205, web_name: 'MidIn', team_code: 205, draft: { position: 'mid', isHidden: false } },
        ]);

        // Wrong-count probe (5 players) must not even mention unrevealed stage reuse.
        const probe = await submit({ players: [101, 102, 103, 104, 205] });
        expect(probe.success).toBe(false);
        expect(probe.error).toMatch(/select exactly 4/i);
        expect(probe.error).not.toMatch(/already used/i);
        expect(probe.error).not.toContain('104');

        // Exact-count submit reusing unrevealed GW2 player is blocked with a generic message (no code echoed).
        const reusedUnrevealed = await submit({ players: [101, 102, 103, 104] });
        expect(reusedUnrevealed.success).toBe(false);
        expect(reusedUnrevealed.error).toMatch(/already used in another round of this stage/i);
        expect(reusedUnrevealed.error).not.toContain('104');
    });
});
