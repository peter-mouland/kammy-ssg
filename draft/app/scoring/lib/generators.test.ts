import { describe, expect, it } from 'vitest';
import type { FplPlayerGameweekData, FplPlayerSeasonData } from '../../_shared/lib/fpl/fpl-types';
import type { CustomPosition } from '../../_shared/types/league-types';
import type { RosterPlayer } from '../../_shared/types/squad-types';
import { generateGameweekData } from './generators';

// generateGameweekData is what points processing stores on every squad slot, and the
// All Teams table shows its `stats` as they are. So the DC stat stored here must be the
// count we score -- CBIT for defenders, CBIRT for midfielders, for OUR position -- not
// FPL's `defensive_contribution`, which follows FPL's position.

const GAMEWEEK = 7;

/** A match as FPL reports it, with nothing happening. */
const NOTHING_HAPPENED: FplPlayerGameweekData = {
    element: 1,
    fixture: 1,
    opponent_team: 2,
    total_points: 0,
    was_home: true,
    kickoff_time: '2026-10-03T14:00:00Z',
    team_h_score: 0,
    team_a_score: 0,
    round: GAMEWEEK,
    minutes: 90,
    goals_scored: 0,
    assists: 0,
    clean_sheets: 0,
    goals_conceded: 0,
    own_goals: 0,
    penalties_saved: 0,
    penalties_missed: 0,
    yellow_cards: 0,
    red_cards: 0,
    saves: 0,
    bonus: 0,
    clearances_blocks_interceptions: 0,
    tackles: 0,
    recoveries: 0,
    defensive_contribution: 0,
    bps: 0,
    influence: '0.0',
    creativity: '0.0',
    threat: '0.0',
    ict_index: '0.0',
    starts: 1,
    expected_goals: '0.00',
    expected_assists: '0.00',
    expected_goal_involvements: '0.00',
    expected_goals_conceded: '0.00',
};

// FPL's own total is set to something different on purpose, so a test can only pass if
// the stored stat ignores it.
const BUSY_MATCH: Partial<FplPlayerGameweekData> = {
    clearances_blocks_interceptions: 8,
    tackles: 4,
    recoveries: 6,
    defensive_contribution: 99,
};

const rosterPlayer = (playerPosition: CustomPosition): RosterPlayer => ({
    playerId: 1,
    playerCode: 1001,
    playerName: 'Test Player',
    playerPosition,
    teamPosition: playerPosition,
    teamSlotIndex: 0,
    isSub: false,
    onLoanTo: null,
    onLoanFrom: null,
    onLoanStart: null,
    assignedAt: '2026-08-01T00:00:00Z',
});

/** The DC stat points processing stores for one player in GAMEWEEK. */
const storedDc = (position: CustomPosition, ...matches: Partial<FplPlayerGameweekData>[]) => {
    const season: FplPlayerSeasonData = {
        history: matches.map((m) => ({ ...NOTHING_HAPPENED, ...m })),
        history_past: [],
        fixtures: [],
    };
    const result = generateGameweekData([rosterPlayer(position)], { 1: season }, GAMEWEEK);
    return result[1][GAMEWEEK].stats.defensiveContribution;
};

describe('the defensive contribution stat stored for a squad slot', () => {
    it('is our CBIT count for a defender, not FPL’s total', () => {
        expect(storedDc('cb', BUSY_MATCH)).toBe(12); // 8 + 4, recoveries excluded, not 99
        expect(storedDc('fb', BUSY_MATCH)).toBe(12);
    });

    it('includes recoveries for a midfielder', () => {
        expect(storedDc('mid', BUSY_MATCH)).toBe(18); // 8 + 4 + 6
    });

    it('adds up both matches of a double gameweek', () => {
        expect(storedDc('cb', BUSY_MATCH, BUSY_MATCH)).toBe(24);
    });

    it('is zero for a player who did nothing defensive', () => {
        expect(storedDc('mid', { defensive_contribution: 5 })).toBe(0);
    });
});
