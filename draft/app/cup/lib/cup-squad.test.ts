/* Location: app/cup/lib/cup-squad.test.ts */

import { describe, expect, it } from 'vitest';
import type { FplTeam } from '../../_shared/lib/fpl/fpl-types';
import { makeStandardRoster } from '../../transfers/lib/validators/fixtures';
import { buildCupCatalogPlayers, diffProjectedSquad, getCupSquad } from './cup-squad';

describe('getCupSquad', () => {
    it('returns the 12 selectable squad players and excludes the on-loan slot', () => {
        const squad = getCupSquad(makeStandardRoster());
        expect(squad).toHaveLength(12);
        // on_loan_0 placeholder (code 0) is never selectable
        expect(squad.map((p) => p.code)).not.toContain(0);
    });

    it('flags the bench player as a sub', () => {
        const squad = getCupSquad(makeStandardRoster());
        const sub = squad.find((p) => p.code === 112);
        expect(sub?.isSub).toBe(true);
    });

    it('marks players that are only in the squad via a pending sub', () => {
        const squad = getCupSquad(makeStandardRoster(), new Set([106]));
        expect(squad.find((p) => p.code === 106)?.isPending).toBe(true);
        expect(squad.find((p) => p.code === 107)?.isPending).toBe(false);
    });
});

describe('buildCupCatalogPlayers', () => {
    it('includes non-hidden league players with positions, resolves club short names, and sorts alphabetically', () => {
        const teams = [
            { id: 1, code: 3, short_name: 'ARS' },
            { id: 2, code: 8, short_name: 'CHE' },
        ] as unknown as FplTeam[];

        const catalog = buildCupCatalogPlayers(
            {
                201: { code: 201, web_name: 'Saka', team_code: 3, draft: { position: 'wa', isHidden: false } },
                202: { code: 202, web_name: 'Palmer', team_code: 8, draft: { position: 'wa', isHidden: false } },
                203: { code: 203, web_name: 'Departed', team_code: 3, draft: { position: 'mid', isHidden: true } },
                204: { code: 204, web_name: 'Unapproved', team_code: 8 },
            },
            teams,
        );

        expect(catalog).toEqual([
            { code: 202, name: 'Palmer', position: 'wa', teamCode: 8, clubShortName: 'CHE' },
            { code: 201, name: 'Saka', position: 'wa', teamCode: 3, clubShortName: 'ARS' },
        ]);
    });
});

describe('diffProjectedSquad', () => {
    it('reports no pending players or changes when the roster is unchanged', () => {
        const base = makeStandardRoster();
        const projected = makeStandardRoster();
        const diff = diffProjectedSquad(base, projected);
        expect(diff.pendingPlayerCodes.size).toBe(0);
        expect(diff.hasChanges).toBe(false);
    });

    it('marks an incoming transfer player as pending and flags hasChanges', () => {
        const base = makeStandardRoster();
        const projected = makeStandardRoster();
        projected.mid_0.player = { ...projected.mid_0.player, playerCode: 999, playerName: 'New Mid' };

        const diff = diffProjectedSquad(base, projected);
        expect([...diff.pendingPlayerCodes]).toEqual([999]);
        expect(diff.hasChanges).toBe(true);
    });

    it('flags hasChanges when a player is loaned out even without an incoming player', () => {
        const base = makeStandardRoster();
        const projected = makeStandardRoster();
        projected.mid_0.player = { ...projected.mid_0.player, onLoanTo: 'bob' };

        const diff = diffProjectedSquad(base, projected);
        expect(diff.pendingPlayerCodes.size).toBe(0);
        expect(diff.hasChanges).toBe(true);
    });
});
