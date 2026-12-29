/* Location: app/cup/server/cup-squad.server.ts */

import type { GameWeekData } from '../../_shared/lib/fpl/fpl-types';
import type { DivisionId, ManagerId } from '../../_shared/types/league-types';
import { getLatestTeamsForGameweek } from '../../scoring/index.server';
import type { RosterByManagerId } from '../../teams';
import { getTransfersDataForDivision } from '../../transfers/index.server';
import { type CupSquadPlayer, diffProjectedSquad, getCupSquad } from '../lib/cup-squad';

export interface ProjectedCupSquad {
    squad: CupSquadPlayer[];
    /** The gameweek the base committed squad came from, when it differs from the round's gameweek. */
    squadGameweek: number | null;
    /** True when open-gameweek transfers, swaps, trades or loans changed the selectable squad. */
    hasPendingTransfers: boolean;
}

/**
 * Resolve the squad a manager can pick from for a cup round — the single source
 * of truth shared by the picker (`getCupSubmitData`) and server validation
 * (`handleCupSubmission`) so they cannot drift apart.
 *
 * Before a round's deadline, its own division-teams document does not exist yet,
 * so we start from the latest committed squad and project valid non-rejected
 * transfers/swaps/trades/loans for the currently open selection gameweek on top.
 * Past rounds that already have their own committed document are returned as-is.
 * If the transfer sheet is unavailable or returns no roster for this manager,
 * we fall back cleanly to the committed squad rather than breaking submission.
 */
export async function getProjectedCupSquad(input: {
    divisionId: DivisionId;
    managerId: ManagerId;
    roundGameweek: number;
    selectionGameweekData?: GameWeekData | null;
}): Promise<ProjectedCupSquad | null> {
    const { divisionId, managerId, roundGameweek, selectionGameweekData } = input;
    const team = await getLatestTeamsForGameweek(divisionId, managerId, roundGameweek);
    if (!team) return null;

    const squadGameweek = team.gameweek !== roundGameweek ? team.gameweek : null;

    // Only project open-gameweek transfers when the round has not been committed yet
    // AND has not already passed its deadline (any roundGameweek < selectionGameweek
    // is already closed, so it must never receive the next open week's transfers).
    const shouldProject =
        team.gameweek < roundGameweek &&
        !!selectionGameweekData &&
        roundGameweek >= selectionGameweekData.fplEvent.id &&
        selectionGameweekData.fplEvent.id > team.gameweek;

    if (!shouldProject) {
        return {
            squad: getCupSquad(team.roster),
            squadGameweek,
            hasPendingTransfers: false,
        };
    }

    try {
        const transfersData = await getTransfersDataForDivision(divisionId, selectionGameweekData, {});
        const divisionRosters = transfersData.divisionRosters as RosterByManagerId | undefined;
        const projectedRoster = divisionRosters?.[managerId]?.roster;
        if (projectedRoster) {
            const rawProjected = getCupSquad(projectedRoster);
            if (rawProjected.length > 0) {
                const { pendingPlayerCodes, replacingPlayerNameByCode, hasChanges } = diffProjectedSquad(
                    team.roster,
                    projectedRoster,
                );
                return {
                    squad: rawProjected.map((player) => {
                        const replacingPlayerName = replacingPlayerNameByCode.get(player.code);
                        return {
                            ...player,
                            isPending: pendingPlayerCodes.has(player.code),
                            ...(replacingPlayerName ? { replacingPlayerName } : {}),
                        };
                    }),
                    squadGameweek,
                    hasPendingTransfers: hasChanges,
                };
            }
        }
    } catch (error) {
        console.warn(`Could not project pending transfers for ${managerId} (${divisionId}):`, error);
    }

    return {
        squad: getCupSquad(team.roster),
        squadGameweek,
        hasPendingTransfers: false,
    };
}
