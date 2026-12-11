/* Location: app/transfers/lib/new-player-draw.ts */

import type { ManagerId } from '../../_shared/types/league-types';
import type { EnhancedPlayerData } from '../../_shared/types/player-types';
import type { ProcessedTransfer, TransferType } from '../types/transfer-types';

/**
 * New players (rules 3.7–3.9). A New Player Request only puts a manager's name in a draw; it is
 * never a transaction. The scorers make the draw by hand, then add a separate transfer for the
 * winner, so a request never changes anyone's squad, whatever its status.
 */

/** Whether a player is new to the game, and so goes to a draw. */
export function isNewPlayer(player: EnhancedPlayerData | null | undefined): boolean {
    return player?.draft?.isNew === true;
}

/**
 * The type a request should have for this player in: a new player goes to a draw, so a plain
 * transfer becomes a New Player Request, and back again for anyone else. Any other type the
 * manager chose is left alone, and the validator speaks up if it's wrong.
 */
export function typeForPlayerIn(playerIn: EnhancedPlayerData | null, transferType: TransferType): TransferType {
    const isNew = isNewPlayer(playerIn);

    if (isNew && transferType === 'TRANSFER') return 'NEW_PLAYER';
    if (!isNew && transferType === 'NEW_PLAYER') return 'TRANSFER';
    return transferType;
}

/**
 * The entries in the draw for a player: pending New Player Requests for him. Given the request
 * being checked, only those made before it, and never itself.
 */
export function pendingDrawEntries(
    transfers: ProcessedTransfer[],
    playerCode: number,
    { before }: { before?: ProcessedTransfer } = {},
): ProcessedTransfer[] {
    return transfers.filter(
        (entry) =>
            entry.transferType === 'NEW_PLAYER' &&
            entry.status === 'PENDING' &&
            entry.playerIn?.code === playerCode &&
            (!before || (entry.id !== before.id && timeOf(entry) < timeOf(before))),
    );
}

/** A transfer's time in ms. In the browser, loader data is serialised, so timestamps arrive as text. */
const timeOf = (transfer: ProcessedTransfer): number => new Date(transfer.timestamp).getTime();

/** How many managers have entered the draw for a player, optionally not counting one of them. */
export function countDrawEntrants(
    transfers: ProcessedTransfer[],
    playerCode: number,
    { except }: { except?: ManagerId } = {},
): number {
    const entrants = new Set(pendingDrawEntries(transfers, playerCode).map((entry) => entry.managerId));
    if (except) entrants.delete(except);
    return entrants.size;
}

/** "0 requests", "1 request", "2 requests". */
export function formatRequestCount(count: number): string {
    return `${count} ${count === 1 ? 'request' : 'requests'}`;
}
