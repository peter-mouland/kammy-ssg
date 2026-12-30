/* Location: app/cup/lib/cup-matchups.test.ts */

import { describe, expect, it } from 'vitest';
import type { CupConfig, CupMatchup, CupRound, CupSubmissionStatus, ProcessedCupSheetData } from '../types/cup-types';
import { buildStageMatchups, tieAggregateScore } from './cup-matchups';
import type { PlayerPointsRow } from './cup-scoring';

const CONFIG: CupConfig = {
    season: '2526',
    league: [21, 22, 23],
    r16: [24, 25],
    qf: [27, 28],
    sf: [30, 32],
    final: 33,
};

const POINTS: PlayerPointsRow[] = [
    { playerCode: 1, 'gw-24': 5, 'gw-25': 4, 'gw-26': 7 },
    { playerCode: 2, 'gw-24': 3, 'gw-25': 6, 'gw-26': 2 },
];

function sub(
    manager: string,
    gameweek: number,
    players: number[],
    status: CupSubmissionStatus = 'CONFIRMED',
): ProcessedCupSheetData {
    return {
        status,
        timestamp: new Date('2026-01-01'),
        manager,
        division: 'championship',
        gameweek,
        stage: gameweek === 26 ? 'playoff' : 'r16',
        leg: gameweek === 25 ? 2 : 1,
        players,
        submittedByAdmin: false,
        adminReason: '',
    };
}

const BRACKET: CupMatchup[] = [{ stage: 'r16', tie: 0, home: 'a', away: 'b' }];
const R16_LEG2: CupRound = { stage: 'r16', leg: 2, gameweek: 25, playersRequired: 4, twoLegged: true };

describe('buildStageMatchups', () => {
    const base = {
        bracket: BRACKET,
        round: R16_LEG2,
        cupConfig: CONFIG,
        pointsRows: POINTS,
        userNameById: new Map([
            ['a', 'Alice'],
            ['b', 'Bob'],
        ]),
        playerNameByCode: new Map([
            [1, 'Salah'],
            [2, 'Saka'],
        ]),
    };

    it('pairs the two managers and names them', () => {
        const [tie] = buildStageMatchups({
            ...base,
            submissions: [],
            deadlinePassedFor: () => false,
        });
        expect(tie?.home.name).toBe('Alice');
        expect(tie?.away.name).toBe('Bob');
    });

    it('shows leg points, revealed picks, and aggregate only when both legs are revealed', () => {
        const submissions = [sub('a', 24, [1]), sub('a', 25, [1, 2])];
        const [tie] = buildStageMatchups({
            ...base,
            submissions,
            deadlinePassedFor: () => true, // both legs past deadline + confirmed
        });
        expect(tie?.home.points).toBe(10); // gw25 (viewed leg): player1(4) + player2(6)
        expect(tie?.home.aggregate).toBe(15); // gw24 (5) + gw25 (10)
        expect(tie?.home.picks).toEqual([
            { code: 1, name: 'Salah', points: 4 },
            { code: 2, name: 'Saka', points: 6 },
        ]);
    });

    it('reveals a pending (unconfirmed) submission once the deadline has passed', () => {
        const submissions = [sub('a', 24, [1], 'PENDING'), sub('a', 25, [1, 2], 'PENDING')];
        const [pending] = buildStageMatchups({
            ...base,
            submissions,
            deadlinePassedFor: () => true,
        });
        expect(pending?.home.points).toBe(10);
        expect(pending?.home.aggregate).toBe(15);
    });

    it('scores the latest counting submission, falling back past a REJECTED row (#203)', () => {
        const submissions = [sub('a', 25, [1]), sub('a', 25, [2]), sub('a', 25, [1, 2], 'REJECTED')];
        const [tie] = buildStageMatchups({
            ...base,
            submissions,
            deadlinePassedFor: () => true,
        });
        expect(tie?.home.points).toBe(6); // player 2's gw25 stands; rejected [1, 2] ignored
        expect(tie?.home.picks).toEqual([{ code: 2, name: 'Saka', points: 6 }]);
    });

    it('hides points and picks when only a REJECTED row exists (#203)', () => {
        const [tie] = buildStageMatchups({
            ...base,
            submissions: [sub('a', 25, [1, 2], 'REJECTED')],
            deadlinePassedFor: () => true,
        });
        expect(tie?.home.points).toBeNull();
        expect(tie?.home.picks).toBeNull();
    });

    it('scores play-off ties using the play-off round gameweek and filters by gameweek', () => {
        const playoffRound: CupRound = { stage: 'playoff', leg: 1, gameweek: 26, playersRequired: 4, twoLegged: false };
        const matchups = buildStageMatchups({
            ...base,
            bracket: [
                { stage: 'playoff', tie: 0, home: 'a', away: 'b', gameweek: 26 },
                { stage: 'playoff', tie: 1, home: 'a', away: 'b', gameweek: 29 },
            ],
            round: playoffRound,
            submissions: [sub('a', 26, [1]), sub('b', 26, [2])],
            deadlinePassedFor: () => true,
        });
        expect(matchups).toHaveLength(1);
        expect(matchups[0]?.home.points).toBe(7);
        expect(matchups[0]?.away.points).toBe(2);
        expect(matchups[0]?.home.picks).toEqual([{ code: 1, name: 'Salah', points: 7 }]);
    });

    it('hides points until the leg is revealed', () => {
        const submissions = [sub('a', 25, [1, 2])];
        const [tie] = buildStageMatchups({
            ...base,
            submissions,
            deadlinePassedFor: () => false, // deadline not passed
        });
        expect(tie?.home.points).toBeNull();
        expect(tie?.home.aggregate).toBeNull();
        expect(tie?.home.picks).toBeNull();
    });

    it('labels a missing opponent as a BYE', () => {
        const [tie] = buildStageMatchups({
            ...base,
            bracket: [{ stage: 'r16', tie: 0, home: 'a', away: null }],
            submissions: [],
            deadlinePassedFor: () => false,
        });
        expect(tie?.away.name).toBe('BYE');
    });

    it('flags a revealed autopick side on a knockout matchup and keeps it false before deadline', () => {
        const submissions = [
            { ...sub('a', 25, [1]), submittedByAdmin: true, adminReason: 'autopick' },
            sub('b', 25, [2]),
        ];

        const [revealed] = buildStageMatchups({
            ...base,
            submissions,
            deadlinePassedFor: () => true,
        });
        expect(revealed?.home.isAutopick).toBe(true);
        expect(revealed?.away.isAutopick).toBe(false);

        const [hidden] = buildStageMatchups({
            ...base,
            submissions,
            deadlinePassedFor: () => false,
        });
        expect(hidden?.home.isAutopick).toBe(false);
        expect(hidden?.away.isAutopick).toBe(false);
    });

    it('builds per-leg summaries with independent deadlines for two-legged ties and single-leg ties', () => {
        const submissions = [
            { ...sub('a', 24, [1]), submittedByAdmin: true, adminReason: 'autopick' },
            sub('a', 25, [2]),
            sub('b', 24, [2]),
        ];

        const [twoLegged] = buildStageMatchups({
            ...base,
            submissions,
            // Leg 1 (GW24) deadline passed; Leg 2 (GW25) still open.
            deadlinePassedFor: (gw) => gw === 24,
        });

        expect(twoLegged?.twoLegged).toBe(true);
        expect(twoLegged?.gameweeks).toEqual([24, 25]);
        expect(twoLegged?.home.legs).toEqual([
            {
                gameweek: 24,
                visibility: 'revealed',
                points: 5,
                picks: [{ code: 1, name: 'Salah', points: 5 }],
                isAutopick: true,
            },
            {
                gameweek: 25,
                visibility: 'submitted_hidden',
                points: null,
                picks: null,
                isAutopick: false,
            },
        ]);
        expect(twoLegged?.away.legs).toEqual([
            {
                gameweek: 24,
                visibility: 'revealed',
                points: 3,
                picks: [{ code: 2, name: 'Saka', points: 3 }],
                isAutopick: false,
            },
            {
                gameweek: 25,
                visibility: 'not_submitted',
                points: null,
                picks: null,
                isAutopick: false,
            },
        ]);

        const playoffRound: CupRound = { stage: 'playoff', leg: 1, gameweek: 26, playersRequired: 4, twoLegged: false };
        const [singleLeg] = buildStageMatchups({
            ...base,
            bracket: [{ stage: 'playoff', tie: 0, home: 'a', away: null, gameweek: 26 }],
            round: playoffRound,
            submissions: [sub('a', 26, [1])],
            deadlinePassedFor: () => true,
        });

        expect(singleLeg?.twoLegged).toBe(false);
        expect(singleLeg?.gameweeks).toEqual([26]);
        expect(singleLeg?.home.legs).toEqual([
            {
                gameweek: 26,
                visibility: 'revealed',
                points: 7,
                picks: [{ code: 1, name: 'Salah', points: 7 }],
                isAutopick: false,
            },
        ]);
        expect(singleLeg?.away.legs).toEqual([
            {
                gameweek: 26,
                visibility: 'not_submitted',
                points: null,
                picks: null,
                isAutopick: false,
            },
        ]);
    });

    it('builds single-leg Grand Final ties and deduplicates misconfigured duplicate knockout gameweeks', () => {
        const finalRound: CupRound = { stage: 'final', leg: 1, gameweek: 33, playersRequired: 6, twoLegged: false };
        const [finalTie] = buildStageMatchups({
            ...base,
            bracket: [{ stage: 'final', tie: 0, home: 'a', away: 'b' }],
            round: finalRound,
            submissions: [sub('a', 33, [1])],
            pointsRows: [{ playerCode: 1, 'gw-33': 11 }],
            deadlinePassedFor: () => true,
        });

        expect(finalTie?.twoLegged).toBe(false);
        expect(finalTie?.gameweeks).toEqual([33]);
        expect(finalTie?.home.legs).toEqual([
            {
                gameweek: 33,
                visibility: 'revealed',
                points: 11,
                picks: [{ code: 1, name: 'Salah', points: 11 }],
                isAutopick: false,
            },
        ]);

        const [deduped] = buildStageMatchups({
            ...base,
            cupConfig: { ...CONFIG, r16: [24, 24] },
            round: { stage: 'r16', leg: 1, gameweek: 24, playersRequired: 4, twoLegged: true },
            submissions: [sub('a', 24, [1])],
            deadlinePassedFor: () => true,
        });
        expect(deduped?.gameweeks).toEqual([24]);
        expect(deduped?.home.legs).toHaveLength(1);
    });
});

describe('tieAggregateScore', () => {
    it('returns full aggregate, running revealed sum including 0 pts, or null when unrevealed/BYE', () => {
        expect(
            tieAggregateScore({
                manager: 'a',
                name: 'Alice',
                points: 10,
                aggregate: 15,
                picks: null,
                isAutopick: false,
                legs: [],
            }),
        ).toBe(15);

        expect(
            tieAggregateScore({
                manager: 'a',
                name: 'Alice',
                points: 0,
                aggregate: null,
                picks: [],
                isAutopick: false,
                legs: [
                    { gameweek: 24, visibility: 'revealed', points: 0, picks: [], isAutopick: false },
                    { gameweek: 25, visibility: 'submitted_hidden', points: null, picks: null, isAutopick: false },
                ],
            }),
        ).toBe(0);

        expect(
            tieAggregateScore({
                manager: 'a',
                name: 'Alice',
                points: null,
                aggregate: null,
                picks: null,
                isAutopick: false,
                legs: [
                    { gameweek: 24, visibility: 'submitted_hidden', points: null, picks: null, isAutopick: false },
                    { gameweek: 25, visibility: 'not_submitted', points: null, picks: null, isAutopick: false },
                ],
            }),
        ).toBeNull();

        expect(
            tieAggregateScore({
                manager: null,
                name: 'BYE',
                points: null,
                aggregate: null,
                picks: null,
                isAutopick: false,
                legs: [{ gameweek: 24, visibility: 'not_submitted', points: null, picks: null, isAutopick: false }],
            }),
        ).toBeNull();
    });
});
