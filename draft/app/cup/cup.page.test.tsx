// @vitest-environment happy-dom

/* Location: app/cup/cup.page.test.tsx */

import { render, screen, waitFor } from '@testing-library/react';
import { createRoutesStub } from 'react-router';
import { describe, expect, it } from 'vitest';
import styles from './cup.module.css';
import { CupPage } from './cup.page';
import type { CupPageData } from './types/cup-page-types';

const FIXED_DATE = new Date('2026-08-01T00:00:00Z');

function makePageData(overrides: Partial<CupPageData> = {}): CupPageData {
    return {
        hasConfig: true,
        round: { stage: 'league', leg: 1, gameweek: 21, playersRequired: 4, twoLegged: false },
        gameweek: 21,
        deadlinePassed: true,
        rows: [
            {
                manager: 'ann',
                userName: 'Ann',
                teamName: 'Ann FC',
                division: 'premierLeague',
                visibility: 'revealed',
                players: [101, 102],
                picks: [
                    { code: 101, name: 'Salah', points: 10 },
                    { code: 102, name: 'Saka', points: 5 },
                ],
                points: 15,
                isAutopick: false,
            },
        ],
        standings: [],
        leagueTables: [],
        qualifiers: [],
        bracket: [],
        selectedGameweek: 21,
        gameweekOptions: [{ gameweek: 21, label: 'League Stage · GW21' }],
        fixtures: [],
        stageMatchups: [],
        userTeams: [
            {
                userId: 'ann',
                userName: 'Ann',
                teamName: 'Ann FC',
                divisionId: 'premierLeague',
                lastUpdated: FIXED_DATE,
            },
        ],
        selectedUserId: 'ann',
        ...overrides,
    };
}

describe('CupPage', () => {
    it('renders revealed picks in the fallback overview table and omits Auto-generated for manual teams', async () => {
        const Stub = createRoutesStub([{ path: '/cup', loader: () => makePageData(), Component: CupPage }]);
        render(<Stub initialEntries={['/cup']} />);

        await waitFor(() => {
            expect(screen.getByText('15 pts')).toBeDefined();
            expect(screen.getByText('#1 Salah (10)')).toBeDefined();
            expect(screen.getByText('#2 Saka (5)')).toBeDefined();
            expect(screen.queryByText('Auto-generated')).toBeNull();
        });
    });

    it('shows an Auto-generated badge for autopicked teams in the fallback overview table', async () => {
        const data = makePageData({
            rows: [
                {
                    manager: 'ann',
                    userName: 'Ann',
                    teamName: 'Ann FC',
                    division: 'premierLeague',
                    visibility: 'revealed',
                    players: [101],
                    picks: [{ code: 101, name: 'Salah', points: 10 }],
                    points: 10,
                    isAutopick: true,
                },
            ],
        });

        const Stub = createRoutesStub([{ path: '/cup', loader: () => data, Component: CupPage }]);
        render(<Stub initialEntries={['/cup']} />);

        await waitFor(() => {
            expect(screen.getByText('Auto-generated')).toBeDefined();
            expect(screen.getByText('#1 Salah (10)')).toBeDefined();
        });
    });

    it('renders revealed picks and Auto-generated badge inside generated league tables', async () => {
        const data = makePageData({
            leagueTables: [
                {
                    name: 'League A',
                    entries: [
                        {
                            manager: 'ann',
                            userName: 'Ann',
                            teamName: 'Ann FC',
                            points: 15,
                            gameweekPoints: 15,
                            picks: [
                                { code: 101, name: 'Salah', points: 10 },
                                { code: 102, name: 'Saka', points: 5 },
                            ],
                            rank: 1,
                            disqualified: false,
                            visibility: 'revealed',
                            isAutopick: true,
                        },
                    ],
                },
            ],
        });

        const Stub = createRoutesStub([{ path: '/cup', loader: () => data, Component: CupPage }]);
        render(<Stub initialEntries={['/cup']} />);

        await waitFor(() => {
            expect(screen.getByText('League A')).toBeDefined();
            expect(screen.getByText('Auto-generated')).toBeDefined();
            expect(screen.getByText('#1 Salah (10)')).toBeDefined();
            expect(screen.getByText('#2 Saka (5)')).toBeDefined();
        });
    });

    it('keeps away picks pinned to the away column and renders Auto-generated badge in knockout matchups', async () => {
        const data = makePageData({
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
        render(<Stub initialEntries={['/cup']} />);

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
