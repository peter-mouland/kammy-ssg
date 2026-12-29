/* Location: app/cup/lib/cup-squad.test.ts */

import { describe, expect, it } from 'vitest';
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
    it('normalises uppercase sheet/Firestore positions, filters hidden/invalid players, and sorts alphabetically', () => {
        const teams = [
            { code: 3, short_name: 'ARS' },
            { code: 8, short_name: 'CHE' },
        ];

        const catalog = buildCupCatalogPlayers(
            {
                201: { code: 201, web_name: 'Saka', team_code: 3, draft: { position: 'WA', isHidden: false } },
                202: { code: 202, web_name: 'Palmer', team_code: 8, draft: { position: ' WA ', isHidden: false } },
                203: { code: 203, web_name: 'Departed', team_code: 3, draft: { position: 'MID', isHidden: true } },
                204: { code: 204, web_name: 'Unapproved', team_code: 8 },
                205: { code: 205, web_name: 'BogusPos', team_code: 8, draft: { position: 'XYZ', isHidden: false } },
                206: { code: 206, web_name: 'Raya', team_code: 3, draft: { position: 'GK', isHidden: false } },
            },
            teams,
        );

        expect(catalog).toEqual([
            { code: 202, name: 'Palmer', position: 'wa', teamCode: 8, clubShortName: 'CHE' },
            { code: 206, name: 'Raya', position: 'gk', teamCode: 3, clubShortName: 'ARS' },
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

    it('marks an incoming transfer player as pending, tracks the leaving player, and flags hasChanges', () => {
        const base = makeStandardRoster();
        const projected = makeStandardRoster();
        const leavingName = base.mid_0.player.playerName;
        projected.mid_0.player = { ...projected.mid_0.player, playerCode: 999, playerName: 'New Mid' };

        const diff = diffProjectedSquad(base, projected);
        expect([...diff.pendingPlayerCodes]).toEqual([999]);
        expect(diff.replacingPlayerNameByCode.get(999)).toBe(leavingName);
        expect(diff.hasChanges).toBe(true);
    });

    it('matches a pending incoming player to a leaving player even when slots shift via a sub promotion', () => {
        const base = makeStandardRoster();
        const projected = makeStandardRoster();
        // Promote sub_0 (ca) into ca_0, drop original ca_0, and sign a new ca into sub_0.
        const leavingName = base.ca_0.player.playerName;
        projected.ca_0.player = { ...base.sub_0.player, isSub: false };
        projected.sub_0.player = {
            ...projected.sub_0.player,
            playerCode: 998,
            playerName: 'New Striker',
            playerPosition: 'ca',
            isSub: true,
        };

        const diff = diffProjectedSquad(base, projected);
        expect([...diff.pendingPlayerCodes]).toEqual([998]);
        expect(diff.replacingPlayerNameByCode.get(998)).toBe(leavingName);
    });

    it('matches a cross-position sub transfer when only one player leaves and one enters', () => {
        const base = makeStandardRoster();
        const projected = makeStandardRoster();
        // Promote sub_0 (ca) into ca_0, drop original ca_0, and sign a mid into sub_0.
        const leavingName = base.ca_0.player.playerName;
        projected.ca_0.player = { ...base.sub_0.player, isSub: false };
        projected.sub_0.player = {
            ...projected.sub_0.player,
            playerCode: 997,
            playerName: 'New Sub Mid',
            playerPosition: 'mid',
            isSub: true,
        };

        const diff = diffProjectedSquad(base, projected);
        expect([...diff.pendingPlayerCodes]).toEqual([997]);
        expect(diff.replacingPlayerNameByCode.get(997)).toBe(leavingName);
    });

    it('leaves replacingPlayerNameByCode empty when an incoming player fills an empty slot with nobody leaving', () => {
        const base = makeStandardRoster();
        const projected = makeStandardRoster();
        base.mid_0.player = { ...base.mid_0.player, onLoanTo: 'bob' };
        projected.mid_0.player = {
            ...projected.mid_0.player,
            playerCode: 996,
            playerName: 'Loan Returnee',
            playerPosition: 'mid',
            isSub: false,
            onLoanTo: null,
        };

        const diff = diffProjectedSquad(base, projected);
        expect([...diff.pendingPlayerCodes]).toEqual([996]);
        expect(diff.replacingPlayerNameByCode.get(996)).toBeUndefined();
    });

    it('flags hasChanges when a player is loaned out even without an incoming player', () => {
        const base = makeStandardRoster();
        const projected = makeStandardRoster();
        projected.mid_0.player = { ...projected.mid_0.player, onLoanTo: 'bob' };

        const diff = diffProjectedSquad(base, projected);
        expect(diff.pendingPlayerCodes.size).toBe(0);
        expect(diff.replacingPlayerNameByCode.size).toBe(0);
        expect(diff.hasChanges).toBe(true);
    });
});
