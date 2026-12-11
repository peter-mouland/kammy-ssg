// @vitest-environment happy-dom

/* Location: app/transfers/transfers.page.test.tsx */

import { render, screen } from '@testing-library/react';
import { createRoutesStub } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { GameWeekData } from '../_shared/lib/fpl/fpl-types';
import { TransfersPageComp } from './transfers.page';
import type { TransfersPageData } from './types/transfer-form-types';

/**
 * The transfers hub. A transfer always counts towards the open (selection) gameweek, so a
 * journey can only be started from that week. Looking back at an earlier week's transfers is
 * still allowed, but it offers no way to start one.
 */

const gameweek = (id: number): GameWeekData =>
    ({
        fplEvent: { id, name: `Gameweek ${id}`, deadline_time: '2025-01-14T18:00:00Z', finished: false },
        start: new Date('2025-01-04T11:00:00Z'),
        end: new Date('2025-01-14T18:00:00Z'),
    }) as unknown as GameWeekData;

const OPEN_GAMEWEEK = 21;

const pageData = {
    divisions: [{ id: 'premierLeague', label: 'Premier League' }],
    selectedDivision: 'premierLeague',
    userTeams: [{ userId: 'nick', userName: 'Nick', teamName: 'Nick FC', divisionId: 'premierLeague' }],
    managers: [],
    selectedUser: 'nick',
    currentGameweek: OPEN_GAMEWEEK,
    currentGameweekData: gameweek(OPEN_GAMEWEEK),
    availableGameweeks: [19, 20, 21],
    transferDeadline: '14/01/2025 18:00',
    isBeforeDeadline: true,
    teamsByCode: {},
    fplPlayersByCode: {},
} as unknown as TransfersPageData;

function renderHub(viewing: number, url: string) {
    const Stub = createRoutesStub([
        {
            path: '/transfers',
            Component: () => (
                <TransfersPageComp {...pageData} selectedGameweek={viewing} selectedGameweekData={gameweek(viewing)} />
            ),
        },
    ]);
    render(<Stub initialEntries={[url]} />);
}

describe('starting a transfer journey', () => {
    it('is offered on the open gameweek', async () => {
        renderHub(OPEN_GAMEWEEK, '/transfers');

        expect(await screen.findByRole('button', { name: /Start with My Team/ })).toBeDefined();
        expect(screen.getByRole('button', { name: /Start with Player List/ })).toBeDefined();
    });

    it('is not offered on an earlier gameweek, and the banner says which week transfers are for', async () => {
        renderHub(19, '/transfers?gameweek=19');

        expect(await screen.findByText(/Viewing Gameweek 19: transfers can only be made for GW21/)).toBeDefined();
        expect(screen.queryByRole('button', { name: /Start with My Team/ })).toBeNull();
        expect(screen.queryByRole('button', { name: /Start with Player List/ })).toBeNull();
        expect(screen.getByRole('button', { name: 'Back to Current' })).toBeDefined();
    });
});
