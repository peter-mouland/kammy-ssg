// @vitest-environment happy-dom

/* Location: app/teams/components/negative-points.test.tsx */

import { cleanup, render, screen, within } from '@testing-library/react';
import type React from 'react';
import { createRoutesStub } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { FplTeam } from '../../_shared/lib/fpl/fpl-types';
import type { UserTeamsSheetData } from '../../_shared/types/league-types';
import type { EnhancedPlayerData } from '../../_shared/types/player-types';
import type { TeamPositionSlot } from '../../_shared/types/squad-types';
import { createEmptyPoints, createEmptyStats } from '../lib/roster-conversion-utils';
import type { AllTeamsData } from '../types/team-view-types';
import { AllTeamsTable } from './all-teams-table';
import { PositionSlotCard } from './position-slot-card';

/**
 * A player can score negative points (a red card and nothing else is -3 or -5). Points
 * already carry their sign, so a negative score must read "-2", never "--2", wherever
 * a squad is shown: the pitch cards on My Team and the All Teams table.
 */

const teamsByCode = { 3: { code: 3, name: 'Arsenal', short_name: 'ARS' } } as unknown as Record<number, FplTeam>;

const fplPlayersByCode = {
    223340: {
        id: 1,
        code: 223340,
        web_name: 'Saka',
        team_code: 3,
        first_name: '',
        second_name: 'Saka',
    } as unknown as EnhancedPlayerData,
};

/** Saka in a WA slot, with the same total for the gameweek and the season. */
const slotScoring = (total: number): TeamPositionSlot => ({
    player: {
        playerId: 1,
        playerCode: 223340,
        playerName: 'Saka',
        playerPosition: 'wa',
        teamPosition: 'wa',
        teamSlotIndex: 0,
        isSub: false,
        onLoanTo: null,
        onLoanFrom: null,
        onLoanStart: null,
        assignedAt: '2026-08-01T00:00:00Z',
    },
    gameweek: { stats: createEmptyStats(), points: { ...createEmptyPoints(), total } },
    season: {
        stats: createEmptyStats(),
        points: { ...createEmptyPoints(), total },
        seasonUpToGameweek: 1,
        seasonGeneratedOn: '',
    },
});

const renderAt = (element: React.ReactElement) => {
    const Stub = createRoutesStub([{ path: '/', Component: () => element }]);
    return render(<Stub initialEntries={['/']} />);
};

describe('a pitch card for a player with negative points', () => {
    it('shows a single minus sign', async () => {
        renderAt(
            <PositionSlotCard
                slot="wa_0"
                positionSlot={slotScoring(-2)}
                gameweek={7}
                viewMode="gameweek"
                {...({ teamsByCode, fplPlayersByCode } as object)}
            />,
        );

        expect(await screen.findByText('-2 pts')).toBeDefined();
        expect(screen.queryByText(/--2/)).toBeNull();
    });

    it('still shows a positive score as it is', async () => {
        renderAt(
            <PositionSlotCard
                slot="wa_0"
                positionSlot={slotScoring(7)}
                gameweek={7}
                viewMode="gameweek"
                {...({ teamsByCode, fplPlayersByCode } as object)}
            />,
        );

        expect(await screen.findByText('7 pts')).toBeDefined();
    });
});

describe('the All Teams table for a player with negative points', () => {
    const allTeamsData = (total: number): AllTeamsData => ({
        teams: [
            {
                player: slotScoring(total).player,
                managerId: 'Nick',
                managerInfo: { userId: 'Nick', userName: 'Nick', teamName: 'Nick FC' } as UserTeamsSheetData,
                positionSlot: slotScoring(total),
                isOnLoan: false,
                assignedAt: '2026-08-01T00:00:00Z',
            },
        ],
        totalPlayers: 1,
        availablePositions: ['wa'],
        availableManagers: [{ id: 'Nick', name: 'Nick', teamName: 'Nick FC' }],
    });

    const pointsCell = async (viewMode: 'gameweek' | 'season', total = -2) => {
        renderAt(
            <AllTeamsTable
                teamsByCode={teamsByCode}
                fplPlayersByCode={fplPlayersByCode}
                allTeamsData={allTeamsData(total)}
                gameweek={7}
                viewMode={viewMode}
            />,
        );
        const row = (await screen.findByText('Saka')).closest('tr') as HTMLElement;
        return within(row);
    };

    it('shows a single minus sign for the gameweek', async () => {
        const row = await pointsCell('gameweek');

        expect(row.getByText('-2')).toBeDefined();
        expect(row.queryByText('--2')).toBeNull();
    });

    it('shows a single minus sign for the season', async () => {
        const row = await pointsCell('season');

        expect(row.getByText('-2')).toBeDefined();
        expect(row.queryByText('--2')).toBeNull();
    });

    /** The score in the "GW7" column, found by its header: a 0 score also matches the 0s in the stat cells. */
    const gameweekScore = async (total: number) => {
        await pointsCell('gameweek', total);
        const headers = [...screen.getByRole('table').querySelectorAll('thead th')];
        const column = headers.findIndex((th) => th.textContent?.includes('GW7'));
        const row = (await screen.findByText('Saka')).closest('tr') as HTMLElement;
        return row.children[column].querySelector('span') as HTMLElement;
    };

    // The colour is the only other thing the cell says about a score. happy-dom does not
    // apply stylesheets, so this reads the CSS module class that sets the colour.
    it('colours a negative score as bad, like a zero', async () => {
        const negative = await gameweekScore(-2);
        expect(negative.textContent).toBe('-2');
        expect(negative.className).toMatch(/negative/);
        cleanup();

        const zero = await gameweekScore(0);
        expect(zero.textContent).toBe('0');
        expect(zero.className).toMatch(/negative/);
    });

    it('colours a positive score as good', async () => {
        const positive = await gameweekScore(7);

        expect(positive.textContent).toBe('7');
        expect(positive.className).toMatch(/positive/);
    });
    // Every writer sets `total`, but a stored slot from an older schema might not have it.
    // One bad row should show 0, not take the whole table down.
    it('shows 0 for a slot with no stored total, rather than failing to render', async () => {
        const data = allTeamsData(0);
        const slot = data.teams[0].positionSlot;
        slot.gameweek.points = { ...slot.gameweek.points, total: undefined as unknown as number };

        renderAt(
            <AllTeamsTable
                teamsByCode={teamsByCode}
                fplPlayersByCode={fplPlayersByCode}
                allTeamsData={data}
                gameweek={7}
                viewMode="gameweek"
            />,
        );

        const row = (await screen.findByText('Saka')).closest('tr') as HTMLElement;
        const headers = [...screen.getByRole('table').querySelectorAll('thead th')];
        const column = headers.findIndex((th) => th.textContent?.includes('GW7'));
        expect(row.children[column].textContent).toBe('0');
    });
});
