/* Location: app/cup/lib/cup-matchups.ts */

import type { ManagerId } from '../../_shared/types/league-types';
import type { CupRevealedPick } from '../types/cup-page-types';
import type { CupConfig, CupMatchup, CupRound, ProcessedCupSheetData } from '../types/cup-types';
import { getGameweekForStage } from './cup-config';
import { buildGameweekPointsMap, buildRevealedPicks, type PlayerPointsRow, scoreSubmission } from './cup-scoring';
import { findCountingSubmission, isAutopickSubmission } from './cup-submission';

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
}

export interface CupMatchupView {
    tie: number;
    home: CupMatchupSide;
    away: CupMatchupSide;
    winner: ManagerId | null;
}

/**
 * Build the head-to-head matchups for a knockout or play-off stage: pair each
 * tie's two managers with their points (and revealed picks) for the viewed leg
 * and, for two-legged rounds, their aggregate across both legs. A side's score
 * is only shown once that leg's deadline has passed and a counting submission
 * exists — same reveal rule as the overview.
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

    const legGameweeks = round.twoLegged
        ? [getGameweekForStage(cupConfig, round.stage, 1), getGameweekForStage(cupConfig, round.stage, 2)]
        : [round.stage === 'playoff' ? round.gameweek : getGameweekForStage(cupConfig, round.stage, 1)];

    // One points map per leg gameweek, built once rather than per submission lookup.
    const pointsMaps = new Map(
        legGameweeks
            .filter((gameweek): gameweek is number => gameweek !== null)
            .map((gameweek) => [gameweek, buildGameweekPointsMap(pointsRows, gameweek)]),
    );

    const revealedSubmissionFor = (manager: ManagerId | null, gameweek: number | null) => {
        if (!manager || gameweek === null || !deadlinePassedFor(gameweek)) return null;
        return findCountingSubmission(submissions, manager, gameweek) ?? null;
    };

    const pointsFor = (manager: ManagerId | null, gameweek: number | null): number | null => {
        const submission = revealedSubmissionFor(manager, gameweek);
        if (!submission || gameweek === null) return null;
        return scoreSubmission(submission.players, pointsMaps.get(gameweek) ?? new Map());
    };

    const aggregateFor = (manager: ManagerId | null): number | null => {
        if (!manager || !round.twoLegged) return null;
        const legScores = legGameweeks.map((gameweek) => pointsFor(manager, gameweek));
        if (legScores.some((score) => score === null)) return null; // both legs must be revealed
        return legScores.reduce<number>((total, score) => total + (score ?? 0), 0);
    };

    const side = (manager: ManagerId | null): CupMatchupSide => {
        const revealedSubmission = revealedSubmissionFor(manager, round.gameweek);
        const legPoints = pointsMaps.get(round.gameweek) ?? new Map<number, number>();
        return {
            manager,
            name: manager ? (userNameById.get(manager) ?? manager) : 'BYE',
            points: revealedSubmission ? scoreSubmission(revealedSubmission.players, legPoints) : null,
            aggregate: aggregateFor(manager),
            picks: revealedSubmission
                ? buildRevealedPicks(revealedSubmission.players, playerNameByCode, legPoints)
                : null,
            isAutopick: revealedSubmission ? isAutopickSubmission(revealedSubmission) : false,
        };
    };

    return bracket
        .filter((matchup) =>
            round.stage === 'playoff'
                ? matchup.stage === 'playoff' && matchup.gameweek === round.gameweek
                : matchup.stage === round.stage,
        )
        .map((matchup) => ({
            tie: matchup.tie,
            home: side(matchup.home),
            away: side(matchup.away),
            winner: matchup.winner ?? null,
        }));
}
