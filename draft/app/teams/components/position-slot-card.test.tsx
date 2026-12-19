// @vitest-environment happy-dom

/* Location: app/teams/components/position-slot-card.test.tsx */

import { render, screen } from '@testing-library/react';
import type React from 'react';
import { createRoutesStub } from 'react-router';
import { describe, expect, it } from 'vitest';
import { fplPlayersByCode, slotScoring, teamsByCode } from './fixtures';
import { PositionSlotCard } from './position-slot-card';

/**
 * A player can score negative points (a red card and nothing else is -3 or -5). Points
 * already carry their sign, so the pitch card must read "-2 pts", never "--2 pts".
 */

const renderCard = (total: number) => {
    const card: React.ReactElement = (
        <PositionSlotCard
            slot="wa_0"
            positionSlot={slotScoring(total)}
            gameweek={7}
            viewMode="gameweek"
            {...({ teamsByCode, fplPlayersByCode } as object)}
        />
    );
    const Stub = createRoutesStub([{ path: '/', Component: () => card }]);
    return render(<Stub initialEntries={['/']} />);
};

describe('a pitch card', () => {
    it('shows negative points with a single minus sign', async () => {
        renderCard(-2);

        expect(await screen.findByText('-2 pts')).toBeDefined();
        expect(screen.queryByText(/--2/)).toBeNull();
    });

    it('shows positive points as they are', async () => {
        renderCard(7);

        expect(await screen.findByText('7 pts')).toBeDefined();
    });
});
