import type { CupSheetData } from '../../_shared/types/sheets-types';
/* Location: app/cup/types/cup-types.ts */
/** biome-ignore-all lint/style/useNamingConvention: sheet-header property names mirror the Cup sheet columns */

/**
 * The cup runs a league stage that seeds a two-legged knockout.
 * Stage ids are stable keys used across config, submissions and the bracket.
 */
import type { DivisionId, ManagerId } from '../../_shared/types/league-types';
export type CupStageId = 'league' | 'r16' | 'qf' | 'sf' | 'final' | 'playoff';

/**
 * The fixed shape of a stage — how many players a manager picks and whether
 * the tie is played over two legs. This is rules, not configuration; the
 * gameweeks a stage is played in are configured separately (see CupConfig).
 */
export interface CupStageShape {
    id: CupStageId;
    label: string;
    playersRequired: number;
    twoLegged: boolean;
}

/**
 * Admin-configured mapping of cup stages to FPL gameweek ids. This is the
 * single source of truth for "which gameweek is which stage" and everything
 * else (deadlines, submission windows, visibility, scoring) derives from it.
 * Stored in the Cup config sheet and edited from the admin panel.
 */
export interface CupConfig {
    season: string;
    league: number[]; // league-stage gameweek ids, in order
    r16: [number, number]; // [leg 1 gameweek, leg 2 gameweek]
    qf: [number, number];
    sf: [number, number];
    final: number; // single-leg gameweek
    /** Managers per generated league. 0 until an admin generates the leagues. */
    leagueSize?: number;
    /** Generated league-stage leagues: manager ids per league, in league order. */
    leagues?: ManagerId[][];
}

/**
 * A resolved (stage, leg) unit mapped to a concrete FPL gameweek — the
 * flattened form of CupConfig used by loaders and the submission UI.
 */
export interface CupRound {
    stage: CupStageId;
    leg: number; // 1-based; always 1 for single-leg stages
    gameweek: number; // FPL gameweek id
    playersRequired: number;
    twoLegged: boolean;
}

/**
 * Sheet status of a cup submission row. There is no manual approval flow:
 * both `PENDING` (blank cell) and `CONFIRMED` ('Y') count and reveal once
 * the gameweek deadline passes. Only `REJECTED` ('N') — a manual admin
 * correction in the sheet — is excluded from scoring, autopick, visibility
 * and reuse checks.
 */
export type CupSubmissionStatus = 'PENDING' | 'CONFIRMED' | 'REJECTED';

/** Raw Cup submissions sheet row (header text -> cell value). */

/** Normalised sheet row after parsing/transform. */
export type { CupSheetData };

export interface ProcessedCupSheetData {
    status: CupSubmissionStatus;
    timestamp: Date;
    manager: ManagerId;
    division: DivisionId;
    gameweek: number;
    stage: CupStageId;
    leg: number;
    /** Player codes in rank order: first-entered settles ties first (rule 4.7). */
    players: number[];
    submittedByAdmin: boolean;
    adminReason: string;
}

/** A manager's team submission for one cup round (one gameweek/leg). */
export interface CupSubmission {
    id: string;
    manager: ManagerId;
    division: DivisionId;
    gameweek: number;
    stage: CupStageId;
    leg: number;
    players: number[]; // player codes
    submittedByAdmin: boolean;
    adminReason?: string;
    status: CupSubmissionStatus;
    timestamp: Date;
}

/** A single knockout tie within a stage. */
export interface CupMatchup {
    stage: CupStageId;
    tie: number; // index of the tie within the stage
    home: ManagerId | null;
    away: ManagerId | null;
    homeAggregate?: number;
    awayAggregate?: number;
    winner?: ManagerId | null;
    /** Play-off ties (rule 4.8) are played in this gameweek instead of a configured one. */
    gameweek?: number;
    /** The tie this play-off was created for (rule 4.8). Set on play-off rows only. */
    parentStage?: CupStageId;
    /** Index of the parent tie within its stage. Set wherever parentStage is. */
    parentTie?: number;
}
