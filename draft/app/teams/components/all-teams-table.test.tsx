// @vitest-environment happy-dom

/* Location: app/teams/components/all-teams-table.test.tsx */

import '../../design-tokens.css';
import { render, screen } from '@testing-library/react';
import { createRoutesStub } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { CustomPosition, UserTeamsSheetData } from '../../_shared/types/league-types';
import type { TeamPositionSlot } from '../../_shared/types/squad-types';
import type { AllTeamsData } from '../types/team-view-types';
import { AllTeamsTable } from './all-teams-table';
import { fplPlayersByCode, slotScoring, teamsByCode } from './fixtures';

/**
 * The Points column says two things about a score: the number, and its colour. A player
 * can score negative points (a red card and nothing else is -3 or -5), and points already
 * carry their sign, so a negative score must read "-2", never "--2", and be red.
 *
 * vitest.config.ts loads this table's stylesheet and the design tokens, so the colours
 * below are the ones a user sees, not class names.
 */

const allTeamsData = (positionSlot: TeamPositionSlot): AllTeamsData => ({
    teams: [
        {
            player: positionSlot.player,
            managerId: 'Nick',
            managerInfo: { userId: 'Nick', userName: 'Nick', teamName: 'Nick FC' } as UserTeamsSheetData,
            positionSlot,
            isOnLoan: false,
            assignedAt: '2026-08-01T00:00:00Z',
        },
    ],
    totalPlayers: 1,
    availablePositions: ['wa'],
    availableManagers: [{ id: 'Nick', name: 'Nick', teamName: 'Nick FC' }],
});

/** Renders one row and returns its Points cell, found by its header ("GW7" or "Season"). */
const pointsCell = async (positionSlot: TeamPositionSlot, viewMode: 'gameweek' | 'season' = 'gameweek') => {
    const table = (
        <AllTeamsTable
            teamsByCode={teamsByCode}
            fplPlayersByCode={fplPlayersByCode}
            allTeamsData={allTeamsData(positionSlot)}
            gameweek={7}
            viewMode={viewMode}
        />
    );
    const Stub = createRoutesStub([{ path: '/', Component: () => table }]);
    render(<Stub initialEntries={['/']} />);

    const header = viewMode === 'gameweek' ? 'GW7' : 'Season';
    return cellUnder((th) => th.textContent?.includes(header) ?? false);
};

/** The cell in the rendered row under the first header that matches. */
const cellUnder = async (isHeader: (th: Element) => boolean) => {
    const row = (await screen.findByText('Saka')).closest('tr') as HTMLElement;
    const headers = [...screen.getByRole('table').querySelectorAll('thead th')];
    return row.children[headers.findIndex(isHeader)].querySelector('span') as HTMLElement;
};

/** Renders one row for a player at `position` with `saves`, and returns its Saves cell. */
const savesCell = async (position: CustomPosition, saves: number) => {
    const slot = slotScoring(0);
    slot.player = { ...slot.player, playerPosition: position, teamPosition: position };
    slot.gameweek.stats = { ...slot.gameweek.stats, saves };
    await pointsCell(slot);
    // The header carries both labels ("S" and "Saves"); the short one has the title.
    return cellUnder((th) => th.querySelector('[title="Saves"]') !== null);
};

/** The colour a design token resolves to, in the form getComputedStyle reports it. */
const tokenColour = (token: string) => {
    const swatch = document.createElement('span');
    swatch.style.color = `var(${token})`;
    document.body.append(swatch);
    const colour = getComputedStyle(swatch).color;
    swatch.remove();
    // Without the stylesheets every colour is "", and every colour assertion would pass.
    if (!colour) throw new Error(`${token} did not resolve: is design-tokens.css in vitest.config.ts css.include?`);
    return colour;
};

const colourOf = (element: HTMLElement) => getComputedStyle(element).color;

describe('the All Teams Points column', () => {
    it('shows a negative gameweek score with a single minus sign', async () => {
        expect((await pointsCell(slotScoring(-2), 'gameweek')).textContent).toBe('-2');
    });

    it('shows a negative season score with a single minus sign', async () => {
        expect((await pointsCell(slotScoring(-2), 'season')).textContent).toBe('-2');
    });

    it('colours a negative score red', async () => {
        const cell = await pointsCell(slotScoring(-2));

        expect(colourOf(cell)).toBe(tokenColour('--color-red-600'));
    });

    it('colours a score of zero red', async () => {
        const cell = await pointsCell(slotScoring(0));

        expect(cell.textContent).toBe('0');
        expect(colourOf(cell)).toBe(tokenColour('--color-red-600'));
    });

    it('colours a positive score green', async () => {
        const cell = await pointsCell(slotScoring(7));

        expect(cell.textContent).toBe('7');
        expect(colourOf(cell)).toBe(tokenColour('--color-green-600'));
    });

    // Every writer sets `total`, but a stored slot from an older schema might not have it.
    // One bad row should show 0, not take the whole table down.
    it('shows 0 for a slot with no stored total, rather than failing to render', async () => {
        const slot = slotScoring(0);
        slot.gameweek.points = { ...slot.gameweek.points, total: undefined as unknown as number };

        expect((await pointsCell(slot)).textContent).toBe('0');
    });
});

describe('the All Teams Saves column', () => {
    // Saves only score for goalkeepers, so every other position shows "-", as Pens Saved does.
    it.each(['cb', 'fb', 'mid', 'wa', 'ca'] as const)('shows "-" for a %s', async (position) => {
        expect((await savesCell(position, 0)).textContent).toBe('-');
    });

    it('shows a goalkeeper’s saves', async () => {
        expect((await savesCell('gk', 4)).textContent).toBe('4');
    });
});

describe('the All Teams column headers on small screens', () => {
    // Small screens show a short label with the full name as a tooltip. Defensive
    // contributions replaced bonus points this season, and the label read "B" from then.
    it('labels defensive contributions "DC"', async () => {
        await pointsCell(slotScoring(0));

        expect(screen.getByTitle('Defensive Contribution').textContent?.trim()).toBe('DC');
    });
});
