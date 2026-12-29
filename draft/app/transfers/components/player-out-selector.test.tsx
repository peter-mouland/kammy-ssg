// @vitest-environment happy-dom

/* Location: app/transfers/components/player-out-selector.test.tsx */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { createRoutesStub } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { FplTeam } from '../../_shared/lib/fpl/fpl-types';
import type { EnhancedPlayerData } from '../../_shared/types/player-types';
import type { RosterPlayer, TeamRoster } from '../../_shared/types/squad-types';
import type { CategoryStanding } from '../../leagues';
import type { AvailabilityByCode } from '../lib/player-availability';
import type { UpcomingFixturesByTeamCode } from '../lib/upcoming-fixtures';
import { PlayerOutSelector } from './player-out-selector';

/**
 * The "select player from your team" step, as a manager sees it: their squad grouped the
 * way the league table scores it, each group headed by where they stand in that category.
 */

const teamsByCode = { 3: { code: 3, name: 'Arsenal', short_name: 'ARS' } } as unknown as Record<number, FplTeam>;

const player = (code: number, webName: string, position: string, pointsTotal = 10): EnhancedPlayerData =>
    ({
        id: code,
        code,
        web_name: webName,
        team_code: 3,
        first_name: '',
        second_name: webName,
        draft: { position, pointsTotal, pointsBreakdown: {} },
    }) as unknown as EnhancedPlayerData;

const PLAYERS = [
    player(1, 'Raya', 'gk'),
    player(2, 'Saliba', 'cb', 40),
    player(3, 'Gabriel', 'cb'),
    player(4, 'Havertz', 'ca'),
    player(5, 'Neto', 'gk'),
    player(6, 'Loaned', 'mid'),
];
const playersByCode = Object.fromEntries(PLAYERS.map((p) => [p.code, p]));

/** Everyone a manager could sign. Among the three centre backs, Saliba's 40 is second. */
const AVAILABLE_PLAYERS = [...PLAYERS, player(7, 'Van Dijk', 'cb', 99)];

const slot = (p: EnhancedPlayerData) => ({
    player: { playerCode: p.code, playerName: p.web_name, playerPosition: p.draft.position } as RosterPlayer,
});

// Stored in a scrambled order on purpose: the page must not depend on it.
const roster = {
    ca_0: slot(PLAYERS[3]),
    on_loan_0: slot(PLAYERS[5]),
    cb_1: slot(PLAYERS[2]),
    sub_0: slot(PLAYERS[4]),
    gk_0: slot(PLAYERS[0]),
    cb_0: slot(PLAYERS[1]),
} as unknown as TeamRoster;

const CB_STANDING: CategoryStanding = {
    position: 'cb',
    label: 'CB',
    slots: ['cb_0', 'cb_1'],
    rank: 3,
    isTied: false,
    tiedCount: 1,
    rankPoints: 5,
    points: 142,
    totalManagers: 8,
    gapAbove: 10,
    gapBelow: 25,
};

/** Arsenal (team code 3): Liverpool at home, a blank, then City away. */
const ARSENAL_FIXTURES: UpcomingFixturesByTeamCode = {
    3: [
        { gameweek: 21, fixtures: [{ opponent: 'LIV', isHome: true, difficulty: 4 }] },
        { gameweek: 22, fixtures: [] },
        { gameweek: 23, fixtures: [{ opponent: 'MCI', isHome: false, difficulty: 5 }] },
    ],
};

function renderSelector({
    categoryStandings = [CB_STANDING],
    onPlayerChange = vi.fn(),
    upcomingFixturesByTeamCode = ARSENAL_FIXTURES,
    availablePlayers = AVAILABLE_PLAYERS,
    selectedPlayer = null,
    teams = teamsByCode,
    availabilityByCode = {},
    roster: rosterOverride = roster,
    playersByCode: playersOverride = playersByCode,
}: {
    selectedPlayer?: RosterPlayer | null;
    teams?: Record<number, FplTeam>;
    categoryStandings?: CategoryStanding[];
    upcomingFixturesByTeamCode?: UpcomingFixturesByTeamCode;
    availablePlayers?: EnhancedPlayerData[];
    availabilityByCode?: AvailabilityByCode;
    onPlayerChange?: (p: RosterPlayer | null) => void;
    roster?: TeamRoster;
    playersByCode?: Record<number, EnhancedPlayerData>;
} = {}) {
    const Stub = createRoutesStub([
        {
            path: '/',
            Component: () => (
                <PlayerOutSelector
                    roster={rosterOverride}
                    selectedPlayer={selectedPlayer}
                    onPlayerChange={onPlayerChange}
                    transferType="TRANSFER"
                    playersByCode={playersOverride}
                    teamsByCode={teams}
                    categoryStandings={categoryStandings}
                    upcomingFixturesByTeamCode={upcomingFixturesByTeamCode}
                    availablePlayers={availablePlayers}
                    availabilityByCode={availabilityByCode}
                    embeddedInJourney
                />
            ),
        },
    ]);
    return render(<Stub initialEntries={['/']} />);
}

const groupNames = () => screen.getAllByRole('region').map((region) => region.getAttribute('aria-label'));

describe('the squad, grouped by scoring category', () => {
    it('shows categories in league-table order, whatever order the roster is stored in, with loans last', async () => {
        renderSelector();
        await screen.findByRole('region', { name: 'CB' });

        expect(groupNames()).toEqual(['GK / Sub', 'CB', 'CA', 'On loan']);
    });

    it('puts each player in their category, keeper before sub', async () => {
        renderSelector();
        const gk = await screen.findByRole('region', { name: 'GK / Sub' });
        const cb = screen.getByRole('region', { name: 'CB' });

        expect(gk.textContent).toMatch(/Raya.*Neto/);
        expect(within(cb).getByText(/Saliba/)).toBeDefined();
        expect(within(cb).getByText(/Gabriel/)).toBeDefined();
    });
});

describe('the category standing', () => {
    it('says where the manager sits and how close the managers either side are', async () => {
        renderSelector();
        const cb = await screen.findByRole('region', { name: 'CB' });

        expect(within(cb).getByText('3rd')).toBeDefined();
        expect(within(cb).getByText('142 pts')).toBeDefined();
        expect(within(cb).getByText('10 behind 2nd · 25 clear of 4th')).toBeDefined();
    });

    it('says when a place is shared, and measures to the managers beyond the tie', async () => {
        // Two managers level in 2nd: the next place below them is 4th, not 3rd.
        renderSelector({
            categoryStandings: [{ ...CB_STANDING, rank: 2, isTied: true, tiedCount: 2, gapAbove: 16, gapBelow: 3 }],
        });
        const cb = await screen.findByRole('region', { name: 'CB' });

        expect(within(cb).getByText('=2nd')).toBeDefined();
        expect(within(cb).getByText('Tied · 16 behind 1st · 3 clear of 4th')).toBeDefined();
    });

    it('leaves out rank points, which the place already implies', async () => {
        renderSelector();
        const cb = await screen.findByRole('region', { name: 'CB' });

        expect(within(cb).queryByText(/rank pts/)).toBeNull();
        expect(within(cb).getByText('10 behind 2nd · 25 clear of 4th')).toBeDefined();
    });

    it('leaves the squad choosable when no standings could be loaded', async () => {
        renderSelector({ categoryStandings: [] });
        const cb = await screen.findByRole('region', { name: 'CB' });

        expect(within(cb).queryByText('3rd')).toBeNull();
        expect(within(cb).getByText(/Saliba/)).toBeDefined();
    });
});

describe('choosing a player', () => {
    it('selects the player whose row was clicked', async () => {
        const onPlayerChange = vi.fn();
        renderSelector({ onPlayerChange });
        const cb = await screen.findByRole('region', { name: 'CB' });

        const row = within(cb)
            .getByText(/Gabriel/)
            .closest('tr');
        if (!row) throw new Error('expected Gabriel in a table row');
        fireEvent.click(row);

        expect(onPlayerChange).toHaveBeenCalledWith(expect.objectContaining({ playerCode: 3 }));
    });

    it('shows the chosen player even when their club is missing from the teams list', async () => {
        // e.g. a newly promoted club, before the teams copy catches up with the players copy.
        renderSelector({ selectedPlayer: roster.cb_0.player, teams: {} });

        expect(await screen.findByText('Selected:')).toBeDefined();
        expect(screen.getByRole('region', { name: 'CB' })).toBeDefined();
    });
});

describe('each player row', () => {
    const rowFor = async (name: string) => {
        const cb = await screen.findByRole('region', { name: 'CB' });
        const row = within(cb).getByText(new RegExp(name)).closest('tr');
        if (!row) throw new Error(`expected ${name} in a table row`);
        return row;
    };

    it('shows the next three gameweeks in uppercase with compact (H)/(A) venue tags, and a blank marked as no game', async () => {
        renderSelector();
        const row = await rowFor('Saliba');

        expect(within(row).getByText('LIV(H)')).toBeDefined();
        expect(within(row).getByTitle('No game in GW22')).toBeDefined();
        expect(within(row).getByText('MCI(A)')).toBeDefined();
    });

    it('spells the venue and difficulty out in the tooltip', async () => {
        renderSelector();
        const row = await rowFor('Saliba');

        expect(within(row).getByTitle('GW21: LIV at home, difficulty 4')).toBeDefined();
        expect(within(row).getByTitle('GW23: MCI away, difficulty 5')).toBeDefined();
    });

    it('shows a dash when the fixtures could not be loaded', async () => {
        renderSelector({ upcomingFixturesByTeamCode: {} });
        const row = await rowFor('Saliba');

        expect(within(row).queryByText('LIV(H)')).toBeNull();
        expect(within(row).getByText('–')).toBeDefined();
    });

    it("ranks the player's points against everyone at their position", async () => {
        renderSelector();
        const row = await rowFor('Saliba');

        expect(within(row).getByText('40')).toBeDefined();
        expect(within(row).getByText('#2')).toBeDefined();
        expect(within(row).getByTitle('2nd of 3 centre backs by season points')).toBeDefined();
    });

    it('says when the rank is shared', async () => {
        renderSelector({ availablePlayers: [...AVAILABLE_PLAYERS, player(8, 'Konsa', 'cb', 40)] });
        const row = await rowFor('Saliba');

        expect(within(row).getByTitle('Joint 2nd of 4 centre backs by season points')).toBeDefined();
    });

    it('shows just the points when the player has no rank', async () => {
        renderSelector({ availablePlayers: [] });
        const row = await rowFor('Saliba');

        expect(within(row).getByText('40')).toBeDefined();
        expect(within(row).queryByText(/^#\d/)).toBeNull();
    });

    it('keeps to player, points and fixtures: the detailed stats stay on the player list', async () => {
        renderSelector();
        const cb = await screen.findByRole('region', { name: 'CB' });
        const headers = within(cb)
            .getAllByRole('columnheader')
            .map((header) => header.textContent?.replace(/[^A-Za-z0-9 ]/g, '').trim());

        expect(headers).toEqual(['Player', 'Pts', 'Next 3']);
    });

    it('offers no sorting: each group is one category, already in slot order', async () => {
        renderSelector();
        const cb = await screen.findByRole('region', { name: 'CB' });
        const headerText = within(cb)
            .getAllByRole('columnheader')
            .map((header) => header.textContent)
            .join(' ');

        expect(headerText).not.toMatch(/[↕↑↓]/);
    });
});

describe("FPL's availability on the squad", () => {
    it('flags an injured squad player in their row, and no one else', async () => {
        renderSelector({ availabilityByCode: { 2: { status: 'i', chanceNextRound: 0 } } });
        const cb = await screen.findByRole('region', { name: 'CB' });
        const saliba = within(cb).getByText('Saliba').closest('tr');
        const gabriel = within(cb).getByText('Gabriel').closest('tr');

        expect(saliba?.querySelector('[aria-label="Injured"]')).not.toBeNull();
        expect(gabriel?.querySelector('[role="img"][aria-label]')).toBeNull();
    });
});

describe('a squad player whose stats have not loaded', () => {
    const withoutRaya = Object.fromEntries(Object.entries(playersByCode).filter(([code]) => code !== '1'));

    it('names them instead of dropping them silently', async () => {
        renderSelector({ playersByCode: withoutRaya });

        expect(await screen.findByText(/Raya is unavailable for transfer right now/)).toBeDefined();
    });

    it('says nothing when every squad player has stats', async () => {
        renderSelector();

        expect(screen.queryByText(/unavailable for transfer right now/)).toBeNull();
    });
});
