// @vitest-environment happy-dom

/* Location: app/cup/cup-submit.page.test.tsx */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRoutesStub } from 'react-router';
import { describe, expect, it } from 'vitest';
import { CupSubmitPage } from './cup-submit.page';
import type { CupSubmitPageData } from './types/cup-page-types';

const FIXED_DATE = new Date('2026-08-01T00:00:00Z');

function makeData(gameweek: number, userId = 'ann', overrides: Partial<CupSubmitPageData> = {}): CupSubmitPageData {
    return {
        hasConfig: true,
        round: { stage: 'league', leg: 1, gameweek, playersRequired: 4, twoLegged: false },
        userTeams: [
            {
                userId: 'ann',
                userName: 'Ann',
                teamName: 'Ann FC',
                divisionId: 'premierLeague',
                lastUpdated: FIXED_DATE,
            },
            {
                userId: 'bob',
                userName: 'Bob',
                teamName: 'Bob FC',
                divisionId: 'premierLeague',
                lastUpdated: FIXED_DATE,
            },
        ],
        selectedUserId: userId,
        selectedUserName: userId === 'bob' ? 'Bob' : 'Ann',
        division: 'premierLeague',
        squad: [
            { code: 101, name: 'Salah', position: 'wa', isSub: false, isPending: false },
            { code: 102, name: 'Saka', position: 'wa', isSub: false, isPending: false },
        ],
        squadGameweek: null,
        hasPendingTransfers: false,
        existingPlayers: gameweek === 1 && userId === 'ann' ? [101] : [],
        usedPlayers: gameweek === 2 && userId === 'ann' ? [101] : [],
        submissionOpen: true,
        deadline: '2099-01-01T11:00:00Z',
        selectedGameweek: gameweek,
        gameweekOptions: [
            { gameweek: 1, label: 'League Stage · GW1' },
            { gameweek: 2, label: 'League Stage · GW2' },
            { gameweek: 3, label: 'League Stage · GW3' },
        ],
        fixtures: [],
        ...overrides,
    };
}

describe('CupSubmitPage', () => {
    it('resets selected players when switching to another round', async () => {
        const Stub = createRoutesStub([
            {
                path: '/cup/submit',
                loader: ({ request }) => {
                    const url = new URL(request.url);
                    const gw = Number.parseInt(url.searchParams.get('gameweek') ?? '1', 10);
                    return makeData(gw);
                },
                Component: CupSubmitPage,
            },
        ]);

        render(<Stub initialEntries={['/cup/submit?gameweek=1']} />);

        await waitFor(() => {
            expect(screen.getByText('Selected 1 / 4')).toBeDefined();
        });

        fireEvent.change(screen.getByLabelText('Round'), { target: { value: '2' } });

        await waitFor(() => {
            expect(screen.getByText('Selected 0 / 4')).toBeDefined();
        });
    });

    it('clears unsaved selections when switching between two rounds that both have no existing submission', async () => {
        const Stub = createRoutesStub([
            {
                path: '/cup/submit',
                loader: ({ request }) => {
                    const url = new URL(request.url);
                    const gw = Number.parseInt(url.searchParams.get('gameweek') ?? '2', 10);
                    return makeData(gw, 'ann', { existingPlayers: [], usedPlayers: [] });
                },
                Component: CupSubmitPage,
            },
        ]);

        render(<Stub initialEntries={['/cup/submit?gameweek=2']} />);

        await waitFor(() => {
            expect(screen.getByText('Selected 0 / 4')).toBeDefined();
        });

        fireEvent.click(screen.getByRole('button', { name: /Saka/ }));
        expect(screen.getByText('Selected 1 / 4')).toBeDefined();

        fireEvent.change(screen.getByLabelText('Round'), { target: { value: '3' } });

        await waitFor(() => {
            expect(screen.getByText('Selected 0 / 4')).toBeDefined();
        });
    });

    it('resets selected players when switching manager', async () => {
        const Stub = createRoutesStub([
            {
                path: '/cup/submit',
                loader: ({ request }) => {
                    const url = new URL(request.url);
                    const gw = Number.parseInt(url.searchParams.get('gameweek') ?? '1', 10);
                    const userId = url.searchParams.get('userId') ?? 'ann';
                    return makeData(gw, userId);
                },
                Component: CupSubmitPage,
            },
        ]);

        render(<Stub initialEntries={['/cup/submit?gameweek=1&userId=ann']} />);

        await waitFor(() => {
            expect(screen.getByText('Selected 1 / 4')).toBeDefined();
        });

        const selects = screen.getAllByRole('combobox');
        const managerSelect = selects.find((el) => (el as HTMLSelectElement).value === 'ann');
        expect(managerSelect).toBeDefined();
        fireEvent.change(managerSelect as HTMLSelectElement, { target: { value: 'bob' } });

        await waitFor(() => {
            expect(screen.getByText('Selected 0 / 4')).toBeDefined();
        });
    });

    it('displays projected squad notice and pending badge when pending transfers are included', async () => {
        const Stub = createRoutesStub([
            {
                path: '/cup/submit',
                loader: () =>
                    makeData(2, 'ann', {
                        squadGameweek: 1,
                        hasPendingTransfers: true,
                        existingPlayers: [],
                        usedPlayers: [],
                        squad: [
                            { code: 101, name: 'Salah', position: 'wa', isSub: false, isPending: false },
                            { code: 205, name: 'Palmer', position: 'wa', isSub: false, isPending: true },
                        ],
                    }),
                Component: CupSubmitPage,
            },
        ]);

        render(<Stub initialEntries={['/cup/submit?gameweek=2']} />);

        await waitFor(() => {
            expect(screen.getByText(/projected squad including pending transfers/i)).toBeDefined();
        });
        expect(screen.getByText('pending')).toBeDefined();
    });

    it('drops previously submitted picks removed by a pending transfer so the manager can pick a replacement', async () => {
        const Stub = createRoutesStub([
            {
                path: '/cup/submit',
                loader: () =>
                    makeData(2, 'ann', {
                        squadGameweek: 1,
                        hasPendingTransfers: true,
                        existingPlayers: [101, 102, 103, 104], // 104 was transferred out for 205
                        usedPlayers: [],
                        squad: [
                            { code: 101, name: 'Salah', position: 'wa', isSub: false, isPending: false },
                            { code: 102, name: 'Saka', position: 'wa', isSub: false, isPending: false },
                            { code: 103, name: 'Raya', position: 'gk', isSub: false, isPending: false },
                            { code: 205, name: 'Palmer', position: 'wa', isSub: false, isPending: true },
                        ],
                    }),
                Component: CupSubmitPage,
            },
        ]);

        render(<Stub initialEntries={['/cup/submit?gameweek=2']} />);

        await waitFor(() => {
            expect(screen.getByText('Selected 3 / 4')).toBeDefined();
        });
        expect(screen.getByText(/1 previously submitted player is no longer in your projected squad/i)).toBeDefined();
        expect((screen.getByRole('button', { name: 'Submit team' }) as HTMLButtonElement).disabled).toBe(true);

        fireEvent.click(screen.getByRole('button', { name: /Palmer/ }));
        expect(screen.getByText('Selected 4 / 4')).toBeDefined();
        expect((screen.getByRole('button', { name: 'Submit team' }) as HTMLButtonElement).disabled).toBe(false);
    });
});
