// @vitest-environment happy-dom

/* Location: app/admin/components/sections/transfers-section.test.tsx */

import { render, screen } from '@testing-library/react';
import { createRoutesStub } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { GameWeekData } from '../../../_shared/lib/fpl/fpl-types';
import type { DivisionSheetData } from '../../../_shared/types/league-types';
import type { ProcessedTransfer, TransferAdminOverviewData, TransferValidationResult } from '../../../transfers';
import {
    MGR1,
    MGR2,
    MGR2_MID1,
    makePlayer,
    makeTransfer,
    PLAYER_MID1,
} from '../../../transfers/lib/validators/fixtures';
import type { AdminDataContext } from '../../types/admin-orchestrator-types';
import { TransfersSection } from './transfers-section';

/**
 * Admin's transfer review, per gameweek. Each gameweek's header counts the rows by what the
 * app recommends, so New Player requests waiting for the draw get a count of their own.
 */

type Recommendation = TransferValidationResult['recommendation'];

const GAMEWEEK = {
    fplEvent: { id: 5, name: 'Gameweek 5', deadline_time: '2999-01-01T11:00:00Z', finished: false },
    start: new Date('2998-12-25T11:00:00Z'),
    end: new Date('2999-01-01T11:00:00Z'),
} as unknown as GameWeekData;

const NEW_MID = makePlayer({ id: 40, code: 400, web_name: 'NewSigning', position: 'mid', team_code: 30 });

const DIVISION = { id: 'premierLeague', label: 'Premier League' } as DivisionSheetData;

/** A row as the transfers domain hands it to admin, with the recommendation it worked out. */
const row = (transfer: ProcessedTransfer, recommendation: Recommendation) => ({
    transfer,
    recommendation,
    validation: {
        transferId: transfer.id,
        isValid: recommendation !== 'REJECT',
        recommendation,
        ruleResults: [],
        summary: '',
    } as unknown as TransferValidationResult,
});

function renderAdmin(rows: ReturnType<typeof row>[]) {
    const data = {
        divisionId: 'premierLeague',
        transfers: rows,
        divisionRosters: {},
        validationContext: { fplPlayersByCode: {} },
    } as unknown as TransferAdminOverviewData;
    const sharedContext = {
        fplData: { events: [GAMEWEEK] },
        sheetData: { managers: [] },
    } as unknown as AdminDataContext;
    const Stub = createRoutesStub([
        {
            path: '/admin/transfers',
            Component: () => (
                <TransfersSection
                    divisions={[DIVISION]}
                    selectedDivision={DIVISION}
                    selectedGameweek={GAMEWEEK}
                    transfersData={{ premierLeague: data }}
                    teamsByCode={{}}
                    sharedContext={sharedContext}
                />
            ),
        },
    ]);
    render(<Stub initialEntries={['/admin/transfers']} />);
}

describe('the gameweek counts on admin transfer review', () => {
    it('counts New Player requests as pending draw, not under any other recommendation', async () => {
        renderAdmin([
            row(
                makeTransfer({
                    id: 'mine',
                    managerId: MGR1,
                    gameweekData: GAMEWEEK,
                    transferType: 'NEW_PLAYER',
                    playerIn: NEW_MID,
                    playerOut: PLAYER_MID1,
                }),
                'PENDING_DRAW',
            ),
            row(
                makeTransfer({
                    id: 'theirs',
                    managerId: MGR2,
                    gameweekData: GAMEWEEK,
                    transferType: 'NEW_PLAYER',
                    playerIn: NEW_MID,
                    playerOut: MGR2_MID1,
                }),
                'PENDING_DRAW',
            ),
        ]);

        expect(await screen.findByText('2 pending draw')).toBeDefined();
        expect(screen.getByText('0 approve')).toBeDefined();
        expect(screen.getByText('0 reject')).toBeDefined();
        expect(screen.getByText('0 need review')).toBeDefined();
    });
});
