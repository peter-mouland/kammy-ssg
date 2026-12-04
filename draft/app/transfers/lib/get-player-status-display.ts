// app/transfers/lib/get-player-status-display.ts

import type { ManagerId, UserTeamsSheetData } from '../../_shared/types/league-types';
import type { PlayerEligibility } from '../types/transfer-form-types';
import type { TransferRuleContext } from '../types/transfer-rule-types';
import { formatEligibilityStatus, isGameweekLimitMessage } from './format-eligibility-status';
import { getTransferValidationResults } from './get-transfer-validation-results';
import { countDrawEntrants, formatRequestCount, isNewPlayer } from './new-player-draw';

export function getPlayerStatusDisplay(
    validationContext: TransferRuleContext,
    managers: UserTeamsSheetData[],
    managerId: ManagerId,
): PlayerEligibility {
    try {
        const validationResults = getTransferValidationResults(validationContext);

        // Player-specific reasons first: the weekly limit is the same on every row.
        const failures = validationResults.filter((result) => !result.passed && result.severity === 'blocking');
        const blockingFailures = [
            ...failures.filter((result) => !isGameweekLimitMessage(result.ruleId)),
            ...failures.filter((result) => isGameweekLimitMessage(result.ruleId)),
        ];

        if (blockingFailures.length > 0) {
            const formatted = formatEligibilityStatus({
                message: blockingFailures[0].message,
                ruleId: blockingFailures[0].ruleId,
                severity: 'blocking',
                details: blockingFailures[0].details,
                managerId,
                managers,
            });

            return {
                // The weekly limit alone is a warning, like every rule: show it, but don't grey the
                // row out or drop it from the Eligible filter. Player-specific reasons sort first,
                // so the limit is first only when it's the only reason.
                isEligible: isGameweekLimitMessage(blockingFailures[0].ruleId),
                reason: formatted.text,
                icon: formatted.icon,
                fullMessage: formatted.fullMessage,
            };
        }

        const warnings = validationResults.filter((result) => !result.passed && result.severity === 'warning');

        if (warnings.length > 0) {
            const formatted = formatEligibilityStatus({
                message: warnings[0].message,
                ruleId: warnings[0].ruleId,
                severity: 'warning',
                details: warnings[0].details,
                managerId,
                managers,
            });

            return {
                isEligible: true,
                reason: formatted.text,
                icon: formatted.icon,
                fullMessage: formatted.fullMessage,
            };
        }

        const { transfer, allGameweekTransfers } = validationContext;
        if (transfer.transferType === 'NEW_PLAYER' && isNewPlayer(transfer.playerIn)) {
            const requests = formatRequestCount(countDrawEntrants(allGameweekTransfers, transfer.playerIn.code));
            return {
                isEligible: true,
                reason: requests,
                icon: '🎟️',
                fullMessage: `New to the game, so he goes to a draw: ${requests} so far`,
            };
        }

        return {
            isEligible: true,
            reason: 'Free Agent',
            icon: '✅',
            fullMessage: 'Free Agent',
        };
    } catch (error) {
        console.error('Error checking player eligibility:', error);
        return {
            isEligible: false,
            reason: 'Error',
            icon: '❌',
        };
    }
}
