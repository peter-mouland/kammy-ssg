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
            {
                code: 101,
                name: 'Salah',
                position: 'wa',
                isSub: false,
                isPending: false,
                teamCode: 14,
                clubShortName: 'LIV',
            },
            {
                code: 102,
                name: 'Saka',
                position: 'wa',
                isSub: false,
                isPending: false,
                teamCode: 3,
                clubShortName: 'ARS',
            },
        ],
        squadGameweek: null,
        hasPendingTransfers: false,
        existingPlayers: gameweek === 1 && userId === 'ann' ? [101] : [],
        usedPlayers: gameweek === 2 && userId === 'ann' ? [101] : [],
        usedPlayersByGameweek: gameweek === 2 && userId === 'ann' ? { 101: 1 } : {},
        submissionOpen: true,
        deadline: '2099-01-01T11:00:00Z',
        selectedGameweek: gameweek,
        gameweekOptions: [
            { gameweek: 1, label: 'League Stage · GW1' },
            { gameweek: 2, label: 'League Stage · GW2' },
            { gameweek: 3, label: 'League Stage · GW3' },
        ],
        stageGameweeks: [
            { gameweek: 1, label: 'GW1', isCurrent: gameweek === 1, isCompleted: gameweek > 1 },
            { gameweek: 2, label: 'GW2', isCurrent: gameweek === 2, isCompleted: gameweek > 2 },
            { gameweek: 3, label: 'GW3', isCurrent: gameweek === 3, isCompleted: false },
        ],
        stageFixturesByTeamCode: {
            14: [
                { gameweek: 1, fixtures: [{ opponent: 'CHE', isHome: true, difficulty: 3 }] },
                { gameweek: 2, fixtures: [{ opponent: 'ARS', isHome: false, difficulty: 5 }] },
                { gameweek: 3, fixtures: [] },
            ],
            3: [
                { gameweek: 1, fixtures: [{ opponent: 'WOL', isHome: true, difficulty: 2 }] },
                { gameweek: 2, fixtures: [{ opponent: 'LIV', isHome: true, difficulty: 4 }] },
                { gameweek: 3, fixtures: [{ opponent: 'NFO', isHome: false, difficulty: 2 }] },
            ],
        },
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
                    return makeData(gw, 'ann', { existingPlayers: [], usedPlayers: [], usedPlayersByGameweek: {} });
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
                        usedPlayersByGameweek: {},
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
                        usedPlayersByGameweek: {},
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

    it('renders stage fixture headers with Done on completed legs, per-player fixtures, Used GW badge, and tray removal', async () => {
        const Stub = createRoutesStub([
            {
                path: '/cup/submit',
                loader: () => makeData(2, 'ann', { existingPlayers: [102] }),
                Component: CupSubmitPage,
            },
        ]);

        render(<Stub initialEntries={['/cup/submit?gameweek=2']} />);

        await waitFor(() => {
            expect(screen.getByText('GW1')).toBeDefined();
        });
        expect(screen.getByText('Done')).toBeDefined();
        expect(screen.getByText('GW2')).toBeDefined();
        expect(screen.getByText('GW3')).toBeDefined();
        // Per-player fixtures (home uppercase, away lowercase, completed tooltip)
        expect(screen.getByTitle('GW1: CHE at home, difficulty 3 (completed)')).toBeDefined();
        expect(screen.getByText('ars')).toBeDefined();
        expect(screen.getByTitle('GW2: LIV at home, difficulty 4')).toBeDefined();
        // Used in earlier gameweek lock badge
        expect(screen.getByText('Used GW1')).toBeDefined();
        // Removing from the selected team tray updates counter
        expect(screen.getByText('Selected 1 / 4')).toBeDefined();
        fireEvent.click(screen.getByRole('button', { name: 'Remove Saka' }));
        expect(screen.getByText('Selected 0 / 4')).toBeDefined();
    });
});
