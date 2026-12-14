// @vitest-environment happy-dom

/* Location: app/teams/components/negative-points.test.tsx */

import { render, screen, within } from '@testing-library/react';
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

    const pointsCell = async (viewMode: 'gameweek' | 'season') => {
        renderAt(
            <AllTeamsTable
                teamsByCode={teamsByCode}
                fplPlayersByCode={fplPlayersByCode}
                allTeamsData={allTeamsData(-2)}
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
});
