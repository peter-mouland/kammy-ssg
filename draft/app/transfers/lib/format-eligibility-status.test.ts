/* Location: app/transfers/lib/format-eligibility-status.test.ts */

import { describe, expect, it } from 'vitest';
import { formatEligibilityStatus } from './format-eligibility-status';

/**
 * How a rule result reads in the player list's Status column. New-player rules are recognised
 * by rule and reason, not wording, so rewording a message never changes what the list shows.
 */

const base = { managerId: 'nick', managers: [] };

describe('new-player rules in the Status column', () => {
    it.each([
        ['newPlayerType', 'drawOnly', 'Draw only', 'blocking'],
        ['newPlayerType', 'notNew', 'Not new', 'blocking'],
        ['newPlayerType', 'alreadyEntered', 'Requested', 'blocking'],
        ['teamCountLimit', 'drawClubLimit', 'Max 2 per club', 'warning'],
    ] as const)('%s / %s shows "%s" whatever the message says', (ruleId, reason, text, severity) => {
        const status = formatEligibilityStatus({
            ...base,
            message: 'Any wording at all',
            ruleId,
            severity,
            details: { reason },
        });

        expect(status).toMatchObject({ text, severity, fullMessage: 'Any wording at all' });
    });
});
