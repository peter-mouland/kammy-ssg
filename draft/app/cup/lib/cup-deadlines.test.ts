/* Location: app/cup/lib/cup-deadlines.test.ts */

import { describe, expect, it } from 'vitest';
import type { GameWeekData } from '../../_shared/lib/fpl/fpl-types';
import type { CupMatchup, CupRound } from '../types/cup-types';
import { evaluateSubmissionWindow, isAggregateRevealed, isDeadlinePassed, isTeamRevealed } from './cup-deadlines';

function makeGameweek(startIso: string, endIso: string, id = 24): GameWeekData {
    return {
        fplEvent: { deadline_time: endIso, finished: false, id, is_current: true, is_next: false, name: `GW${id}` },
        gameWeekIndex: id - 1,
        start: new Date(startIso),
        end: new Date(endIso),
        isCurrent: true,
        isNext: false,
        hasPassed: false,
    };
}

const GW = makeGameweek('2026-01-24T11:00:00Z', '2026-01-31T13:30:00Z');
const LEAGUE_ROUND: CupRound = { stage: 'league', leg: 1, gameweek: 23, playersRequired: 4, twoLegged: false };
const R16_LEG1: CupRound = { stage: 'r16', leg: 1, gameweek: 24, playersRequired: 4, twoLegged: true };
const R16_LEG2: CupRound = { stage: 'r16', leg: 2, gameweek: 27, playersRequired: 4, twoLegged: true };
const PLAYOFF_ROUND: CupRound = { stage: 'playoff', leg: 1, gameweek: 26, playersRequired: 4, twoLegged: false };
const R16_BRACKET: CupMatchup[] = [{ stage: 'r16', tie: 0, home: 'ann', away: 'dee' }];

describe('deadline + submission window', () => {
    it('locks once the deadline has passed', () => {
        expect(isDeadlinePassed(GW, new Date('2026-01-31T13:29:00Z'))).toBe(false);
        expect(isDeadlinePassed(GW, new Date('2026-01-31T13:30:00Z'))).toBe(true);
        expect(isDeadlinePassed(GW, new Date('2026-02-01T00:00:00Z'))).toBe(true);
    });

    it('opens all upcoming league gameweeks immediately, even before the previous deadline, and closes at their own deadline', () => {
        expect(
            evaluateSubmissionWindow({
                round: LEAGUE_ROUND,
                gameweek: GW,
                manager: 'ann',
                now: new Date('2026-01-01T10:00:00Z'), // weeks before GW.start
            }),
        ).toEqual({ open: true, deadlinePassed: false, closedReason: null });

        expect(
            evaluateSubmissionWindow({
                round: LEAGUE_ROUND,
                gameweek: GW,
                manager: 'ann',
                now: new Date('2026-01-31T13:30:00Z'), // at deadline
            }),
        ).toEqual({ open: false, deadlinePassed: true, closedReason: 'deadline_passed' });
    });

    it('keeps knockout rounds closed until their draw exists, then opens all upcoming legs for drawn managers only', () => {
        const beforeStart = new Date('2026-01-01T10:00:00Z');

        // Undrawn R16 stays closed while League is open.
        expect(
            evaluateSubmissionWindow({ round: R16_LEG1, gameweek: GW, bracket: [], manager: 'ann', now: beforeStart }),
        ).toEqual({ open: false, deadlinePassed: false, closedReason: 'stage_not_open' });

        // Once R16 is drawn, both Leg 1 and future Leg 2 open for drawn managers.
        expect(
            evaluateSubmissionWindow({
                round: R16_LEG1,
                gameweek: GW,
                bracket: R16_BRACKET,
                manager: 'ann',
                now: beforeStart,
            }),
        ).toEqual({ open: true, deadlinePassed: false, closedReason: null });
        expect(
            evaluateSubmissionWindow({
                round: R16_LEG2,
                gameweek: GW,
                bracket: R16_BRACKET,
                manager: 'ann',
                now: beforeStart,
            }),
        ).toEqual({ open: true, deadlinePassed: false, closedReason: null });

        // Managers not in the R16 draw stay closed.
        expect(
            evaluateSubmissionWindow({
                round: R16_LEG1,
                gameweek: GW,
                bracket: R16_BRACKET,
                manager: 'bob',
                now: beforeStart,
            }),
        ).toEqual({ open: false, deadlinePassed: false, closedReason: 'not_in_draw' });
    });

    it('opens play-off rounds only for managers in an unresolved play-off tie on that gameweek', () => {
        const beforeStart = new Date('2026-01-01T10:00:00Z');
        const openBracket: CupMatchup[] = [{ stage: 'playoff', tie: 0, home: 'ann', away: 'bob', gameweek: 26 }];
        const resolvedBracket: CupMatchup[] = [
            { stage: 'playoff', tie: 0, home: 'ann', away: 'bob', gameweek: 26, winner: 'ann' },
        ];

        expect(
            evaluateSubmissionWindow({
                round: PLAYOFF_ROUND,
                gameweek: GW,
                bracket: openBracket,
                manager: 'ann',
                now: beforeStart,
            }),
        ).toEqual({ open: true, deadlinePassed: false, closedReason: null });
        expect(
            evaluateSubmissionWindow({
                round: PLAYOFF_ROUND,
                gameweek: GW,
                bracket: openBracket,
                manager: 'cat',
                now: beforeStart,
            }),
        ).toEqual({ open: false, deadlinePassed: false, closedReason: 'not_in_draw' });
        expect(
            evaluateSubmissionWindow({
                round: PLAYOFF_ROUND,
                gameweek: GW,
                bracket: resolvedBracket,
                manager: 'ann',
                now: beforeStart,
            }),
        ).toEqual({ open: false, deadlinePassed: false, closedReason: 'stage_not_open' });
    });
});

describe('reveal gating', () => {
    it('reveals a team only when the deadline has passed AND subs are confirmed', () => {
        expect(isTeamRevealed({ deadlinePassed: false, subsConfirmed: false })).toBe(false);
        expect(isTeamRevealed({ deadlinePassed: true, subsConfirmed: false })).toBe(false); // past deadline, unconfirmed
        expect(isTeamRevealed({ deadlinePassed: false, subsConfirmed: true })).toBe(false);
        expect(isTeamRevealed({ deadlinePassed: true, subsConfirmed: true })).toBe(true);
    });

    it('reveals the aggregate only when every leg is revealed', () => {
        expect(isAggregateRevealed([true, false])).toBe(false);
        expect(isAggregateRevealed([true, true])).toBe(true);
        expect(isAggregateRevealed([])).toBe(false);
    });
});
