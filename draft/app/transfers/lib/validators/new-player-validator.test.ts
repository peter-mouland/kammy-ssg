import { describe, expect, it } from 'vitest';
import type { EnhancedPlayerData } from '../../../_shared/types/player-types';
import {
    MGR1,
    MGR2,
    makeContext,
    makePlayer,
    makeTransfer,
    PLAYER_FREE_MID,
    PLAYER_MID1,
    PLAYER_MID2,
} from './fixtures';
import { newPlayerType } from './new-player-validator';

/**
 * Rules 3.7–3.9: a player new to the game goes to a draw, entered with the New Player
 * Request type. Any other player is picked up with a normal transfer.
 */

const asNew = (player: EnhancedPlayerData): EnhancedPlayerData => ({
    ...player,
    draft: { ...player.draft, isNew: true },
});

const NEW_MID = asNew(makePlayer({ id: 40, code: 400, web_name: 'NewSigning', position: 'mid', team_code: 30 }));

describe('newPlayerType', () => {
    it('passes a New Player Request for a new player', () => {
        const transfer = makeTransfer({ transferType: 'NEW_PLAYER', playerIn: NEW_MID, playerOut: PLAYER_MID1 });

        expect(newPlayerType(makeContext(transfer)).passed).toBe(true);
    });

    it('passes a normal transfer for a player who is not new', () => {
        const transfer = makeTransfer({ transferType: 'TRANSFER', playerIn: PLAYER_FREE_MID, playerOut: PLAYER_MID1 });

        expect(newPlayerType(makeContext(transfer)).passed).toBe(true);
    });

    it('flags a normal transfer for a new player: he goes to a draw', () => {
        const transfer = makeTransfer({ transferType: 'TRANSFER', playerIn: NEW_MID, playerOut: PLAYER_MID1 });
        const result = newPlayerType(makeContext(transfer));

        expect(result.passed).toBe(false);
        expect(result.message).toBe('New players go to a draw — choose New Player Request');
    });

    it("passes an approved Transfer for a player still tagged new: that's the scorers entering a draw winner", () => {
        // The scorers clear the tag and then add the winner's Transfer, but the app can hold the
        // old Players sheet for a while, so the tag may still read as new. An approved row is
        // already decided: the warning is only for a manager choosing a request type.
        const transfer = makeTransfer({
            status: 'APPROVED',
            transferType: 'TRANSFER',
            playerIn: NEW_MID,
            playerOut: PLAYER_MID1,
        });

        expect(newPlayerType(makeContext(transfer)).passed).toBe(true);
    });

    it('flags a trade for a new player the same way', () => {
        const transfer = makeTransfer({ transferType: 'TRADE', playerIn: NEW_MID, playerOut: PLAYER_MID1 });

        expect(newPlayerType(makeContext(transfer)).passed).toBe(false);
    });

    it('flags a New Player Request for a player who is not new', () => {
        const transfer = makeTransfer({
            transferType: 'NEW_PLAYER',
            playerIn: PLAYER_FREE_MID,
            playerOut: PLAYER_MID1,
        });
        const result = newPlayerType(makeContext(transfer));

        expect(result.passed).toBe(false);
        expect(result.message).toBe('Not a new player — use Transfer');
    });

    it('has nothing to say about swaps and loans', () => {
        for (const transferType of ['SWAP', 'LOAN_START', 'LOAN_END'] as const) {
            const transfer = makeTransfer({ transferType, playerIn: NEW_MID, playerOut: PLAYER_MID1 });
            expect(newPlayerType(makeContext(transfer)).passed).toBe(true);
        }
    });
});

describe('newPlayerType — entering the same draw twice', () => {
    const requestBy = (managerId: string, at: string, status: 'PENDING' | 'REJECTED' = 'PENDING') =>
        makeTransfer({
            id: `request-${managerId}-${at}`,
            managerId,
            status,
            transferType: 'NEW_PLAYER',
            playerIn: NEW_MID,
            playerOut: PLAYER_MID1,
            timestamp: new Date(at),
        });
    const tryAgain = makeTransfer({ transferType: 'NEW_PLAYER', playerIn: NEW_MID, playerOut: PLAYER_MID2 });

    it('says so when I asked first and another manager asked after me', () => {
        const result = newPlayerType(
            makeContext(tryAgain, {
                allGameweekTransfers: [
                    requestBy(MGR1, '2024-01-14T10:00:00Z'),
                    requestBy(MGR2, '2024-01-14T11:00:00Z'),
                ],
            }),
        );

        expect(result.passed).toBe(false);
        expect(result.message).toBe("You've already entered the draw for this player");
    });

    it('still says so when timestamps arrive as text, as they do in the page data', () => {
        // Loader data is serialised, so in the browser a transfer's timestamp is an ISO string.
        const asText = (transfer: ReturnType<typeof requestBy>) =>
            ({ ...transfer, timestamp: transfer.timestamp.toISOString() }) as unknown as typeof transfer;
        const result = newPlayerType(
            makeContext(tryAgain, { allGameweekTransfers: [asText(requestBy(MGR1, '2024-01-14T10:00:00Z'))] }),
        );

        expect(result.passed).toBe(false);
        expect(result.message).toBe("You've already entered the draw for this player");
    });

    it('lets me in when only another manager has asked', () => {
        const result = newPlayerType(
            makeContext(tryAgain, { allGameweekTransfers: [requestBy(MGR2, '2024-01-14T11:00:00Z')] }),
        );

        expect(result.passed).toBe(true);
    });

    it('does not count my request against itself', () => {
        const mine = requestBy(MGR1, '2024-01-14T10:00:00Z');
        const result = newPlayerType(makeContext(mine, { allGameweekTransfers: [mine] }));

        expect(result.passed).toBe(true);
    });

    it('ignores my earlier request once it has been rejected', () => {
        const result = newPlayerType(
            makeContext(tryAgain, { allGameweekTransfers: [requestBy(MGR1, '2024-01-14T10:00:00Z', 'REJECTED')] }),
        );

        expect(result.passed).toBe(true);
    });
});
