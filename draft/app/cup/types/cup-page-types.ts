/* Location: app/cup/types/cup-page-types.ts */

import type { DivisionId, ManagerId, UserTeamsSheetData } from '../../_shared/types/league-types';
import type { CupStageFixturesByTeamCode, CupStageGameweekInfo } from '../lib/cup-fixtures';
import type { CupLeagueTable } from '../lib/cup-leagues';
import type { CupMatchupView } from '../lib/cup-matchups';
import type { CupPointsSummary } from '../lib/cup-scoring';
import type { CupCatalogPlayer, CupSquadPlayer } from '../lib/cup-squad';
import type { CupStanding } from '../lib/cup-standings';
import type { CupTeamVisibility } from '../lib/cup-visibility';
import type { CupConfig, CupMatchup, CupRound, CupStageId } from './cup-types';

/** A single revealed player pick with resolved display name and gameweek points. */
export interface CupRevealedPick {
    code: number;
    name: string;
    points: number;
}

/** One manager's submission state and revealed picks for a single league gameweek or knockout leg. */
export interface CupManagerRoundSummary {
    gameweek: number;
    visibility: CupTeamVisibility;
    /** Points scored in this gameweek — only populated when revealed. */
    points: number | null;
    /** Resolved player picks in rank order — only populated when revealed. */
    picks: CupRevealedPick[] | null;
    /** True when this gameweek's revealed counting submission was auto-generated (rule 4.6). */
    isAutopick: boolean;
}

/** Top-level stage tab shown on the persistent `/cup` page. */
export interface CupStageTab {
    stage: CupStageId;
    label: string;
    gameweeks: number[];
    /** True for the league stage and for knockout/play-off stages that have at least one tie drawn. */
    hasDraw: boolean;
}

/** One manager's row in the cup overview for the current round. */
export interface CupOverviewRow {
    manager: ManagerId;
    userName: string;
    teamName: string;
    division: DivisionId;
    visibility: CupTeamVisibility;
    /** Player codes — only populated when the team is revealed. */
    players: number[] | null;
    /** Resolved player picks in rank order — only populated when revealed. */
    picks: CupRevealedPick[] | null;
    points: number | null;
    /** True when the revealed counting submission was auto-generated (rule 4.6). */
    isAutopick: boolean;
    /** Per-gameweek breakdown across all configured league-stage gameweeks. */
    rounds: CupManagerRoundSummary[];
}

/** A qualifier for the knockout stage — a manager and their league rank. */
export interface CupQualifier {
    manager: ManagerId;
    userName: string;
    rank: number;
}

/** An option in the cup gameweek selector. */
export interface CupGameweekOption {
    gameweek: number;
    label: string;
}

export interface CupPageData {
    hasConfig: boolean;
    /** Currently active stage tab on `/cup` (`league` by default during the league stage). */
    activeStage: CupStageId | null;
    /** Ordered stage tabs for the cup navigation bar. */
    stageTabs: CupStageTab[];
    /** Configured league-stage gameweeks in ascending order (columns of the persistent league tables). */
    leagueGameweeks: number[];
    /** Highlighted league gameweek (latest revealed GW with picks, else latest revealed, else first configured). */
    activeLeagueGameweek: number | null;
    round: CupRound | null;
    gameweek: number;
    deadlinePassed: boolean;
    rows: CupOverviewRow[];
    standings: CupStanding[];
    /** One standings table per generated league. Empty until leagues are generated. */
    leagueTables: CupLeagueTable[];
    bracket: CupMatchup[];
    /** The gameweek being viewed (used by multi-gameweek play-off switching and deep links). */
    selectedGameweek: number;
    /** Head-to-head matchups for the viewed knockout or play-off stage (empty for the league stage). */
    stageMatchups: CupMatchupView[];
    /** Manager selection (shared cup header). */
    userTeams: UserTeamsSheetData[];
    selectedUserId: string | null;
}

export interface CupAdminPageData {
    config: CupConfig | null;
    qualifiers: CupQualifier[];
    bracket: CupMatchup[];
    gameweekOptions: CupGameweekOption[];
    /** Generated leagues with member names, for the admin leagues section. */
    leagues: { name: string; members: string[] }[];
    /** How many cup-eligible managers a league generation would draw from. */
    managerCount: number;
    /** The Divisions sheet could not be read, so managerCount is unknown, not zero. */
    divisionsError?: boolean;
    /** The `player-gw-points` sheet could not be read, so pointsSummary is unknown, not empty. */
    pointsError?: boolean;
    /** Coverage of the `player-gw-points` sheet that drives cup scores. */
    pointsSummary: CupPointsSummary;
}

export interface CupAdminActionData {
    success?: boolean;
    error?: string;
    message?: string;
}

export const CUP_ADMIN_ACTION_REFRESH_POINTS = 'refreshPoints';

export interface CupSubmitActionData {
    success?: boolean;
    error?: string;
    message?: string;
    /** Unique token per successful submit, used by the UI to clear the picker without revealing previous picks. */
    submissionId?: string;
}

export interface CupSubmitPageData {
    hasConfig: boolean;
    round: CupRound | null;
    userTeams: UserTeamsSheetData[];
    selectedUserId: string | null;
    selectedUserName: string | null;
    division: DivisionId | null;
    squad: CupSquadPlayer[];
    /** The gameweek the pickable squad actually came from, when it is not the round's own. */
    squadGameweek: number | null;
    /** True when open-gameweek pending transfers/swaps/trades/loans modified the displayed squad. */
    hasPendingTransfers: boolean;
    /** True when a counting submission is already logged for this manager+round (picks themselves stay hidden). */
    hasExistingSubmission: boolean;
    /** Map of playerCode -> gameweek for players already used in completed (revealed) rounds of this stage. */
    usedPlayersByGameweek: Record<number, number>;
    submissionOpen: boolean;
    /** True once this round's deadline has passed (distinguishes past rounds from undrawn stages). */
    deadlinePassed: boolean;
    /** Why submission is closed when `submissionOpen` is false. */
    submissionClosedReason?: 'deadline_passed' | 'stage_not_open' | 'not_in_draw' | null;
    deadline: string | null;
    /** The gameweek being submitted for, and all selectable cup gameweeks. */
    selectedGameweek: number;
    gameweekOptions: CupGameweekOption[];
    /** Every gameweek in the viewed cup stage, with current/completed status for column headers. */
    stageGameweeks: CupStageGameweekInfo[];
    /** Per-club fixtures across all `stageGameweeks`, keyed by FPL team code. */
    stageFixturesByTeamCode: CupStageFixturesByTeamCode;
    /** Full searchable league player catalog for picking fallback players when a squad is incomplete. */
    allPlayers: CupCatalogPlayer[];
}
