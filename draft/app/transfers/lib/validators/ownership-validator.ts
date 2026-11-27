// app/transfers/lib/validators/ownership-validator.ts

import type { PositionSlotKey } from '../../../_shared/types/league-types';
import type { OwnedPlayersByCode } from '../../types/transfer-form-types';
import type { RuleValidationResult, TransferRuleContext } from '../../types/transfer-rule-types';

// const description = 'Player must be available and not owned by another manager';

/**
 * Validate loan limits - managers can only have one player on loan at a time
 */
export function ownershipLimit(context: TransferRuleContext): RuleValidationResult {
    const { transfer } = context;

    if (transfer.transferType === 'SWAP') {
        return {
            ruleId: 'ownership',
            ruleName: 'Ownership',
            passed: true,
            message: 'Swap doesnt change ownership',
            severity: 'blocking',
        };
    }

    //  MUST use latest "context.divisionRosters" so we're working on up-to-date rosters i.e. after applying transfers on the fly
    //  this means this function can not be hoisted higher than 'applyIndividualTransfer'
    const ownedPlayersByCode = Object.entries(context.divisionRosters).reduce(
        (acc: OwnedPlayersByCode, [managerId, team]) => {
            (Object.keys(team.roster) as PositionSlotKey[]).forEach((slotKey) => {
                const slot = team.roster[slotKey];
                acc[slot.player.playerCode] = { managerId, slotKey, slot };
            });

            return acc;
        },
        {},
    );
    const playerInOwned = ownedPlayersByCode[transfer.playerIn.code];
    const playerOutOwned = ownedPlayersByCode[transfer.playerOut?.code];

    // For loan transfers, different rules apply
    if (transfer.transferType === 'LOAN_START') {
        if (!playerOutOwned && !playerInOwned) {
            return {
                ruleId: 'ownership',
                ruleName: 'Ownership',
                passed: false,
                message: 'A loan needs a player owned by a manager on one side',
                severity: 'blocking',
            };
        }

        if (playerInOwned?.managerId === transfer.managerId) {
            return {
                ruleId: 'ownership',
                ruleName: 'Ownership',
                passed: false,
                message: "You can't loan in your own player",
                severity: 'blocking',
            };
        }
        if (playerInOwned && playerOutOwned && playerInOwned?.managerId !== playerOutOwned.managerId) {
            return {
                ruleId: 'ownership',
                ruleName: 'Ownership',
                passed: true,
                message: `Loans both directions to different managers; from ${playerInOwned.managerId}. to ${transfer.onLoanTo}`,
                severity: 'blocking',
            };
        }
        if (playerInOwned) {
            return {
                ruleId: 'ownership',
                ruleName: 'Ownership',
                passed: true,
                message: `Available for loan from ${playerInOwned.managerId}`,
                severity: 'blocking',
                showPassMessage: true,
                details: {
                    currentOwner: playerInOwned.managerId,
                    canLoan: true,
                },
            };
        }
        if (playerOutOwned) {
            return {
                ruleId: 'ownership',
                ruleName: 'Ownership',
                passed: true,
                message: `Available for loan to ${transfer.onLoanTo}`,
                severity: 'blocking',
                showPassMessage: true,
                details: {
                    onLoanTo: transfer.onLoanTo,
                    currentOwner: transfer.managerId,
                    canLoan: true,
                },
            };
        }

        return {
            ruleId: 'ownership',
            ruleName: 'Ownership',
            passed: false,
            message: "Couldn't work out who owns these players",
            severity: 'blocking',
        };
    } else if (transfer.transferType === 'LOAN_END') {
        if (playerInOwned?.slotKey === 'on_loan_0') {
            return {
                ruleId: 'ownership',
                ruleName: 'Ownership',
                passed: true,
                message: 'end loan of play in loan slot. good work.',
                severity: 'blocking',
            };
        } else {
            return {
                ruleId: 'ownership',
                ruleName: 'Ownership',
                passed: false,
                message: "That player isn't out on loan from your squad, so there's no loan to end",
                severity: 'blocking',
            };
        }
    }

    // Pending requests are applied to rosters, so whoever has asked for a new player appears
    // to hold him. Until a draw is made that is an entry in it, not ownership.
    const drawRequesters = getPendingDrawRequesters(context);
    if (playerInOwned && drawRequesters.has(playerInOwned.managerId)) {
        if (playerInOwned.managerId === transfer.managerId) {
            return {
                ruleId: 'ownership',
                ruleName: 'Ownership',
                passed: false,
                severity: 'blocking',
                message: "You've already entered the draw for this player",
            };
        }

        return {
            ruleId: 'ownership',
            ruleName: 'Ownership',
            passed: true,
            severity: 'blocking',
            message: 'Ownership check passed',
        };
    }

    // For regular transfers, player must be available (not owned by anyone)
    if (playerInOwned) {
        if (playerInOwned.managerId === transfer.managerId) {
            return {
                ruleId: 'ownership',
                ruleName: 'Ownership',
                passed: false,
                severity: 'blocking',
                message: 'Already in your team',
            };
        }

        return {
            ruleId: 'ownership',
            ruleName: 'Ownership',
            passed: false,
            severity: 'blocking',
            message: `Owned by ${playerInOwned.managerId} — this player isn't available`,
        };
    }

    return {
        ruleId: 'ownership',
        ruleName: 'Ownership',
        passed: true,
        severity: 'blocking',
        message: 'Ownership check passed',
    };
}

/** Managers with a pending New Player Request for this transfer's player, other than this transfer. */
function getPendingDrawRequesters({ transfer, allGameweekTransfers }: TransferRuleContext): Set<string> {
    return new Set(
        allGameweekTransfers
            .filter(
                (other) =>
                    other.id !== transfer.id &&
                    other.transferType === 'NEW_PLAYER' &&
                    other.status === 'PENDING' &&
                    other.playerIn?.code === transfer.playerIn.code,
            )
            .map((other) => other.managerId),
    );
}
