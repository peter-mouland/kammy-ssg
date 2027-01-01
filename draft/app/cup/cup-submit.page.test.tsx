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
        hasExistingSubmission: gameweek === 1 && userId === 'ann',
        usedPlayersByGameweek: gameweek === 2 && userId === 'ann' ? { 101: 1 } : {},
        submissionOpen: true,
        deadlinePassed: false,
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
        allPlayers: [],
        ...overrides,
    };
}

describe('CupSubmitPage', () => {
    it('starts with an empty selection even when a submission is already logged, and clears unsaved picks on round/manager switch', async () => {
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
            expect(screen.getByText('Selected 0 / 4')).toBeDefined();
        });
        expect(screen.getByText(/team is already logged for this round/i)).toBeDefined();

        // Pick a player, then switch round -> clears unsaved selection.
        fireEvent.click(screen.getByRole('button', { name: /Salah/ }));
        expect(screen.getByText('Selected 1 / 4')).toBeDefined();

        fireEvent.change(screen.getByLabelText('Round'), { target: { value: '2' } });
        await waitFor(() => {
            expect(screen.getByText('Selected 0 / 4')).toBeDefined();
        });

        // Pick a player on GW2, then switch manager -> clears unsaved selection and hides other manager's picks.
        fireEvent.click(screen.getByRole('button', { name: /Saka/ }));
        expect(screen.getByText('Selected 1 / 4')).toBeDefined();

        const selects = screen.getAllByRole('combobox');
        const managerSelect = selects.find((el) => (el as HTMLSelectElement).value === 'ann');
        expect(managerSelect).toBeDefined();
        fireEvent.change(managerSelect as HTMLSelectElement, { target: { value: 'bob' } });

        await waitFor(() => {
            expect(screen.getByText('Selected 0 / 4')).toBeDefined();
        });
    });

    it('clears selected players after each successful submit and preserves them on a validation error', async () => {
        let submitCount = 0;
        const squad4 = [
            { code: 101, name: 'Salah', position: 'wa' as const, isSub: false, isPending: false },
            { code: 102, name: 'Saka', position: 'wa' as const, isSub: false, isPending: false },
            { code: 103, name: 'Raya', position: 'gk' as const, isSub: false, isPending: false },
            { code: 104, name: 'Gabriel', position: 'cb' as const, isSub: false, isPending: false },
        ];

        const Stub = createRoutesStub([
            {
                path: '/cup/submit',
                loader: () =>
                    makeData(1, 'ann', {
                        squad: squad4,
                        hasExistingSubmission: submitCount > 0,
                        usedPlayersByGameweek: {},
                    }),
                action: () => {
                    submitCount += 1;
                    if (submitCount === 2) {
                        return { success: false, error: 'Simulated server error.' };
                    }
                    return {
                        success: true,
                        message: 'Cup team submitted. Picks stay hidden until the deadline.',
                        submissionId: `sub-${submitCount}`,
                    };
                },
                Component: CupSubmitPage,
            },
        ]);

        render(<Stub initialEntries={['/cup/submit?gameweek=1']} />);
        await waitFor(() => {
            expect(screen.getByText('Selected 0 / 4')).toBeDefined();
        });

        // 1st submit succeeds -> picker resets cleanly to 0 / 4 so previous picks are not shown.
        for (const name of ['Salah', 'Saka', 'Raya', 'Gabriel']) {
            fireEvent.click(screen.getByRole('button', { name: new RegExp(name) }));
        }
        expect(screen.getByText('Selected 4 / 4')).toBeDefined();
        fireEvent.click(screen.getByRole('button', { name: 'Submit team' }));

        await waitFor(() => {
            expect(screen.getByText(/picks stay hidden until the deadline/i)).toBeDefined();
            expect(screen.getByText('Selected 0 / 4')).toBeDefined();
        });

        // 2nd submit fails validation -> current selection stays intact so the manager can fix it.
        for (const name of ['Gabriel', 'Raya', 'Saka', 'Salah']) {
            fireEvent.click(screen.getByRole('button', { name: new RegExp(name) }));
        }
        expect(screen.getByText('Selected 4 / 4')).toBeDefined();
        fireEvent.click(screen.getByRole('button', { name: 'Submit team' }));

        await waitFor(() => {
            expect(screen.getByText('Simulated server error.')).toBeDefined();
        });
        expect(screen.getByText('Selected 4 / 4')).toBeDefined();

        // 3rd submit succeeds -> resets cleanly to 0 / 4 again.
        fireEvent.click(screen.getByRole('button', { name: 'Submit team' }));
        await waitFor(() => {
            expect(screen.getByText('Selected 0 / 4')).toBeDefined();
        });
    });

    it('displays projected squad notice and pending badge (with leaving player name when replacing someone)', async () => {
        const Stub = createRoutesStub([
            {
                path: '/cup/submit',
                loader: () =>
                    makeData(2, 'ann', {
                        squadGameweek: 1,
                        hasPendingTransfers: true,
                        hasExistingSubmission: false,
                        usedPlayersByGameweek: {},
                        squad: [
                            { code: 101, name: 'Salah', position: 'wa', isSub: false, isPending: false },
                            {
                                code: 205,
                                name: 'Palmer',
                                position: 'wa',
                                isSub: false,
                                isPending: true,
                                replacingPlayerName: 'Watkins',
                            },
                            { code: 206, name: 'Returnee', position: 'mid', isSub: false, isPending: true },
                        ],
                        allPlayers: [
                            { code: 101, name: 'Salah', position: 'wa', teamCode: 14, clubShortName: 'LIV' },
                            { code: 205, name: 'Palmer', position: 'wa', teamCode: 8, clubShortName: 'CHE' },
                        ],
                    }),
                Component: CupSubmitPage,
            },
        ]);

        render(<Stub initialEntries={['/cup/submit?gameweek=2']} />);

        await waitFor(() => {
            expect(screen.getByText(/projected squad including pending transfers/i)).toBeDefined();
        });
        expect(screen.getByText('pending · replaces Watkins')).toBeDefined();
        expect(screen.getByText('pending')).toBeDefined();

        // Also verified on the All Players tab (via toCatalogRow).
        fireEvent.click(screen.getByRole('tab', { name: /All Players/ }));
        expect(screen.getByText('pending · replaces Watkins')).toBeDefined();
    });

    it('renders stage fixture headers with Done on completed legs, per-player fixtures, blank/DGW, disabled Used GW row, and tray removal', async () => {
        const Stub = createRoutesStub([
            {
                path: '/cup/submit',
                loader: () =>
                    makeData(2, 'ann', {
                        hasExistingSubmission: false,
                        stageFixturesByTeamCode: {
                            14: [
                                { gameweek: 1, fixtures: [{ opponent: 'CHE', isHome: true, difficulty: 3 }] },
                                {
                                    gameweek: 2,
                                    fixtures: [
                                        { opponent: 'ARS', isHome: false, difficulty: 5 },
                                        { opponent: 'EVE', isHome: true, difficulty: 2 },
                                    ],
                                },
                                { gameweek: 3, fixtures: [] },
                            ],
                            3: [
                                { gameweek: 1, fixtures: [{ opponent: 'WOL', isHome: true, difficulty: 2 }] },
                                { gameweek: 2, fixtures: [{ opponent: 'LIV', isHome: true, difficulty: 4 }] },
                                { gameweek: 3, fixtures: [{ opponent: 'NFO', isHome: false, difficulty: 2 }] },
                            ],
                        },
                    }),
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
        // Per-player fixtures: uppercase club codes with compact (H)/(A) venue tags, completed tooltip, DGW, blank GW3
        expect(screen.getByTitle('GW1: CHE at home, difficulty 3 (completed)')).toBeDefined();
        expect(screen.getByText('CHE(H)')).toBeDefined();
        expect(screen.getByText('ARS(A)')).toBeDefined();
        expect(screen.getByTitle('GW2: EVE at home, difficulty 2')).toBeDefined();
        expect(screen.getByText('EVE(H)')).toBeDefined();
        expect(screen.getByTitle('No game in GW3')).toBeDefined();
        expect(screen.getByTitle('GW2: LIV at home, difficulty 4')).toBeDefined();
        expect(screen.getByText('NFO(A)')).toBeDefined();
        // Used in earlier gameweek lock badge AND row is disabled
        expect(screen.getByText('Used GW1')).toBeDefined();
        expect((screen.getByRole('button', { name: /Salah/ }) as HTMLButtonElement).disabled).toBe(true);
        // Picking and removing from the selected team tray updates counter
        fireEvent.click(screen.getByRole('button', { name: /Saka/ }));
        expect(screen.getByText('Selected 1 / 4')).toBeDefined();
        fireEvent.click(screen.getByRole('button', { name: 'Remove Saka' }));
        expect(screen.getByText('Selected 0 / 4')).toBeDefined();
    });

    it('distinguishes past-deadline rounds from upcoming rounds, disables rows, and hides tray when squad and catalog are empty', async () => {
        const PastDeadlineStub = createRoutesStub([
            {
                path: '/cup/submit',
                loader: () =>
                    makeData(1, 'ann', { submissionOpen: false, deadlinePassed: true, hasExistingSubmission: true }),
                Component: CupSubmitPage,
            },
        ]);

        const { unmount: unmountPast } = render(<PastDeadlineStub initialEntries={['/cup/submit?gameweek=1']} />);
        await waitFor(() => {
            expect(screen.getByText('Selected 0 / 4')).toBeDefined();
        });
        expect(screen.getByText(/deadline for this round has passed/i)).toBeDefined();
        expect((screen.getByRole('button', { name: /Saka/ }) as HTMLButtonElement).disabled).toBe(true);
        unmountPast();

        const UndrawnKnockoutStub = createRoutesStub([
            {
                path: '/cup/submit',
                loader: () =>
                    makeData(24, 'ann', {
                        round: { stage: 'r16', leg: 1, gameweek: 24, playersRequired: 4, twoLegged: true },
                        submissionOpen: false,
                        deadlinePassed: false,
                        submissionClosedReason: 'stage_not_open',
                        hasExistingSubmission: false,
                    }),
                Component: CupSubmitPage,
            },
        ]);

        const { unmount: unmountUndrawn } = render(
            <UndrawnKnockoutStub initialEntries={['/cup/submit?gameweek=24']} />,
        );
        await waitFor(() => {
            expect(screen.getByText(/submissions for round of 16 open once the draw has been made/i)).toBeDefined();
        });
        expect(screen.queryByText(/deadline for this round has passed/i)).toBeNull();
        expect((screen.getByRole('button', { name: /Saka/ }) as HTMLButtonElement).disabled).toBe(true);
        unmountUndrawn();

        const NotInDrawStub = createRoutesStub([
            {
                path: '/cup/submit',
                loader: () =>
                    makeData(24, 'bob', {
                        round: { stage: 'r16', leg: 1, gameweek: 24, playersRequired: 4, twoLegged: true },
                        submissionOpen: false,
                        deadlinePassed: false,
                        submissionClosedReason: 'not_in_draw',
                        hasExistingSubmission: false,
                    }),
                Component: CupSubmitPage,
            },
        ]);

        const { unmount: unmountNotInDraw } = render(<NotInDrawStub initialEntries={['/cup/submit?gameweek=24']} />);
        await waitFor(() => {
            expect(screen.getByText(/you are not in the round of 16 draw/i)).toBeDefined();
        });
        expect((screen.getByRole('button', { name: /Saka/ }) as HTMLButtonElement).disabled).toBe(true);
        unmountNotInDraw();

        const EmptyStub = createRoutesStub([
            {
                path: '/cup/submit',
                loader: () =>
                    makeData(1, 'ann', {
                        squad: [],
                        allPlayers: [],
                        hasExistingSubmission: false,
                        usedPlayersByGameweek: {},
                    }),
                Component: CupSubmitPage,
            },
        ]);
        render(<EmptyStub initialEntries={['/cup/submit?gameweek=1']} />);
        await waitFor(() => {
            expect(screen.getByText(/no squad is available for your division yet/i)).toBeDefined();
        });
        expect(screen.queryByRole('button', { name: 'Submit team' })).toBeNull();
    });

    it('lets managers search and filter All Players, pick an out-of-squad player with amber warning, and defaults to All Players when squad is empty', async () => {
        const catalog = [
            { code: 101, name: 'Salah', position: 'wa' as const, teamCode: 14, clubShortName: 'LIV' },
            { code: 102, name: 'Saka', position: 'wa' as const, teamCode: 3, clubShortName: 'ARS' },
            { code: 205, name: 'Palmer', position: 'wa' as const, teamCode: 8, clubShortName: 'CHE' },
            { code: 301, name: 'Raya', position: 'gk' as const, teamCode: 3, clubShortName: 'ARS' },
        ];

        const Stub = createRoutesStub([
            {
                path: '/cup/submit',
                loader: () =>
                    makeData(2, 'ann', {
                        hasExistingSubmission: false,
                        usedPlayersByGameweek: { 101: 1 },
                        allPlayers: catalog,
                    }),
                Component: CupSubmitPage,
            },
        ]);

        const { unmount } = render(<Stub initialEntries={['/cup/submit?gameweek=2']} />);
        await waitFor(() => {
            expect(screen.getByRole('tab', { name: 'All Players (4)' })).toBeDefined();
        });

        fireEvent.click(screen.getByRole('tab', { name: 'All Players (4)' }));
        expect(screen.getAllByText('in squad')).toHaveLength(2);
        // Used GW1 player remains disabled in All Players tab
        expect((screen.getByRole('button', { name: /Salah/ }) as HTMLButtonElement).disabled).toBe(true);

        // Filter by club ARS + position GK -> only Raya matches
        fireEvent.change(screen.getByLabelText('Filter by club'), { target: { value: 'ARS' } });
        fireEvent.change(screen.getByLabelText('Filter by position'), { target: { value: 'gk' } });
        expect(screen.getByRole('button', { name: /Raya/ })).toBeDefined();
        expect(screen.queryByRole('button', { name: /Palmer/ })).toBeNull();

        // Clear filters and search for Palmer, then pick Palmer (out of squad)
        fireEvent.change(screen.getByLabelText('Filter by club'), { target: { value: '' } });
        fireEvent.change(screen.getByLabelText('Filter by position'), { target: { value: '' } });
        fireEvent.change(screen.getByLabelText('Search players'), { target: { value: 'palm' } });
        fireEvent.click(screen.getByRole('button', { name: /Palmer/ }));

        expect(screen.getByText('Selected 1 / 4')).toBeDefined();
        expect(screen.getByText(/1 selected player is not in your loaded squad/i)).toBeDefined();
        expect(screen.getAllByText('not in squad').length).toBeGreaterThanOrEqual(1);
        unmount();

        // When squad is empty but catalog exists, defaults straight to All Players tab.
        const FallbackStub = createRoutesStub([
            {
                path: '/cup/submit',
                loader: () =>
                    makeData(2, 'ann', {
                        squad: [],
                        hasExistingSubmission: false,
                        usedPlayersByGameweek: {},
                        allPlayers: catalog,
                    }),
                Component: CupSubmitPage,
            },
        ]);
        render(<FallbackStub initialEntries={['/cup/submit?gameweek=2']} />);
        await waitFor(() => {
            expect(screen.getByRole('tab', { name: 'All Players (4)' }).getAttribute('aria-selected')).toBe('true');
        });
        expect(screen.getByRole('button', { name: /Palmer/ })).toBeDefined();
    });

    it('supports accent-insensitive search and expands >50 catalog players', async () => {
        const manyPlayers = [
            { code: 500, name: 'Ødegaard', position: 'mid' as const, teamCode: 3, clubShortName: 'ARS' },
            ...Array.from({ length: 54 }, (_, i) => ({
                code: 600 + i,
                name: `Player ${String(i + 1).padStart(2, '0')}`,
                position: 'mid' as const,
                teamCode: 8,
                clubShortName: 'CHE',
            })),
        ];

        const Stub = createRoutesStub([
            {
                path: '/cup/submit',
                loader: () =>
                    makeData(2, 'ann', {
                        hasExistingSubmission: false,
                        usedPlayersByGameweek: {},
                        allPlayers: manyPlayers,
                    }),
                Component: CupSubmitPage,
            },
        ]);

        render(<Stub initialEntries={['/cup/submit?gameweek=2']} />);

        await waitFor(() => {
            expect(screen.getByRole('tab', { name: 'All Players (55)' })).toBeDefined();
        });

        fireEvent.click(screen.getByRole('tab', { name: 'All Players (55)' }));
        expect(screen.getByText('Showing 50 of 55 players')).toBeDefined();
        fireEvent.click(screen.getByRole('button', { name: 'Show all 55 players' }));
        expect(screen.queryByText('Showing 50 of 55 players')).toBeNull();

        // Accent-insensitive search ("odegaard" finds "Ødegaard")
        fireEvent.change(screen.getByLabelText('Search players'), { target: { value: 'odegaard' } });
        expect(screen.getByRole('button', { name: /Ødegaard/ })).toBeDefined();
        expect(screen.queryByRole('button', { name: /Player 01/ })).toBeNull();
    });
});
