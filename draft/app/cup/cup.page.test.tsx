// @vitest-environment happy-dom

/* Location: app/cup/cup.page.test.tsx */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createRoutesStub } from 'react-router';
import { describe, expect, it } from 'vitest';
import styles from './cup.module.css';
import { CupPage } from './cup.page';
import type { CupPageData } from './types/cup-page-types';

const FIXED_DATE = new Date('2026-08-01T00:00:00Z');

function makePageData(overrides: Partial<CupPageData> = {}): CupPageData {
    return {
        hasConfig: true,
        activeStage: 'league',
        stageTabs: [
            { stage: 'league', label: 'League Stage', gameweeks: [18, 21, 23], hasDraw: true },
            { stage: 'r16', label: 'Round of 16', gameweeks: [24, 25], hasDraw: false },
        ],
        leagueGameweeks: [18, 21, 23],
        activeLeagueGameweek: 21,
        round: { stage: 'league', leg: 1, gameweek: 21, playersRequired: 4, twoLegged: false },
        gameweek: 21,
        deadlinePassed: true,
        rows: [
            {
                manager: 'ann',
                userName: 'Ann',
                teamName: 'Ann',
                division: 'premierLeague',
                visibility: 'revealed',
                players: [101, 102],
                picks: [
                    { code: 101, name: 'Salah', points: 10 },
                    { code: 102, name: 'Saka', points: 5 },
                ],
                points: 15,
                isAutopick: false,
                rounds: [
                    {
                        gameweek: 18,
                        visibility: 'revealed',
                        points: 12,
                        picks: [{ code: 103, name: 'Enzo', points: 12 }],
                        isAutopick: true,
                    },
                    {
                        gameweek: 21,
                        visibility: 'revealed',
                        points: 15,
                        picks: [
                            { code: 101, name: 'Salah', points: 10 },
                            { code: 102, name: 'Saka', points: 5 },
                        ],
                        isAutopick: false,
                    },
                    {
                        gameweek: 23,
                        visibility: 'submitted_hidden',
                        points: null,
                        picks: null,
                        isAutopick: false,
                    },
                ],
            },
        ],
        standings: [{ manager: 'ann', points: 27, autopickCount: 1, disqualified: false, rank: 1 }],
        leagueTables: [],
        qualifiers: [],
        bracket: [],
        selectedGameweek: 21,
        gameweekOptions: [{ gameweek: 21, label: 'League Stage · GW21' }],
        stageMatchups: [],
        userTeams: [
            {
                userId: 'ann',
                userName: 'Ann',
                teamName: 'Ann',
                divisionId: 'premierLeague',
                lastUpdated: FIXED_DATE,
            },
        ],
        selectedUserId: 'ann',
        ...overrides,
    };
}

describe('CupPage', () => {
    it('renders persistent league view with all GW columns, stage tabs, no GW dropdown, and expands per-GW picks on click', async () => {
        const Stub = createRoutesStub([{ path: '/cup', loader: () => makePageData(), Component: CupPage }]);
        render(<Stub initialEntries={['/cup']} />);

        await waitFor(() => {
            expect(screen.getByRole('tab', { name: 'League Stage' })).toBeDefined();
            expect(screen.getByRole('tab', { name: 'Round of 16' })).toBeDefined();
            expect(screen.queryByLabelText('Round')).toBeNull();
            expect(screen.getByRole('link', { name: 'Submit my team' }).getAttribute('href')).toBe('/cup/submit');
            expect(screen.getByText('GW18')).toBeDefined();
            expect(screen.getByText('GW21')).toBeDefined();
            expect(screen.getByText('GW23')).toBeDefined();
            expect(screen.getByText('Tot')).toBeDefined();
            // No duplicate subtitle when teamName === userName
            const rowButton = screen.getByRole('button', { name: /Ann/ });
            expect(within(rowButton).getAllByText('Ann')).toHaveLength(1);
            // Picks are collapsed by default
            expect(screen.queryByText('Salah')).toBeNull();
        });

        // Click manager row to expand all league gameweeks
        fireEvent.click(screen.getByRole('button', { name: /Ann/ }));

        await waitFor(() => {
            expect(screen.getByText('Enzo')).toBeDefined();
            expect(screen.getByText('Salah')).toBeDefined();
            expect(screen.getByText('Saka')).toBeDefined();
            // Auto-generated badge appears only once (for GW18, not GW21)
            expect(screen.getAllByText('Auto-generated')).toHaveLength(1);
            expect(screen.getByText(/Submitted · hidden until deadline/i)).toBeDefined();
        });
    });

    it('renders generated league tables without Overall column and supports Show all GW picks toggle', async () => {
        const data = makePageData({
            qualifiers: [{ manager: 'ann', userName: 'Ann', rank: 1 }],
            leagueTables: [
                {
                    name: 'League A',
                    entries: [
                        {
                            manager: 'ann',
                            userName: 'Ann',
                            teamName: 'Ann',
                            points: 27,
                            gameweekPoints: 15,
                            picks: [
                                { code: 101, name: 'Salah', points: 10 },
                                { code: 102, name: 'Saka', points: 5 },
                            ],
                            rank: 1,
                            disqualified: false,
                            visibility: 'revealed',
                            isAutopick: false,
                            rounds: [
                                {
                                    gameweek: 18,
                                    visibility: 'revealed',
                                    points: 12,
                                    picks: [{ code: 103, name: 'Enzo', points: 12 }],
                                    isAutopick: true,
                                },
                                {
                                    gameweek: 21,
                                    visibility: 'revealed',
                                    points: 15,
                                    picks: [
                                        { code: 101, name: 'Salah', points: 10 },
                                        { code: 102, name: 'Saka', points: 5 },
                                    ],
                                    isAutopick: false,
                                },
                                {
                                    gameweek: 23,
                                    visibility: 'not_submitted',
                                    points: null,
                                    picks: null,
                                    isAutopick: false,
                                },
                            ],
                        },
                    ],
                },
            ],
        });

        const Stub = createRoutesStub([{ path: '/cup', loader: () => data, Component: CupPage }]);
        render(<Stub initialEntries={['/cup']} />);

        await waitFor(() => {
            expect(screen.getByText('League A')).toBeDefined();
            expect(screen.queryByText('Overall')).toBeNull();
            expect(screen.queryByText(/Qualifiers/i)).toBeNull();
            expect(screen.getByText('You')).toBeDefined();
            expect(screen.queryByText('Salah')).toBeNull();
        });

        fireEvent.click(screen.getByRole('button', { name: 'Show all GW21 picks' }));

        await waitFor(() => {
            expect(screen.getByText('Salah')).toBeDefined();
            expect(screen.getByText('Saka')).toBeDefined();
            expect(screen.queryByText('Enzo')).toBeNull();
            expect(screen.queryByText('Auto-generated')).toBeNull();
        });
    });

    it('keeps away picks pinned to the away column and renders Auto-generated badge in knockout matchups', async () => {
        const data = makePageData({
            activeStage: 'r16',
            round: { stage: 'r16', leg: 1, gameweek: 24, playersRequired: 4, twoLegged: true },
            gameweek: 24,
            selectedGameweek: 24,
            stageMatchups: [
                {
                    tie: 0,
                    home: {
                        manager: 'ann',
                        name: 'Ann',
                        points: null,
                        aggregate: null,
                        picks: null,
                        isAutopick: false,
                    },
                    away: {
                        manager: 'bob',
                        name: 'Bob',
                        points: 12,
                        aggregate: null,
                        picks: [{ code: 201, name: 'Palmer', points: 12 }],
                        isAutopick: true,
                    },
                    winner: null,
                },
            ],
        });

        const Stub = createRoutesStub([{ path: '/cup', loader: () => data, Component: CupPage }]);
        render(<Stub initialEntries={['/cup?stage=r16']} />);

        await waitFor(() => {
            const pickItem = screen.getByText('#1 Palmer (12)');
            const list = pickItem.closest('ul');
            expect(list?.className).toContain(styles.away);
            expect(list?.className).not.toContain(styles.home);
            expect(list?.parentElement?.className).toContain(styles.away);
            expect(list?.parentElement?.className).not.toContain(styles.home);
            expect(screen.getByText('Auto-generated')).toBeDefined();
        });
    });
});
