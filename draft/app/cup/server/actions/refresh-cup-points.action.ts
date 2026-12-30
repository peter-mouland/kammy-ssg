/* Location: app/cup/server/actions/refresh-cup-points.action.ts */

import { getInvalidationKeys } from '../../../_shared/lib/cache/cache-config';
import { dataCache } from '../../../_shared/lib/cache/data-cache.service';
import { toErrorChain } from '../../../_shared/lib/loader-error';
import { writePlayerGameweekPoints } from '../../../_shared/lib/sheets/player-gw-points';
import { generatePlayerGameweekPointsTable } from '../../../scoring/index.server';
import { summarizePointsSheet } from '../../lib/cup-scoring';

export interface RefreshCupPointsResult {
    success: boolean;
    error?: string;
    message?: string;
}

/**
 * Rebuild and overwrite the `player-gw-points` Google Sheet from fresh FPL
 * per-player match history so `/cup` standings, revealed picks, and tie
 * resolution reflect the latest gameweek scores without coupling to `/admin/points`.
 */
export async function refreshCupPointsAction(): Promise<RefreshCupPointsResult> {
    try {
        // Drop stale 24h in-memory per-player FPL stats (fresh match history) and
        // the Players sheet (tracked-player edits against the cached FPL player list).
        dataCache.invalidateMultiple(getInvalidationKeys('CUP_POINTS_REFRESH'));

        const { dataRows, headerRows, failedPlayerIds } = await generatePlayerGameweekPointsTable();
        if (failedPlayerIds.length > 0) {
            return {
                success: false,
                error: `Could not fetch FPL match stats for ${failedPlayerIds.length} of ${dataRows.length} players. Existing cup points were left unchanged — please try again.`,
            };
        }

        const { playerCount, latestGameweek } = summarizePointsSheet(dataRows);
        if (latestGameweek === null) {
            return {
                success: false,
                error: 'No gameweek points were returned by FPL yet. Existing cup points were left unchanged.',
            };
        }

        await writePlayerGameweekPoints(dataRows, headerRows);

        const playerLabel = playerCount === 1 ? '1 player' : `${playerCount} players`;
        return {
            success: true,
            message: `Refreshed cup points for ${playerLabel} (up to GW${latestGameweek}).`,
        };
    } catch (error) {
        const detail = toErrorChain(error)
            .map((link) => link.message)
            .join(' → ');
        return { success: false, error: detail || 'Failed to refresh cup points.' };
    }
}
