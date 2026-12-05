/* Location: app/transfers/lib/validators/new-player-validator.ts */

import type { RuleValidationResult, TransferRuleContext } from '../../types/transfer-rule-types';
import type { TransferType } from '../../types/transfer-types';
import { isNewPlayer, pendingDrawEntries } from '../new-player-draw';

const RULE = { ruleId: 'newPlayerType', ruleName: 'New Player Type', severity: 'blocking' } as const;

/** What a failed check means, so the display can tell them apart without reading the wording. */
export const NEW_PLAYER_REASONS = {
    drawOnly: 'drawOnly',
    notNew: 'notNew',
    alreadyEntered: 'alreadyEntered',
} as const;

/** Ways of taking a player in outright, which a new player must not go through. */
const OUTRIGHT_TYPES: TransferType[] = ['TRANSFER', 'TRADE'];

/**
 * Rules 3.7–3.9: a player new to the game goes to a draw, entered with the New Player
 * Request type, once per manager. Any other player is picked up with a normal transfer.
 * A warning, like every rule for now: it never blocks a submission.
 */
export function newPlayerType({ transfer, allGameweekTransfers }: TransferRuleContext): RuleValidationResult {
    const isNew = isNewPlayer(transfer.playerIn);

    if (isNew && OUTRIGHT_TYPES.includes(transfer.transferType)) {
        return {
            ...RULE,
            passed: false,
            message: 'New players go to a draw — choose New Player Request',
            details: { reason: NEW_PLAYER_REASONS.drawOnly },
        };
    }

    if (!isNew && transfer.transferType === 'NEW_PLAYER') {
        return {
            ...RULE,
            passed: false,
            message: 'Not a new player — use Transfer',
            details: { reason: NEW_PLAYER_REASONS.notNew },
        };
    }

    const alreadyEntered =
        transfer.transferType === 'NEW_PLAYER' &&
        pendingDrawEntries(allGameweekTransfers, transfer.playerIn.code, { before: transfer }).some(
            (entry) => entry.managerId === transfer.managerId,
        );
    if (alreadyEntered) {
        return {
            ...RULE,
            passed: false,
            message: "You've already entered the draw for this player",
            details: { reason: NEW_PLAYER_REASONS.alreadyEntered },
        };
    }

    return { ...RULE, passed: true, message: 'New player type check passed' };
}
