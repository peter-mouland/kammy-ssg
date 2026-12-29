/* Location: app/cup/lib/cup-squad.ts */

import type { FplTeam } from '../../_shared/lib/fpl/fpl-types';
import type { CustomPosition, PositionSlotKey } from '../../_shared/types/league-types';
import type { EnhancedPlayerData } from '../../_shared/types/player-types';
import type { TeamRoster } from '../../_shared/types/squad-types';

/** A player a manager can pick for their cup team, drawn from their squad. */
export interface CupSquadPlayer {
    code: number;
    name: string;
    position: CustomPosition;
    isSub: boolean;
    /** True when this player is only in the squad via an as-yet-unconfirmed (pending) transfer, trade or returning loan. */
    isPending: boolean;
    /** Name of the player leaving the squad for this pending incoming player, when one can be matched. */
    replacingPlayerName?: string;
    /** FPL club code, used to look up stage fixtures. */
    teamCode?: number;
    /** Club short code (e.g. "ARS"), resolved from FPL teams for display. */
    clubShortName?: string;
}

/** A league-approved player available in the full-player-list fallback on /cup/submit. */
export interface CupCatalogPlayer {
    code: number;
    name: string;
    position: CustomPosition;
    teamCode: number;
    clubShortName: string;
}

// Slots that hold a squad player. A player loaned OUT sits in `on_loan_0` and is
// not available to the lending manager, so it is intentionally excluded.
const SELECTABLE_SLOTS: PositionSlotKey[] = [
    'gk_0',
    'cb_0',
    'cb_1',
    'fb_0',
    'fb_1',
    'mid_0',
    'mid_1',
    'wa_0',
    'wa_1',
    'ca_0',
    'ca_1',
    'sub_0',
];

interface SelectableSlotEntry {
    slotKey: PositionSlotKey;
    code: number;
    name: string;
    position: CustomPosition;
    isSub: boolean;
}

/** Single source of truth for selectable roster slots (excludes `on_loan_0` and `onLoanTo` players). */
function getSelectableSlotEntries(roster: TeamRoster): SelectableSlotEntry[] {
    const entries: SelectableSlotEntry[] = [];

    for (const slotKey of SELECTABLE_SLOTS) {
        const slot = roster[slotKey];
        if (!slot?.player) continue;

        // A player currently loaned out to another manager is not selectable.
        if (slot.player.onLoanTo) continue;

        entries.push({
            slotKey,
            code: slot.player.playerCode,
            name: slot.player.playerName,
            position: slot.player.playerPosition,
            isSub: slot.player.isSub,
        });
    }

    return entries;
}

/**
 * Build the list of players a manager can pick from, based on their roster.
 * `pendingPlayerCodes` are players who are only present via a pending transfer,
 * trade, or returning loan — they are shown (so the manager sees their likely team)
 * but flagged as pending so the UI can signal that the pick may still change.
 */
export function getCupSquad(roster: TeamRoster, pendingPlayerCodes: Set<number> = new Set()): CupSquadPlayer[] {
    return getSelectableSlotEntries(roster).map((entry) => ({
        code: entry.code,
        name: entry.name,
        position: entry.position,
        isSub: entry.isSub,
        isPending: pendingPlayerCodes.has(entry.code),
    }));
}

const VALID_POSITIONS = new Set<CustomPosition>(['gk', 'cb', 'fb', 'mid', 'wa', 'ca']);

export type CupCatalogSourcePlayer = Partial<Pick<EnhancedPlayerData, 'code' | 'web_name' | 'team_code'>> & {
    draft?: {
        position?: string;
        isHidden?: boolean;
    };
};

/**
 * Build the searchable league-wide player catalog for the /cup/submit fallback
 * and server validation — single source of truth so picker and submit agree on
 * which player codes are valid. Normalises uppercase sheet/Firestore positions
 * (e.g. "WA" -> "wa") at the boundary and excludes hidden/unpositioned players.
 */
export function buildCupCatalogPlayers(
    fplPlayersByCode: Record<number, CupCatalogSourcePlayer>,
    teams: Pick<FplTeam, 'code' | 'short_name'>[] = [],
): CupCatalogPlayer[] {
    const teamShortNameByCode = new Map(teams.map((team) => [team.code, team.short_name]));
    const catalog: CupCatalogPlayer[] = [];

    for (const player of Object.values(fplPlayersByCode)) {
        const rawPosition = player.draft?.position?.trim().toLowerCase();
        if (!player.code || !player.web_name || !rawPosition || player.draft?.isHidden) continue;
        if (!VALID_POSITIONS.has(rawPosition as CustomPosition)) continue;
        const position = rawPosition as CustomPosition;
        const teamCode = player.team_code ?? 0;
        catalog.push({
            code: player.code,
            name: player.web_name,
            position,
            teamCode,
            clubShortName: teamShortNameByCode.get(teamCode) ?? '',
        });
    }

    return catalog.sort((a, b) => a.name.localeCompare(b.name) || a.code - b.code);
}

/**
 * Compare a manager's committed base roster against their transfer-projected roster.
 *
 * Uses `getSelectableSlotEntries` on both sides so `on_loan_0` and `onLoanTo`
 * exclusions stay in one place. `pendingPlayerCodes` lists players newly available
 * via pending transfers, trades, or returning loans; `replacingPlayerNameByCode`
 * pairs each incoming player with the leaving player they replaced (matching exact
 * slot first, then same position for promoted-sub shuffles, then any remaining
 * outgoing player for cross-position sub swaps); `hasChanges` is true whenever any
 * player entered or left the selectable squad.
 */
export function diffProjectedSquad(
    baseRoster: TeamRoster,
    projectedRoster: TeamRoster,
): { pendingPlayerCodes: Set<number>; replacingPlayerNameByCode: Map<number, string>; hasChanges: boolean } {
    const baseEntries = getSelectableSlotEntries(baseRoster);
    const projectedEntries = getSelectableSlotEntries(projectedRoster);

    const baseCodes = new Set(baseEntries.map((entry) => entry.code));
    const projectedCodes = new Set(projectedEntries.map((entry) => entry.code));

    const incoming = projectedEntries.filter((entry) => !baseCodes.has(entry.code));
    const outgoing = baseEntries.filter((entry) => !projectedCodes.has(entry.code));
    const pendingPlayerCodes = new Set(incoming.map((entry) => entry.code));

    const replacingPlayerNameByCode = new Map<number, string>();
    const outgoingBySlot = new Map(outgoing.map((entry) => [entry.slotKey, entry]));
    const claimedOutgoing = new Set<number>();

    // Pass 1: exact slot match (direct transfer, sub swap, trade or loan swap).
    for (const entry of incoming) {
        const match = outgoingBySlot.get(entry.slotKey);
        if (match && !claimedOutgoing.has(match.code)) {
            replacingPlayerNameByCode.set(entry.code, match.name);
            claimedOutgoing.add(match.code);
        }
    }

    // Pass 2: same-position match (e.g. sub promoted to starter, new signing placed in sub_0).
    for (const entry of incoming) {
        if (replacingPlayerNameByCode.has(entry.code)) continue;
        const match = outgoing.find((out) => !claimedOutgoing.has(out.code) && out.position === entry.position);
        if (match) {
            replacingPlayerNameByCode.set(entry.code, match.name);
            claimedOutgoing.add(match.code);
        }
    }

    // Pass 3: remaining unmatched outgoing player (e.g. cross-position sub_0 swap).
    for (const entry of incoming) {
        if (replacingPlayerNameByCode.has(entry.code)) continue;
        const match = outgoing.find((out) => !claimedOutgoing.has(out.code));
        if (match) {
            replacingPlayerNameByCode.set(entry.code, match.name);
            claimedOutgoing.add(match.code);
        }
    }

    return {
        pendingPlayerCodes,
        replacingPlayerNameByCode,
        hasChanges: incoming.length > 0 || outgoing.length > 0,
    };
}
