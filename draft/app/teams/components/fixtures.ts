/* Location: app/teams/components/fixtures.ts */

import type { FplTeam } from '../../_shared/lib/fpl/fpl-types';
import type { EnhancedPlayerData } from '../../_shared/types/player-types';
import type { TeamPositionSlot } from '../../_shared/types/squad-types';
import { createEmptyPoints, createEmptyStats } from '../lib/roster-conversion-utils';

/** Shared test data for the squad components. Construction only: no assertions here. */

export const teamsByCode = { 3: { code: 3, name: 'Arsenal', short_name: 'ARS' } } as unknown as Record<number, FplTeam>;

export const fplPlayersByCode = {
    223340: {
        id: 1,
        code: 223340,
        web_name: 'Saka',
        team_code: 3,
        first_name: '',
        second_name: 'Saka',
    } as unknown as EnhancedPlayerData,
};

/** Saka in a WA slot, with the same points total for the gameweek and the season. */
export const slotScoring = (total: number): TeamPositionSlot => ({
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
