/* Location: app/cup/lib/cup-deadlines.ts */

// Aliased because both functions below take a parameter called `now`, which would shadow
// the import inside its own default expression.
import { now as clockNow } from '../../_shared/lib/clock';
import type { GameWeekData } from '../../_shared/lib/fpl/fpl-types';
import type { ManagerId } from '../../_shared/types/league-types';
import type { CupMatchup, CupRound } from '../types/cup-types';
import { isKnockoutStage } from './cup-rules';
import { hasStageDraw, isManagerInStageDraw, openPlayoffRounds } from './knockout';

export type CupSubmissionClosedReason = 'deadline_passed' | 'stage_not_open' | 'not_in_draw';

export interface CupSubmissionWindow {
    open: boolean;
    deadlinePassed: boolean;
    closedReason: CupSubmissionClosedReason | null;
}

/**
 * Deadline + visibility rules for the cup. Deadlines come from the configured
 * gameweek's FPL deadline (GameWeekData.end), matching the rest of the site —
 * no cup-specific deadline data exists.
 *
 * These already took an injected `now`; only the default changed, from the real date to
 * the clock. That is the pattern for every other date decision in the app.
 */

/** The gameweek deadline has passed; submissions are locked. */
export function isDeadlinePassed(gameweek: GameWeekData, now: Date = clockNow()): boolean {
    return now.getTime() >= new Date(gameweek.end).getTime();
}

/**
 * Evaluate whether a cup round is open for submissions, and why it is closed if not.
 *
 * - Once a gameweek's deadline has passed, that round is always closed.
 * - The league stage is open for every upcoming league gameweek at once, so managers
 *   can submit all league legs in advance.
 * - Knockout stages (R16, QF, SF, Final) stay closed until that stage's draw exists
 *   on the bracket, and are only open to managers drawn into that stage (both legs of
 *   a two-legged tie open together once drawn).
 * - Play-offs open once created as an unresolved tie on the bracket for their managers.
 */
export function evaluateSubmissionWindow(params: {
    round: CupRound | null;
    gameweek: GameWeekData;
    bracket?: CupMatchup[];
    manager?: ManagerId | null;
    now?: Date;
}): CupSubmissionWindow {
    const { round, gameweek, bracket = [], manager, now = clockNow() } = params;
    const deadlinePassed = isDeadlinePassed(gameweek, now);
    if (deadlinePassed) {
        return { open: false, deadlinePassed: true, closedReason: 'deadline_passed' };
    }
    if (!round) {
        return { open: false, deadlinePassed: false, closedReason: 'stage_not_open' };
    }
    if (round.stage === 'league') {
        return { open: true, deadlinePassed: false, closedReason: null };
    }
    if (isKnockoutStage(round.stage)) {
        if (!hasStageDraw(bracket, round.stage)) {
            return { open: false, deadlinePassed: false, closedReason: 'stage_not_open' };
        }
        if (manager && !isManagerInStageDraw(bracket, round.stage, manager)) {
            return { open: false, deadlinePassed: false, closedReason: 'not_in_draw' };
        }
        return { open: true, deadlinePassed: false, closedReason: null };
    }
    if (round.stage === 'playoff') {
        const hasOpenPlayoff = bracket.some(
            (matchup) => matchup.stage === 'playoff' && matchup.gameweek === round.gameweek && !matchup.winner,
        );
        if (!hasOpenPlayoff) {
            return { open: false, deadlinePassed: false, closedReason: 'stage_not_open' };
        }
        if (manager && !openPlayoffRounds(bracket, manager).some((r) => r.gameweek === round.gameweek)) {
            return { open: false, deadlinePassed: false, closedReason: 'not_in_draw' };
        }
        return { open: true, deadlinePassed: false, closedReason: null };
    }
    return { open: false, deadlinePassed: false, closedReason: 'stage_not_open' };
}

/**
 * A manager's team is revealed publicly only once BOTH the deadline has passed
 * AND their substitutions are confirmed. Confirmation gates reveal because a
 * pending sub could still change the team, so showing it early would be wrong.
 */
export function isTeamRevealed(params: { deadlinePassed: boolean; subsConfirmed: boolean }): boolean {
    return params.deadlinePassed && params.subsConfirmed;
}

/** The two-legged aggregate is only shown once both legs are individually revealed. */
export function isAggregateRevealed(legRevealed: boolean[]): boolean {
    return legRevealed.length > 0 && legRevealed.every(Boolean);
}
