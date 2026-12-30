/* Location: app/cup/lib/cup-matchups.ts */

import type { ManagerId } from '../../_shared/types/league-types';
import type { CupManagerRoundSummary, CupRevealedPick } from '../types/cup-page-types';
import type { CupConfig, CupMatchup, CupRound, ProcessedCupSheetData } from '../types/cup-types';
import { getStageGameweeks, isValidGameweek } from './cup-config';
import { buildGameweekPointsMap, buildRevealedPicks, type PlayerPointsRow, scoreSubmission } from './cup-scoring';
import { findCountingSubmission, isAutopickSubmission } from './cup-submission';
import { getTeamVisibility } from './cup-visibility';

export interface CupMatchupSide {
    manager: ManagerId | null;
    name: string;
    /** Points for the leg being viewed (null when hidden or no submission). */
    points: number | null;
    /** Aggregate across both legs of a two-legged tie (null when hidden or single-leg). */
    aggregate: number | null;
    /** Picked players for the viewed leg in rank order, only populated when revealed. */
    picks: CupRevealedPick[] | null;
    /** True when the viewed leg's revealed team was auto-generated (rule 4.6). */
    isAutopick: boolean;
    /** Per-leg visibility, points, revealed picks, and autopick flag in stage order (L1, L2 for two-legged; single leg for Final/Play-off). */
    legs: CupManagerRoundSummary[];
}

export interface CupMatchupView {
    tie: number;
    twoLegged: boolean;
    /** Ordered gameweeks for this tie (e.g. `[24, 25]` for R16, `[33]` for Final, `[26]` for a Play-off tie). */
    gameweeks: number[];
    home: CupMatchupSide;
    away: CupMatchupSide;
    winner: ManagerId | null;
}

/**
 * Build one manager's public round summary (visibility, points, revealed picks,
 * and per-round autopick flag) for a single cup gameweek or knockout leg.
 */
export function buildManagerRoundSummary(input: {
    manager: ManagerId | null;
    gameweek: number;
    submissions: ProcessedCupSheetData[];
    deadlinePassed: boolean;
    pointsMap: Map<number, number>;
    playerNameByCode: Map<number, string>;
}): CupManagerRoundSummary {
    const { manager, gameweek, submissions, deadlinePassed, pointsMap, playerNameByCode } = input;
    if (!manager) {
        return { gameweek, visibility: 'not_submitted', points: null, picks: null, isAutopick: false };
    }
    const submission = findCountingSubmission(submissions, manager, gameweek);
    const visibility = getTeamVisibility({
        hasSubmission: !!submission,
        deadlinePassed,
        subsConfirmed: !!submission,
    });
    const revealed = visibility === 'revealed' && submission;
    return {
        gameweek,
        visibility,
        points: revealed ? scoreSubmission(submission.players, pointsMap) : null,
        picks: revealed ? buildRevealedPicks(submission.players, playerNameByCode, pointsMap) : null,
        isAutopick: revealed ? isAutopickSubmission(submission) : false,
    };
}

/**
 * Running aggregate score across revealed legs of a two-legged tie:
 * returns `side.aggregate` when both legs are revealed, the sum of revealed
 * legs when only one leg is revealed (including `0`), or `null` when no leg
 * has been revealed yet (or for a BYE).
 */
export function tieAggregateScore(side: CupMatchupSide): number | null {
    if (!side.manager) return null;
    if (side.aggregate !== null) return side.aggregate;
    const revealedPoints = side.legs.map((leg) => leg.points).filter((points): points is number => points !== null);
    if (revealedPoints.length === 0) return null;
    return revealedPoints.reduce((total, points) => total + points, 0);
}

function buildMatchupSide(input: {
    manager: ManagerId | null;
    round: CupRound;
    gameweeks: number[];
    submissions: ProcessedCupSheetData[];
    pointsMaps: Map<number, Map<number, number>>;
    userNameById: Map<ManagerId, string>;
    playerNameByCode: Map<number, string>;
    deadlinePassedFor: (gameweek: number) => boolean;
}): CupMatchupSide {
    const { manager, round, gameweeks, submissions, pointsMaps, userNameById, playerNameByCode, deadlinePassedFor } =
        input;
    const legs = gameweeks.map((gameweek) =>
        buildManagerRoundSummary({
            manager,
            gameweek,
            submissions,
            deadlinePassed: deadlinePassedFor(gameweek),
            pointsMap: pointsMaps.get(gameweek) ?? new Map<number, number>(),
            playerNameByCode,
        }),
    );
    const viewedLeg = legs.find((leg) => leg.gameweek === round.gameweek) ?? legs[0];
    const aggregate =
        manager && round.twoLegged && legs.length === 2 && legs.every((leg) => leg.points !== null)
            ? legs.reduce((total, leg) => total + (leg.points ?? 0), 0)
            : null;

    return {
        manager,
        name: manager ? (userNameById.get(manager) ?? manager) : 'BYE',
        points: viewedLeg?.points ?? null,
        aggregate,
        picks: viewedLeg?.picks ?? null,
        isAutopick: viewedLeg?.isAutopick ?? false,
        legs,
    };
}

/**
 * Build the head-to-head matchups for a knockout or play-off stage: pair each
 * tie's two managers with their per-leg summaries (`legs`), viewed-leg points
 * and revealed picks, and (for two-legged rounds) aggregate across both legs.
 * A leg's score and picks are only revealed once that leg's deadline has passed
 * and a counting submission exists — same reveal rule as the league stage.
 */
export function buildStageMatchups(input: {
    bracket: CupMatchup[];
    round: CupRound;
    cupConfig: CupConfig;
    submissions: ProcessedCupSheetData[];
    pointsRows: PlayerPointsRow[];
    userNameById: Map<ManagerId, string>;
    playerNameByCode?: Map<number, string>;
    deadlinePassedFor: (gameweek: number) => boolean;
}): CupMatchupView[] {
    const {
        bracket,
        round,
        cupConfig,
        submissions,
        pointsRows,
        userNameById,
        playerNameByCode = new Map(),
        deadlinePassedFor,
    } = input;

    const gameweeks = getStageGameweeks(cupConfig, round).filter(isValidGameweek);

    // One points map per leg gameweek, built once rather than per submission lookup.
    const pointsMaps = new Map(gameweeks.map((gameweek) => [gameweek, buildGameweekPointsMap(pointsRows, gameweek)]));

    return bracket
        .filter((matchup) =>
            round.stage === 'playoff'
                ? matchup.stage === 'playoff' && matchup.gameweek === round.gameweek
                : matchup.stage === round.stage,
        )
        .map((matchup) => ({
            tie: matchup.tie,
            twoLegged: round.twoLegged,
            gameweeks,
            home: buildMatchupSide({
                manager: matchup.home,
                round,
                gameweeks,
                submissions,
                pointsMaps,
                userNameById,
                playerNameByCode,
                deadlinePassedFor,
            }),
            away: buildMatchupSide({
                manager: matchup.away,
                round,
                gameweeks,
                submissions,
                pointsMaps,
                userNameById,
                playerNameByCode,
                deadlinePassedFor,
            }),
            winner: matchup.winner ?? null,
        }));
}
