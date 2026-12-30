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
        bracket: [],
        selectedGameweek: 21,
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
            expect(screen.getByRole('tabpanel')).toBeDefined();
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

    it('renders generated league tables without Overall or Qualifiers, supports Show all GW picks toggle without duplicating expanded picks', async () => {
        const data = makePageData({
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
            expect(screen.getAllByText('Salah')).toHaveLength(1);
            expect(screen.getByText('Saka')).toBeDefined();
            expect(screen.queryByText('Enzo')).toBeNull();
            expect(screen.queryByText('Auto-generated')).toBeNull();
        });

        // Expanding a row while Show all GW21 picks is active must not render duplicate picks.
        fireEvent.click(screen.getByRole('button', { name: /Ann/ }));
        await waitFor(() => {
            expect(screen.getAllByText('Salah')).toHaveLength(1);
            expect(screen.getByText('Enzo')).toBeDefined();
        });
    });

    it('hides the Show all picks toggle before any league gameweek is revealed', async () => {
        const data = makePageData({
            activeLeagueGameweek: 18,
            rows: [
                {
                    manager: 'ann',
                    userName: 'Ann',
                    teamName: 'Ann',
                    division: 'premierLeague',
                    visibility: 'submitted_hidden',
                    players: null,
                    picks: null,
                    points: null,
                    isAutopick: false,
                    rounds: [
                        { gameweek: 18, visibility: 'submitted_hidden', points: null, picks: null, isAutopick: false },
                        { gameweek: 21, visibility: 'not_submitted', points: null, picks: null, isAutopick: false },
                    ],
                },
            ],
        });

        const Stub = createRoutesStub([{ path: '/cup', loader: () => data, Component: CupPage }]);
        render(<Stub initialEntries={['/cup']} />);

        await waitFor(() => {
            expect(screen.getByText('All Managers')).toBeDefined();
            expect(screen.queryByRole('button', { name: /Show all GW/i })).toBeNull();
            expect(screen.getByText('Submitted, hidden until deadline')).toBeDefined();
        });
    });

    it('switches stage tabs and renders undrawn pending knockout tabs with active styling (not pending gray)', async () => {
        const Stub = createRoutesStub([
            {
                path: '/cup',
                loader: ({ request }) => {
                    const url = new URL(request.url);
                    if (url.searchParams.get('stage') === 'r16') {
                        return makePageData({
                            activeStage: 'r16',
                            round: { stage: 'r16', leg: 1, gameweek: 24, playersRequired: 4, twoLegged: true },
                            gameweek: 24,
                            selectedGameweek: 24,
                            stageMatchups: [],
                        });
                    }
                    return makePageData();
                },
                Component: CupPage,
            },
        ]);
        render(<Stub initialEntries={['/cup']} />);

        await waitFor(() => expect(screen.getByRole('tab', { name: 'Round of 16' })).toBeDefined());
        fireEvent.click(screen.getByRole('tab', { name: 'Round of 16' }));

        await waitFor(() => {
            const r16Tab = screen.getByRole('tab', { name: 'Round of 16' });
            expect(r16Tab.getAttribute('aria-selected')).toBe('true');
            expect(r16Tab.className).toContain(styles.stageTabActive);
            expect(r16Tab.className).not.toContain(styles.stageTabPending);
            expect(screen.getByText(/The Round of 16 draw hasn't been generated yet/i)).toBeDefined();
            // Two-legged knockouts show both legs on one card, so no Leg 1 / Leg 2 switcher is needed.
            expect(screen.queryByRole('button', { name: /Leg 1/ })).toBeNull();
        });
    });

    it('labels multi-gameweek Play-off switcher buttons by GW (not Leg 1 / Leg 2)', async () => {
        const Stub = createRoutesStub([
            {
                path: '/cup',
                loader: ({ request }) => {
                    const gw = Number(new URL(request.url).searchParams.get('gameweek') ?? 26);
                    return makePageData({
                        activeStage: 'playoff',
                        stageTabs: [
                            { stage: 'league', label: 'League Stage', gameweeks: [18, 21, 23], hasDraw: true },
                            { stage: 'playoff', label: 'Play-off', gameweeks: [26, 29], hasDraw: true },
                        ],
                        round: { stage: 'playoff', leg: 1, gameweek: gw, playersRequired: 4, twoLegged: false },
                        gameweek: gw,
                        selectedGameweek: gw,
                        stageMatchups: [],
                    });
                },
                Component: CupPage,
            },
        ]);
        render(<Stub initialEntries={['/cup?stage=playoff']} />);

        await waitFor(() => {
            expect(screen.getByRole('navigation', { name: 'Select gameweek' })).toBeDefined();
            expect(screen.getByRole('button', { name: 'GW26' }).getAttribute('aria-pressed')).toBe('true');
            expect(screen.getByRole('button', { name: 'GW29' }).getAttribute('aria-pressed')).toBe('false');
            expect(screen.queryByRole('button', { name: /Leg 1/ })).toBeNull();
        });

        fireEvent.click(screen.getByRole('button', { name: 'GW29' }));
        await waitFor(() => {
            expect(screen.getByRole('button', { name: 'GW29' }).getAttribute('aria-pressed')).toBe('true');
        });
    });

    it('renders two-legged knockout ties on collapsible cards with Leg 1, Leg 2, and Agg, expanding both legs on click', async () => {
        const data = makePageData({
            activeStage: 'r16',
            stageTabs: [
                { stage: 'league', label: 'League Stage', gameweeks: [18, 21, 23], hasDraw: true },
                { stage: 'r16', label: 'Round of 16', gameweeks: [24, 25], hasDraw: true },
            ],
            round: { stage: 'r16', leg: 1, gameweek: 24, playersRequired: 4, twoLegged: true },
            gameweek: 24,
            selectedGameweek: 24,
            stageMatchups: [
                {
                    tie: 0,
                    twoLegged: true,
                    gameweeks: [24, 25],
                    home: {
                        manager: 'ann',
                        name: 'Ann',
                        points: 18,
                        aggregate: 30,
                        picks: [{ code: 101, name: 'Salah', points: 18 }],
                        isAutopick: false,
                        legs: [
                            {
                                gameweek: 24,
                                visibility: 'revealed',
                                points: 18,
                                picks: [{ code: 101, name: 'Salah', points: 18 }],
                                isAutopick: false,
                            },
                            {
                                gameweek: 25,
                                visibility: 'revealed',
                                points: 12,
                                picks: [{ code: 102, name: 'Saka', points: 12 }],
                                isAutopick: false,
                            },
                        ],
                    },
                    away: {
                        manager: 'bob',
                        name: 'Bob',
                        points: 14,
                        aggregate: 15,
                        picks: [{ code: 201, name: 'Palmer', points: 14 }],
                        isAutopick: true,
                        legs: [
                            {
                                gameweek: 24,
                                visibility: 'revealed',
                                points: 14,
                                picks: [{ code: 201, name: 'Palmer', points: 14 }],
                                isAutopick: true,
                            },
                            {
                                gameweek: 25,
                                visibility: 'revealed',
                                points: 1,
                                picks: [{ code: 202, name: 'Foden', points: 1 }],
                                isAutopick: false,
                            },
                        ],
                    },
                    winner: 'ann',
                },
            ],
        });

        const Stub = createRoutesStub([{ path: '/cup', loader: () => data, Component: CupPage }]);
        render(<Stub initialEntries={['/cup?stage=r16']} />);

        const tieButton = await screen.findByRole('button', { name: /Ann.*Bob/ });
        await waitFor(() => {
            expect(screen.getByRole('heading', { name: 'Tie 1' })).toBeDefined();
            expect(screen.getByText('GW24')).toBeDefined();
            expect(screen.getByText('GW25')).toBeDefined();
            expect(screen.getByText('Agg')).toBeDefined();
            expect(screen.getByText('30')).toBeDefined();
            expect(screen.getByText('15')).toBeDefined();
            expect(screen.getByText('You')).toBeDefined();
            expect(within(tieButton).getByText('Ann').className).toContain(styles.tieSideWinner);
            expect(within(tieButton).getByText('Bob').className).not.toContain(styles.tieSideWinner);
            expect(screen.queryByRole('button', { name: /Leg 1/ })).toBeNull();
            // Picks are collapsed by default.
            expect(screen.queryByText('Salah')).toBeNull();
            expect(screen.queryByText('Palmer')).toBeNull();
        });

        expect(tieButton.getAttribute('aria-expanded')).toBe('false');

        fireEvent.click(tieButton);

        await waitFor(() => {
            expect(tieButton.getAttribute('aria-expanded')).toBe('true');
            expect(screen.getByText('Leg 1 · GW24')).toBeDefined();
            expect(screen.getByText('Leg 2 · GW25')).toBeDefined();
            expect(screen.getByText('Salah')).toBeDefined();
            expect(screen.getByText('Saka')).toBeDefined();
            expect(screen.getByText('Palmer')).toBeDefined();
            expect(screen.getByText('Foden')).toBeDefined();
            // Singular vs plural point formatting.
            expect(screen.getByText('1 pt')).toBeDefined();
            expect(screen.getByText('18 pts')).toBeDefined();
            // Auto-generated badge appears only once (Bob's Leg 1, not Leg 2 or Ann).
            expect(screen.getAllByText('Auto-generated')).toHaveLength(1);
        });

        // Clicking again collapses the tie card.
        fireEvent.click(tieButton);
        await waitFor(() => {
            expect(tieButton.getAttribute('aria-expanded')).toBe('false');
            expect(screen.queryByText('Salah')).toBeNull();
        });
    });

    it('renders single-leg Grand Final ties without an Agg column and expands single-leg picks', async () => {
        const data = makePageData({
            activeStage: 'final',
            stageTabs: [
                { stage: 'league', label: 'League Stage', gameweeks: [18, 21, 23], hasDraw: true },
                { stage: 'final', label: 'Grand Final', gameweeks: [33], hasDraw: true },
            ],
            round: { stage: 'final', leg: 1, gameweek: 33, playersRequired: 6, twoLegged: false },
            gameweek: 33,
            selectedGameweek: 33,
            stageMatchups: [
                {
                    tie: 0,
                    twoLegged: false,
                    gameweeks: [33],
                    home: {
                        manager: 'ann',
                        name: 'Ann',
                        points: 42,
                        aggregate: null,
                        picks: [{ code: 101, name: 'Salah', points: 42 }],
                        isAutopick: false,
                        legs: [
                            {
                                gameweek: 33,
                                visibility: 'revealed',
                                points: 42,
                                picks: [{ code: 101, name: 'Salah', points: 42 }],
                                isAutopick: false,
                            },
                        ],
                    },
                    away: {
                        manager: 'bob',
                        name: 'Bob',
                        points: null,
                        aggregate: null,
                        picks: null,
                        isAutopick: false,
                        legs: [
                            {
                                gameweek: 33,
                                visibility: 'submitted_hidden',
                                points: null,
                                picks: null,
                                isAutopick: false,
                            },
                        ],
                    },
                    winner: null,
                },
            ],
        });

        const Stub = createRoutesStub([{ path: '/cup', loader: () => data, Component: CupPage }]);
        render(<Stub initialEntries={['/cup?stage=final']} />);

        await waitFor(() => {
            expect(screen.getByRole('heading', { name: 'Grand Final' })).toBeDefined();
            expect(screen.getByText('GW33')).toBeDefined();
            expect(screen.queryByText('Agg')).toBeNull();
            expect(screen.queryByText('Salah')).toBeNull();
        });

        fireEvent.click(screen.getByRole('button', { name: /Ann.*Bob/ }));

        await waitFor(() => {
            expect(screen.getByText('Salah')).toBeDefined();
            expect(screen.getByText(/Submitted · hidden until deadline/i)).toBeDefined();
        });
    });

    it('shows running aggregate after Leg 1 while Leg 2 is open, skips BYE sides, and handles TBC ties', async () => {
        const data = makePageData({
            activeStage: 'r16',
            stageTabs: [
                { stage: 'league', label: 'League Stage', gameweeks: [18, 21, 23], hasDraw: true },
                { stage: 'r16', label: 'Round of 16', gameweeks: [24, 25], hasDraw: true },
            ],
            round: { stage: 'r16', leg: 1, gameweek: 24, playersRequired: 4, twoLegged: true },
            gameweek: 24,
            selectedGameweek: 24,
            stageMatchups: [
                {
                    tie: 0,
                    twoLegged: true,
                    gameweeks: [24, 25],
                    home: {
                        manager: 'ann',
                        name: 'Ann',
                        points: 18,
                        aggregate: null,
                        picks: [{ code: 101, name: 'Salah', points: 18 }],
                        isAutopick: false,
                        legs: [
                            {
                                gameweek: 24,
                                visibility: 'revealed',
                                points: 18,
                                picks: [{ code: 101, name: 'Salah', points: 18 }],
                                isAutopick: false,
                            },
                            {
                                gameweek: 25,
                                visibility: 'submitted_hidden',
                                points: null,
                                picks: null,
                                isAutopick: false,
                            },
                        ],
                    },
                    away: {
                        manager: null,
                        name: 'BYE',
                        points: null,
                        aggregate: null,
                        picks: null,
                        isAutopick: false,
                        legs: [
                            { gameweek: 24, visibility: 'not_submitted', points: null, picks: null, isAutopick: false },
                            { gameweek: 25, visibility: 'not_submitted', points: null, picks: null, isAutopick: false },
                        ],
                    },
                    winner: 'ann',
                },
                {
                    tie: 1,
                    twoLegged: true,
                    gameweeks: [24, 25],
                    home: {
                        manager: null,
                        name: 'BYE',
                        points: null,
                        aggregate: null,
                        picks: null,
                        isAutopick: false,
                        legs: [
                            { gameweek: 24, visibility: 'not_submitted', points: null, picks: null, isAutopick: false },
                            { gameweek: 25, visibility: 'not_submitted', points: null, picks: null, isAutopick: false },
                        ],
                    },
                    away: {
                        manager: null,
                        name: 'BYE',
                        points: null,
                        aggregate: null,
                        picks: null,
                        isAutopick: false,
                        legs: [
                            { gameweek: 24, visibility: 'not_submitted', points: null, picks: null, isAutopick: false },
                            { gameweek: 25, visibility: 'not_submitted', points: null, picks: null, isAutopick: false },
                        ],
                    },
                    winner: null,
                },
            ],
        });

        const Stub = createRoutesStub([{ path: '/cup', loader: () => data, Component: CupPage }]);
        render(<Stub initialEntries={['/cup?stage=r16']} />);

        await waitFor(() => {
            expect(screen.getByText('Round of 16 · GW24, GW25')).toBeDefined();
            // Running aggregate matches revealed Leg 1 score (18 appears in GW24 and Agg).
            expect(screen.getAllByText('18')).toHaveLength(2);
            expect(screen.getByText('Submitted, hidden until deadline')).toBeDefined();
        });

        fireEvent.click(screen.getByRole('button', { name: /Ann.*BYE/ }));

        await waitFor(() => {
            expect(screen.getByText('Salah')).toBeDefined();
            expect(screen.getByText(/Submitted · hidden until deadline/i)).toBeDefined();
            // BYE side must not render a "Not submitted" row in the expanded breakdown.
            expect(screen.queryByText('Not submitted')).toBeNull();
        });

        fireEvent.click(screen.getByRole('button', { name: /BYE.*BYE/ }));
        await waitFor(() => {
            expect(screen.getByText('Managers TBC')).toBeDefined();
        });
    });
});
