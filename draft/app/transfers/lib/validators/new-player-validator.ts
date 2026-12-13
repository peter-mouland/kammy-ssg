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
 * Severity 'blocking' means "breaks a rule": the manager sees it in red and admin is
 * recommended to reject. Like every rule for now, it never stops the manager submitting.
 */
export function newPlayerType({ transfer, allGameweekTransfers }: TransferRuleContext): RuleValidationResult {
    const isNew = isNewPlayer(transfer.playerIn);

    // An approved row is already decided: after a draw the scorers clear the tag and add the
    // winner's Transfer, and the app may still hold the old Players sheet. The warning is for a
    // manager choosing a request type, so it skips rows the scorers have approved.
    if (isNew && transfer.status !== 'APPROVED' && OUTRIGHT_TYPES.includes(transfer.transferType)) {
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
