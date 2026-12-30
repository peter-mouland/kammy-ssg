/* Location: app/cup/lib/cup-matchups.ts */

import type { ManagerId } from '../../_shared/types/league-types';
import type { CupManagerRoundSummary, CupRevealedPick } from '../types/cup-page-types';
import type { CupConfig, CupMatchup, CupRound, ProcessedCupSheetData } from '../types/cup-types';
import { getGameweekForStage, isValidGameweek } from './cup-config';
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

    const rawLegGameweeks = round.twoLegged
        ? [getGameweekForStage(cupConfig, round.stage, 1), getGameweekForStage(cupConfig, round.stage, 2)]
        : [round.stage === 'playoff' ? round.gameweek : getGameweekForStage(cupConfig, round.stage, 1)];
    const gameweeks = rawLegGameweeks.filter((gw): gw is number => gw !== null && isValidGameweek(gw));

    // One points map per leg gameweek, built once rather than per submission lookup.
    const pointsMaps = new Map(gameweeks.map((gameweek) => [gameweek, buildGameweekPointsMap(pointsRows, gameweek)]));

    const buildLegSummary = (manager: ManagerId | null, gameweek: number): CupManagerRoundSummary => {
        if (!manager) {
            return { gameweek, visibility: 'not_submitted', points: null, picks: null, isAutopick: false };
        }
        const submission = findCountingSubmission(submissions, manager, gameweek);
        const visibility = getTeamVisibility({
            hasSubmission: !!submission,
            deadlinePassed: deadlinePassedFor(gameweek),
            subsConfirmed: !!submission,
        });
        const revealed = visibility === 'revealed' && submission;
        const legPoints = pointsMaps.get(gameweek) ?? new Map<number, number>();
        return {
            gameweek,
            visibility,
            points: revealed ? scoreSubmission(submission.players, legPoints) : null,
            picks: revealed ? buildRevealedPicks(submission.players, playerNameByCode, legPoints) : null,
            isAutopick: revealed ? isAutopickSubmission(submission) : false,
        };
    };

    const side = (manager: ManagerId | null): CupMatchupSide => {
        const legs = gameweeks.map((gameweek) => buildLegSummary(manager, gameweek));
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
    };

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
            home: side(matchup.home),
            away: side(matchup.away),
            winner: matchup.winner ?? null,
        }));
}
