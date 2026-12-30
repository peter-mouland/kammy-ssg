// @vitest-environment happy-dom

/* Location: app/cup/cup-admin.page.test.tsx */

import { render, screen, waitFor } from '@testing-library/react';
import { createRoutesStub } from 'react-router';
import { describe, expect, it } from 'vitest';
import { CupAdminPage } from './cup-admin.page';
import type { CupAdminPageData } from './types/cup-page-types';

function makeAdminData(overrides: Partial<CupAdminPageData> = {}): CupAdminPageData {
    return {
        config: {
            season: '2526',
            league: [18, 21, 23],
            r16: [24, 25],
            qf: [27, 28],
            sf: [30, 32],
            final: 33,
        },
        qualifiers: [],
        bracket: [],
        gameweekOptions: [{ gameweek: 18, label: 'League Stage · GW18' }],
        leagues: [],
        managerCount: 24,
        pointsSummary: { playerCount: 458, latestGameweek: 18 },
        ...overrides,
    };
}

describe('CupAdminPage', () => {
    it('shows current player-gw-points coverage and the Refresh cup points button', async () => {
        const Stub = createRoutesStub([{ path: '/cup/admin', loader: () => makeAdminData(), Component: CupAdminPage }]);
        render(<Stub initialEntries={['/cup/admin']} />);

        await waitFor(() => {
            expect(screen.getByText(/458 players up to GW18/)).toBeDefined();
            const button = screen.getByRole('button', { name: 'Refresh cup points' });
            expect(button).toBeDefined();
            expect(button.closest('form')?.querySelector('input[name="actionType"]')?.getAttribute('value')).toBe(
                'refreshPoints',
            );
        });
    });

    it('shows an empty-sheet hint when player-gw-points has not been populated yet', async () => {
        const data = makeAdminData({ pointsSummary: { playerCount: 0, latestGameweek: null } });
        const Stub = createRoutesStub([{ path: '/cup/admin', loader: () => data, Component: CupAdminPage }]);
        render(<Stub initialEntries={['/cup/admin']} />);

        await waitFor(() => {
            expect(screen.getByText(/No player gameweek points are populated yet/i)).toBeDefined();
            expect(screen.getByRole('button', { name: 'Refresh cup points' })).toBeDefined();
        });
    });

    it('shows an error message instead of empty-sheet copy when reading player-gw-points failed', async () => {
        const data = makeAdminData({ pointsError: true, pointsSummary: { playerCount: 0, latestGameweek: null } });
        const Stub = createRoutesStub([{ path: '/cup/admin', loader: () => data, Component: CupAdminPage }]);
        render(<Stub initialEntries={['/cup/admin']} />);

        await waitFor(() => {
            expect(screen.getByText(/Couldn't read the player-gw-points sheet/i)).toBeDefined();
            expect(screen.queryByText(/No player gameweek points are populated yet/i)).toBeNull();
            expect(screen.getByRole('button', { name: 'Refresh cup points' })).toBeDefined();
        });
    });

    it('uses singular wording when the points sheet has 1 player', async () => {
        const data = makeAdminData({ pointsSummary: { playerCount: 1, latestGameweek: 18 } });
        const Stub = createRoutesStub([{ path: '/cup/admin', loader: () => data, Component: CupAdminPage }]);
        render(<Stub initialEntries={['/cup/admin']} />);

        await waitFor(() => {
            expect(screen.getByText(/1 player up to GW18/)).toBeDefined();
        });
    });
});
