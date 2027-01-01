/* Location: app/cup/lib/knockout.ts */

import type { ManagerId } from '../../_shared/types/league-types';
import type { CupMatchup, CupRound, CupStageId } from '../types/cup-types';
import { CUP_STAGES } from './cup-rules';

/**
 * Fisher–Yates shuffle with an injectable random source, so the R16 draw is
 * random in production but deterministic (and testable) when given a seeded PRNG.
 */
export function fisherYatesShuffle<T>(items: T[], random: () => number): T[] {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        const a = result[i];
        const b = result[j];
        if (a !== undefined && b !== undefined) {
            result[i] = b;
            result[j] = a;
        }
    }
    return result;
}

/**
 * Pair a drawn/ordered list of managers into ties: (0 vs 1), (2 vs 3), … A null
 * entry (odd count or unfilled slot) yields a bye — home set, away null.
 */
export function pairIntoMatchups(order: (ManagerId | null)[], stage: CupStageId): CupMatchup[] {
    const matchups: CupMatchup[] = [];
    for (let i = 0; i < order.length; i += 2) {
        matchups.push({
            stage,
            tie: i / 2,
            home: order[i] ?? null,
            away: order[i + 1] ?? null,
            winner: undefined,
        });
    }
    return matchups;
}

/**
 * Resolve a two-legged tie from its four leg scores, setting aggregates and the
 * winner. Aggregate = home(leg1)+home(leg2) vs away(leg1)+away(leg2). A bye
 * (missing opponent) advances the present manager. Returns undefined winner on
 * a draw (caller decides the tiebreak).
 */
export function resolveTie(
    matchup: CupMatchup,
    legScores: { homeLeg1: number; awayLeg1: number; homeLeg2: number; awayLeg2: number },
): CupMatchup {
    if (matchup.home && !matchup.away) return { ...matchup, winner: matchup.home };
    if (matchup.away && !matchup.home) return { ...matchup, winner: matchup.away };

    const homeAggregate = legScores.homeLeg1 + legScores.homeLeg2;
    const awayAggregate = legScores.awayLeg1 + legScores.awayLeg2;
    let winner: ManagerId | null | undefined;
    if (homeAggregate > awayAggregate) winner = matchup.home;
    else if (awayAggregate > homeAggregate) winner = matchup.away;
    else winner = undefined; // draw — needs a tiebreak

    return { ...matchup, homeAggregate, awayAggregate, winner };
}

/**
 * Build the next round from resolved matchups: winners of consecutive ties meet.
 * Winners must be in bracket order.
 */
export function advanceWinners(resolved: CupMatchup[], nextStage: CupStageId): CupMatchup[] {
    const winners = resolved.map((matchup) => matchup.winner ?? null);
    return pairIntoMatchups(winners, nextStage);
}

/** The stage a stage's winners feed into, or null for the final. */
export function nextKnockoutStage(stage: CupStageId): CupStageId | null {
    if (stage === 'r16') return 'qf';
    if (stage === 'qf') return 'sf';
    if (stage === 'sf') return 'final';
    return null;
}

/**
 * A manager's open play-off ties as submittable single-leg rounds (rule 4.8):
 * played in their own gameweeks outside the configured cup rounds, any four
 * players, no reuse ban. One builder for the submit page (all of them) and the
 * submit action (the one matching the submitted gameweek).
 */
export function openPlayoffRounds(bracket: CupMatchup[], manager: ManagerId): CupRound[] {
    return bracket
        .filter(
            (matchup) =>
                matchup.stage === 'playoff' &&
                matchup.gameweek !== undefined &&
                !matchup.winner &&
                (matchup.home === manager || matchup.away === manager),
        )
        .map((matchup) => ({
            stage: 'playoff' as const,
            leg: 1,
            gameweek: matchup.gameweek as number,
            playersRequired: CUP_STAGES.playoff.playersRequired,
            twoLegged: false,
        }));
}

/**
 * Distinct play-off rounds on the bracket (one per unique gameweek, ascending).
 * Pass `{ openOnly: true }` for actions that only apply to unresolved play-offs
 * (such as autopicks); omit for overview pages that also show completed ones.
 */
export function playoffRoundsFromBracket(bracket: CupMatchup[], options: { openOnly?: boolean } = {}): CupRound[] {
    const gameweeks = new Set<number>();
    for (const matchup of bracket) {
        if (matchup.stage !== 'playoff' || matchup.gameweek === undefined) continue;
        if (options.openOnly && matchup.winner) continue;
        gameweeks.add(matchup.gameweek);
    }
    return [...gameweeks]
        .sort((a, b) => a - b)
        .map((gameweek) => ({
            stage: 'playoff' as const,
            leg: 1,
            gameweek,
            playersRequired: CUP_STAGES.playoff.playersRequired,
            twoLegged: false,
        }));
}

/** The next play-off tie index. */
export function nextPlayoffTie(bracket: CupMatchup[]): number {
    return (
        bracket
            .filter((matchup) => matchup.stage === 'playoff')
            .reduce((max, matchup) => Math.max(max, matchup.tie), -1) + 1
    );
}

/** Whether a knockout stage has been drawn on the bracket (at least one tie with a manager). */
export function hasStageDraw(bracket: CupMatchup[], stage: CupStageId): boolean {
    return bracket.some((matchup) => matchup.stage === stage && (matchup.home !== null || matchup.away !== null));
}

/** Whether a manager is drawn in a given knockout stage on the bracket. */
export function isManagerInStageDraw(bracket: CupMatchup[], stage: CupStageId, manager: ManagerId): boolean {
    return bracket.some((matchup) => matchup.stage === stage && (matchup.home === manager || matchup.away === manager));
}

/**
 * Managers eligible for autopick in a knockout or play-off round: both sides of
 * every paired, unresolved tie for that stage/gameweek. Byes (`!home || !away`)
 * and ties that already have a `winner` are excluded consistently across both
 * knockout and play-off rounds.
 */
export function activeAutopickManagers(
    bracket: CupMatchup[],
    round: CupRound,
): { hasStageTies: boolean; managers: Set<ManagerId> } {
    const stageTies = bracket.filter((matchup) =>
        round.stage === 'playoff'
            ? matchup.stage === 'playoff' && matchup.gameweek === round.gameweek
            : matchup.stage === round.stage,
    );
    const managers = new Set<ManagerId>();
    for (const tie of stageTies) {
        if (!tie.home || !tie.away || tie.winner) continue;
        managers.add(tie.home);
        managers.add(tie.away);
    }
    return { hasStageTies: stageTies.length > 0, managers };
}

/**
 * Rank-order tiebreak (rule 4.8): with aggregates level, compare the combined
 * scores of each side's first-entered players, then second, then third. Each
 * array holds one side's per-rank combined points across the legs being
 * compared (a single leg for single-round ties). Returns the winning side, or
 * undefined when the tie survives every level and needs a play-off.
 */
export function decideTiebreak(homeRanked: number[], awayRanked: number[]): 'home' | 'away' | undefined {
    const levels = Math.min(homeRanked.length, awayRanked.length, 3);
    for (let level = 0; level < levels; level++) {
        const home = homeRanked[level] ?? 0;
        const away = awayRanked[level] ?? 0;
        if (home > away) return 'home';
        if (away > home) return 'away';
    }
    return undefined;
}
