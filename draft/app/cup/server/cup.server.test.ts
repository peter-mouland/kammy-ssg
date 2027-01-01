/* Location: app/cup/server/cup.server.test.ts */

import { afterEach, describe, expect, it } from 'vitest';
import { resetInMemoryFirestore } from '../../_shared/lib/firestore-cache/firestore-memory';
import type { GameWeekData } from '../../_shared/lib/fpl/fpl-types';
import type { UserTeamsSheetData } from '../../_shared/types/league-types';
import { createDivisionTeamsDocument } from '../../scoring/index.server';
import type { DivisionTeamsDocument, RosterByManagerId } from '../../teams';
import type { PlayerPointsRow } from '../lib/cup-scoring';
import type { CupConfig, ProcessedCupSheetData } from '../types/cup-types';
import { getCupPageData, getCupStandings, getCupSubmitData } from './cup.server';

process.env.KAMMY_FIXTURE_FIRESTORE = '1';

/**
 * Standings count each manager+gameweek once. Resubmits append rows, so the
 * latest row is the team — an earlier, superseded row must neither score nor
 * count autopicks, and the rank tiebreak must read the latest ranks.
 */

const CONFIG: CupConfig = {
    season: '2526',
    league: [21, 22],
    r16: [24, 25],
    qf: [27, 28],
    sf: [30, 32],
    final: 33,
};

const USER_TEAMS: UserTeamsSheetData[] = [
    { userId: 'ann', userName: 'Ann', teamName: 'Ann FC', divisionId: 'premierLeague', lastUpdated: new Date() },
    { userId: 'bob', userName: 'Bob', teamName: 'Bob FC', divisionId: 'premierLeague', lastUpdated: new Date() },
];

const POINTS: PlayerPointsRow[] = [
    { playerCode: 1, 'gw-21': 5 },
    { playerCode: 2, 'gw-21': 3 },
    { playerCode: 3, 'gw-21': 2 },
    { playerCode: 4, 'gw-21': 0 },
    { playerCode: 9, 'gw-21': 100 },
];

function submission(
    manager: string,
    players: number[],
    over: Partial<ProcessedCupSheetData> = {},
): ProcessedCupSheetData {
    return {
        status: 'CONFIRMED',
        timestamp: new Date('2026-08-12T10:00:00Z'),
        manager,
        division: 'premierLeague',
        gameweek: 21,
        stage: 'league',
        leg: 1,
        players,
        submittedByAdmin: false,
        adminReason: '',
        ...over,
    };
}

describe('getCupStandings', () => {
    it('scores and tiebreaks on the latest submission only', () => {
        const { standings } = getCupStandings({
            userTeams: USER_TEAMS,
            cupConfig: CONFIG,
            submissions: [
                submission('ann', [9, 9]), // superseded: 200 pts must not count
                submission('ann', [1, 4]), // latest: 5 pts, first-entered 5
                submission('bob', [2, 3]), // 5 pts, first-entered 3
            ],
            pointsRows: POINTS,
        });

        const ann = standings.find((s) => s.manager === 'ann');
        expect(ann?.points).toBe(5);
        expect(standings.map((s) => s.manager)).toEqual(['ann', 'bob']);
    });

    it('counts autopicks from the latest submissions only', () => {
        const { standings } = getCupStandings({
            userTeams: USER_TEAMS,
            cupConfig: CONFIG,
            submissions: [
                submission('ann', [9], { submittedByAdmin: true, adminReason: 'autopick' }),
                submission('ann', [1]), // corrected manually: no longer an autopick
                submission('bob', [2]),
            ],
            pointsRows: POINTS,
        });

        expect(standings.find((s) => s.manager === 'ann')?.autopickCount).toBe(0);
        expect(standings.find((s) => s.manager === 'ann')?.disqualified).toBe(false);
    });

    it('does not treat an out-of-squad audit adminReason as an autopick', () => {
        const { standings } = getCupStandings({
            userTeams: USER_TEAMS,
            cupConfig: CONFIG,
            submissions: [
                submission('ann', [1], {
                    status: 'PENDING',
                    submittedByAdmin: false,
                    adminReason: 'Out-of-squad pick: Palmer (1)',
                }),
                submission('bob', [2]),
            ],
            pointsRows: POINTS,
        });

        const ann = standings.find((s) => s.manager === 'ann');
        expect(ann).toMatchObject({ points: 5, autopickCount: 0, disqualified: false });
    });

    it('ignores a rejected row, scoring the earlier valid team instead', () => {
        const { standings } = getCupStandings({
            userTeams: USER_TEAMS,
            cupConfig: CONFIG,
            submissions: [
                submission('ann', [1, 4]), // valid: 5 pts
                submission('ann', [9, 9], { status: 'REJECTED' }), // rejected: 200 pts must not count
                submission('bob', [2, 3]), // 5 pts, first-entered 3
            ],
            pointsRows: POINTS,
        });

        const ann = standings.find((s) => s.manager === 'ann');
        expect(ann?.points).toBe(5);
        expect(standings.map((s) => s.manager)).toEqual(['ann', 'bob']);
    });

    it('excludes submissions from managers not in userTeams (e.g. non-cup divisions)', () => {
        const { standings, qualifiers } = getCupStandings({
            userTeams: USER_TEAMS,
            cupConfig: CONFIG,
            submissions: [submission('ann', [1]), submission('outsider', [9])],
            pointsRows: POINTS,
        });

        expect(standings.map((s) => s.manager)).toEqual(['ann']);
        expect(qualifiers.map((q) => q.manager)).toEqual(['ann']);
    });

    it('returns empty standings and qualifiers when userTeams is empty', () => {
        const { standings, qualifiers } = getCupStandings({
            userTeams: [],
            cupConfig: CONFIG,
            submissions: [submission('ann', [1])],
            pointsRows: POINTS,
        });

        expect(standings).toEqual([]);
        expect(qualifiers).toEqual([]);
    });
});

describe('getCupSubmitData squad picker', () => {
    afterEach(() => resetInMemoryFirestore());

    // The live GW13 state: the cup round is GW22, picked before its deadline,
    // but only GW21's division document exists. The picker must offer the GW21
    // squad rather than nobody at all.
    it('offers the most recent squad when the round gameweek has no document yet', async () => {
        await createDivisionTeamsDocument({
            divisionId: 'premierLeague',
            gameweek: 21,
            lastUpdated: '2026-01-01T00:00:00.000Z',
            teams: {
                ann: {
                    roster: {
                        gk_0: { player: { playerCode: 1, playerName: 'Keeper', playerPosition: 'gk' } },
                        cb_0: { player: { playerCode: 2, playerName: 'Back', playerPosition: 'cb' } },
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

        const gameweekData = {
            fplEvent: { id: 22, deadline_time: '2099-01-01T11:00:00Z', finished: false },
            start: new Date('2020-01-01T00:00:00Z'),
            end: new Date('2099-01-01T11:00:00Z'),
        } as unknown as GameWeekData;

        const pageData = await getCupSubmitData({
            userTeams: USER_TEAMS,
            selectedUser: USER_TEAMS[0],
            gameweekData,
            cupConfig: { ...CONFIG, league: [22] },
            submissions: [],
            now: new Date('2026-06-01T00:00:00Z'),
        });

        expect(pageData.squad.map((player) => player.code)).toEqual([1, 2]);
        expect(pageData.squadGameweek).toBe(21);
    });

    it('opens future league gameweeks ahead of time while keeping undrawn knockout stages closed', async () => {
        const futureGw = (id: number) =>
            ({
                fplEvent: { id, deadline_time: '2099-01-01T11:00:00Z', finished: false },
                start: new Date('2098-01-01T00:00:00Z'),
                end: new Date('2099-01-01T11:00:00Z'),
            }) as unknown as GameWeekData;
        const now = new Date('2026-06-01T00:00:00Z');

        // Future league GW is open even before its `start`.
        const leagueData = await getCupSubmitData({
            userTeams: USER_TEAMS,
            selectedUser: USER_TEAMS[0],
            gameweekData: futureGw(22),
            cupConfig: CONFIG,
            submissions: [],
            bracket: [],
            now,
        });
        expect(leagueData.submissionOpen).toBe(true);
        expect(leagueData.submissionClosedReason).toBeNull();

        // Undrawn R16 stays closed while League is open.
        const undrawnR16 = await getCupSubmitData({
            userTeams: USER_TEAMS,
            selectedUser: USER_TEAMS[0],
            gameweekData: futureGw(24),
            cupConfig: CONFIG,
            submissions: [],
            bracket: [],
            now,
        });
        expect(undrawnR16.submissionOpen).toBe(false);
        expect(undrawnR16.submissionClosedReason).toBe('stage_not_open');

        // Once R16 is drawn, drawn managers can submit for future Leg 2 while non-drawn managers stay closed.
        const r16Bracket = [{ stage: 'r16' as const, tie: 0, home: 'ann', away: 'cat' }];
        const drawnR16Leg2 = await getCupSubmitData({
            userTeams: USER_TEAMS,
            selectedUser: USER_TEAMS[0], // ann
            gameweekData: futureGw(25),
            cupConfig: CONFIG,
            submissions: [],
            bracket: r16Bracket,
            now,
        });
        expect(drawnR16Leg2.submissionOpen).toBe(true);

        const eliminatedR16 = await getCupSubmitData({
            userTeams: USER_TEAMS,
            selectedUser: USER_TEAMS[1], // bob
            gameweekData: futureGw(24),
            cupConfig: CONFIG,
            submissions: [],
            bracket: r16Bracket,
            now,
        });
        expect(eliminatedR16.submissionOpen).toBe(false);
        expect(eliminatedR16.submissionClosedReason).toBe('not_in_draw');
    });

    it('tracks hasExistingSubmission while ignoring trailing REJECTED rows and never exposes submitted player codes (#203)', async () => {
        const gameweekData = {
            fplEvent: { id: 21, deadline_time: '2099-01-01T11:00:00Z', finished: false },
            start: new Date('2020-01-01T00:00:00Z'),
            end: new Date('2099-01-01T11:00:00Z'),
        } as unknown as GameWeekData;

        const withValid = await getCupSubmitData({
            userTeams: USER_TEAMS,
            selectedUser: USER_TEAMS[0],
            gameweekData,
            cupConfig: { ...CONFIG, league: [21] },
            submissions: [
                submission('ann', [1, 2], { gameweek: 21, status: 'CONFIRMED' }),
                submission('ann', [3, 4], { gameweek: 21, status: 'REJECTED' }),
            ],
            now: new Date('2026-06-01T00:00:00Z'),
        });

        expect(withValid.hasExistingSubmission).toBe(true);
        expect('existingPlayers' in withValid).toBe(false);

        const rejectedOnly = await getCupSubmitData({
            userTeams: USER_TEAMS,
            selectedUser: USER_TEAMS[0],
            gameweekData,
            cupConfig: { ...CONFIG, league: [21] },
            submissions: [submission('ann', [3, 4], { gameweek: 21, status: 'REJECTED' })],
            now: new Date('2026-06-01T00:00:00Z'),
        });

        expect(rejectedOnly.hasExistingSubmission).toBe(false);
    });

    it('only exposes usedPlayersByGameweek for stage rounds whose deadline has already passed', async () => {
        const gw21Closed = {
            fplEvent: { id: 21, deadline_time: '2026-01-01T11:00:00Z', finished: true },
            start: new Date('2025-12-25T00:00:00Z'),
            end: new Date('2026-01-01T11:00:00Z'),
        } as unknown as GameWeekData;
        const gw22Open = {
            fplEvent: { id: 22, deadline_time: '2026-02-01T11:00:00Z', finished: false },
            start: new Date('2026-01-01T11:00:00Z'),
            end: new Date('2026-02-01T11:00:00Z'),
        } as unknown as GameWeekData;
        const gw23Open = {
            fplEvent: { id: 23, deadline_time: '2026-03-01T11:00:00Z', finished: false },
            start: new Date('2026-02-01T11:00:00Z'),
            end: new Date('2026-03-01T11:00:00Z'),
        } as unknown as GameWeekData;

        // Now is between GW21 deadline (passed) and GW22 deadline (still open).
        // Ann has submitted for both GW21 and GW22; viewing GW23 must reveal Used GW21
        // (public after deadline) but NEVER leak GW22's picks (still open).
        const pageData = await getCupSubmitData({
            userTeams: USER_TEAMS,
            selectedUser: USER_TEAMS[0],
            gameweekData: gw23Open,
            events: [gw21Closed, gw22Open, gw23Open],
            cupConfig: { ...CONFIG, league: [21, 22, 23] },
            submissions: [
                submission('ann', [1, 2], { gameweek: 21, status: 'CONFIRMED' }),
                submission('ann', [3, 4], { gameweek: 22, status: 'PENDING' }),
            ],
            now: new Date('2026-01-15T00:00:00Z'),
        });

        expect(pageData.usedPlayersByGameweek).toEqual({ 1: 21, 2: 21 });
    });
});

describe('getCupPageData league tables', () => {
    const gameweekData = {
        fplEvent: { id: 21, deadline_time: '2020-01-02T00:00:00Z', finished: true },
        start: new Date('2020-01-01T00:00:00Z'),
        end: new Date('2020-01-02T00:00:00Z'),
    } as unknown as GameWeekData;

    it('builds one table per generated league and an Unassigned table for managers in none', () => {
        const pageData = getCupPageData({
            userTeams: USER_TEAMS,
            gameweekData,
            cupConfig: { ...CONFIG, league: [21], leagues: [['ann']] },
            submissions: [submission('ann', [1]), submission('bob', [2])],
            pointsRows: POINTS,
            now: new Date('2020-06-01T00:00:00Z'),
        });

        expect(pageData.leagueTables.map((table) => table.name)).toEqual(['League A', 'Unassigned']);
        expect(pageData.leagueTables[0]?.entries.map((entry) => entry.manager)).toEqual(['ann']);
        expect(pageData.leagueTables[0]?.entries[0]).toMatchObject({ points: 5, rank: 1 });
        expect(pageData.leagueTables[1]?.entries.map((entry) => entry.manager)).toEqual(['bob']);
    });

    it('has no league tables until leagues are generated', () => {
        const pageData = getCupPageData({
            userTeams: USER_TEAMS,
            gameweekData,
            cupConfig: { ...CONFIG, league: [21] },
            submissions: [submission('ann', [1])],
            pointsRows: POINTS,
            now: new Date('2020-06-01T00:00:00Z'),
        });

        expect(pageData.leagueTables).toEqual([]);
    });

    it('treats REJECTED-only managers as not_submitted and falls back to earlier valid rows (#203)', () => {
        const pageData = getCupPageData({
            userTeams: USER_TEAMS,
            gameweekData,
            cupConfig: { ...CONFIG, league: [21] },
            submissions: [
                submission('ann', [1], { status: 'CONFIRMED' }),
                submission('ann', [9], { status: 'REJECTED' }),
                submission('bob', [9], { status: 'REJECTED' }),
            ],
            pointsRows: POINTS,
            now: new Date('2020-06-01T00:00:00Z'),
        });

        expect(pageData.rows.find((row) => row.manager === 'ann')).toMatchObject({
            visibility: 'revealed',
            points: 5,
        });
        expect(pageData.rows.find((row) => row.manager === 'bob')).toMatchObject({
            visibility: 'not_submitted',
            points: null,
        });
    });

    it('flags revealed autopick submissions on overview rows and league tables, but not manual or pre-deadline rows', () => {
        const revealed = getCupPageData({
            userTeams: USER_TEAMS,
            gameweekData,
            cupConfig: { ...CONFIG, league: [21], leagues: [['ann', 'bob']] },
            submissions: [
                submission('ann', [1], { submittedByAdmin: true, adminReason: 'autopick' }),
                submission('bob', [2], { adminReason: 'Out-of-squad pick: Saka (2)' }),
            ],
            pointsRows: POINTS,
            now: new Date('2020-06-01T00:00:00Z'),
        });

        expect(revealed.rows.find((row) => row.manager === 'ann')?.isAutopick).toBe(true);
        expect(revealed.rows.find((row) => row.manager === 'bob')?.isAutopick).toBe(false);
        expect(revealed.leagueTables[0]?.entries.find((e) => e.manager === 'ann')?.isAutopick).toBe(true);
        expect(revealed.leagueTables[0]?.entries.find((e) => e.manager === 'bob')?.isAutopick).toBe(false);

        const beforeDeadline = getCupPageData({
            userTeams: USER_TEAMS,
            gameweekData,
            cupConfig: { ...CONFIG, league: [21], leagues: [['ann', 'bob']] },
            submissions: [submission('ann', [1], { submittedByAdmin: true, adminReason: 'autopick' })],
            pointsRows: POINTS,
            now: new Date('2020-01-01T12:00:00Z'),
        });

        expect(beforeDeadline.rows.find((row) => row.manager === 'ann')?.isAutopick).toBe(false);
        expect(beforeDeadline.leagueTables[0]?.entries.find((e) => e.manager === 'ann')?.isAutopick).toBe(false);
    });

    it('builds per-gameweek league rounds using each gameweek deadline and forwards them to rows and league tables', () => {
        const gw21Closed = {
            fplEvent: { id: 21, deadline_time: '2020-01-02T00:00:00Z', finished: true },
            start: new Date('2020-01-01T00:00:00Z'),
            end: new Date('2020-01-02T00:00:00Z'),
        } as unknown as GameWeekData;
        const gw22Open = {
            fplEvent: { id: 22, deadline_time: '2020-08-01T00:00:00Z', finished: false },
            start: new Date('2020-01-02T00:00:00Z'),
            end: new Date('2020-08-01T00:00:00Z'),
        } as unknown as GameWeekData;

        const pageData = getCupPageData({
            userTeams: USER_TEAMS,
            gameweekData: gw22Open,
            events: [gw21Closed, gw22Open],
            cupConfig: { ...CONFIG, league: [21, 22], leagues: [['ann', 'bob']] },
            submissions: [
                submission('ann', [1], { gameweek: 21, submittedByAdmin: true, adminReason: 'autopick' }),
                submission('ann', [2], { gameweek: 22, submittedByAdmin: true, adminReason: 'autopick' }),
                submission('bob', [2], { gameweek: 21 }),
            ],
            pointsRows: [
                { playerCode: 1, webName: 'Salah', 'gw-21': 10, 'gw-22': 5 },
                { playerCode: 2, webName: 'Saka', 'gw-21': 6, 'gw-22': 8 },
            ],
            now: new Date('2020-06-01T00:00:00Z'),
        });

        expect(pageData.leagueGameweeks).toEqual([21, 22]);
        expect(pageData.activeLeagueGameweek).toBe(21);

        const annEntry = pageData.leagueTables[0]?.entries.find((entry) => entry.manager === 'ann');
        expect(annEntry?.rounds).toEqual([
            {
                gameweek: 21,
                visibility: 'revealed',
                points: 10,
                picks: [{ code: 1, name: 'Salah', points: 10 }],
                isAutopick: true,
            },
            {
                gameweek: 22,
                visibility: 'submitted_hidden',
                points: null,
                picks: null,
                isAutopick: false,
            },
        ]);

        const bobRow = pageData.rows.find((row) => row.manager === 'bob');
        expect(bobRow?.rounds).toEqual([
            {
                gameweek: 21,
                visibility: 'revealed',
                points: 6,
                picks: [{ code: 2, name: 'Saka', points: 6 }],
                isAutopick: false,
            },
            {
                gameweek: 22,
                visibility: 'not_submitted',
                points: null,
                picks: null,
                isAutopick: false,
            },
        ]);
    });

    it('prefers the latest revealed league gameweek that has picks when later deadlines have no submissions yet', () => {
        const gw21Closed = {
            fplEvent: { id: 21, deadline_time: '2020-01-02T00:00:00Z', finished: true },
            start: new Date('2020-01-01T00:00:00Z'),
            end: new Date('2020-01-02T00:00:00Z'),
        } as unknown as GameWeekData;
        const gw22Closed = {
            fplEvent: { id: 22, deadline_time: '2020-01-09T00:00:00Z', finished: true },
            start: new Date('2020-01-02T00:00:00Z'),
            end: new Date('2020-01-09T00:00:00Z'),
        } as unknown as GameWeekData;

        const pageData = getCupPageData({
            userTeams: USER_TEAMS,
            gameweekData: gw21Closed,
            events: [gw21Closed, gw22Closed],
            cupConfig: { ...CONFIG, league: [21, 22] },
            submissions: [submission('ann', [1], { gameweek: 21 })],
            pointsRows: [{ playerCode: 1, webName: 'Salah', 'gw-21': 10 }],
            now: new Date('2020-06-01T00:00:00Z'),
        });

        expect(pageData.activeLeagueGameweek).toBe(21);
    });

    it('falls back activeLeagueGameweek to the first league GW before any deadline, and null when unconfigured', () => {
        const beforeAnyDeadline = getCupPageData({
            userTeams: USER_TEAMS,
            gameweekData,
            events: [gameweekData],
            cupConfig: { ...CONFIG, league: [21, 22] },
            submissions: [],
            pointsRows: [],
            now: new Date('2020-01-01T12:00:00Z'),
        });
        expect(beforeAnyDeadline.activeLeagueGameweek).toBe(21);

        const emptyLeague = getCupPageData({
            userTeams: USER_TEAMS,
            gameweekData,
            cupConfig: { ...CONFIG, league: [] },
            submissions: [],
            pointsRows: [],
            now: new Date('2020-06-01T00:00:00Z'),
        });
        expect(emptyLeague.activeLeagueGameweek).toBeNull();
    });
});
