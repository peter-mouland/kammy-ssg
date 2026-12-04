/* Location: app/transfers/lib/transfer-validation.service.test.ts */

import { describe, expect, it } from 'vitest';
import type { EnhancedPlayerData } from '../../_shared/types/player-types';
import { validateTransfers } from './transfer-validation.service';
import {
    MGR1,
    MGR2,
    MGR2_MID1,
    makeContext,
    makeDivisionRosters,
    makePlayer,
    makeTransfer,
    PLAYER_MID1,
} from './validators/fixtures';

/**
 * The sequential check admin and the transfers page both run: each passing transfer is applied
 * before the next is checked. A New Player request is a name in a draw, not a transaction.
 */

const NEW_MID = {
    ...makePlayer({ id: 40, code: 400, web_name: 'NewSigning', position: 'mid', team_code: 30 }),
    draft: { position: 'mid', pointsTotal: 0, pointsBreakdown: {}, isHidden: false, isNew: true },
} as EnhancedPlayerData;

describe('validateTransfers with two managers in the same draw', () => {
    it('applies neither request, and recommends Pending Draw for both rather than approving either', async () => {
        const rosters = makeDivisionRosters();
        const before = JSON.stringify(rosters);
        const requests = [
            makeTransfer({
                id: 'mine',
                managerId: MGR1,
                transferType: 'NEW_PLAYER',
                playerIn: NEW_MID,
                playerOut: PLAYER_MID1,
            }),
            makeTransfer({
                id: 'theirs',
                managerId: MGR2,
                transferType: 'NEW_PLAYER',
                playerIn: NEW_MID,
                playerOut: MGR2_MID1,
            }),
        ];
        const { transfer: _unused, ...context } = makeContext(requests[0], {
            divisionRosters: rosters,
            allGameweekTransfers: requests,
        });

        const result = await validateTransfers(requests, context);

        expect(JSON.stringify(rosters)).toBe(before);
        expect(result.transferValidations.map((item) => item.recommendation)).toEqual(['PENDING_DRAW', 'PENDING_DRAW']);
    });
});
