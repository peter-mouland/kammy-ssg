/* Location: app/cup/lib/cup-fixtures.test.ts */

import { describe, expect, it } from 'vitest';
import type { FplFixtureData, FplTeam, GameWeekData } from '../../_shared/lib/fpl/fpl-types';
import { buildCupFixtures, buildCupStageGameweeks, buildStageFixturesByTeamCode } from './cup-fixtures';

const TEAMS = [
    { id: 1, code: 3, short_name: 'ARS' },
    { id: 2, code: 8, short_name: 'CHE' },
    { id: 3, code: 14, short_name: 'LIV' },
] as unknown as FplTeam[];

const FIXTURES = [
    {
        event: 24,
        team_h: 1,
        team_a: 2,
        team_h_difficulty: 3,
        team_a_difficulty: 4,
        kickoff_time: 'T1',
        started: true,
        finished: true,
        team_h_score: 2,
        team_a_score: 1,
    },
    {
        event: 24,
        team_h: 3,
        team_a: 1,
        team_h_difficulty: 4,
        team_a_difficulty: 5,
        kickoff_time: 'T2',
        started: false,
        finished: false,
        team_h_score: 0,
        team_a_score: 0,
    },
    {
        event: 25,
        team_h: 2,
        team_a: 3,
        team_h_difficulty: 4,
        team_a_difficulty: 3,
        kickoff_time: 'T3',
        started: false,
        finished: false,
        team_h_score: 0,
        team_a_score: 0,
    },
] as unknown as FplFixtureData[];

describe('buildCupFixtures', () => {
    it('returns only the requested gameweek, with team names resolved', () => {
        const result = buildCupFixtures(FIXTURES, TEAMS, 24);
        expect(result).toHaveLength(2);
        expect(result[0]).toMatchObject({ home: 'ARS', away: 'CHE' });
    });

    it('shows scores only once a fixture has started', () => {
        const [played, upcoming] = buildCupFixtures(FIXTURES, TEAMS, 24);
        expect(played).toMatchObject({ homeScore: 2, awayScore: 1, finished: true });
        expect(upcoming).toMatchObject({ homeScore: null, awayScore: null, started: false });
    });
});

describe('buildStageFixturesByTeamCode', () => {
    it('maps non-contiguous stage gameweeks with double gameweeks and blanks per club', () => {
        // GW24 has Arsenal playing twice (home vs CHE, away at LIV); GW25 Arsenal has a blank; GW28 has no fixtures.
        const result = buildStageFixturesByTeamCode(FIXTURES, TEAMS, [24, 25, 28]);

        expect(result[3]).toEqual([
            {
                gameweek: 24,
                fixtures: [
                    { opponent: 'CHE', isHome: true, difficulty: 3 },
                    { opponent: 'LIV', isHome: false, difficulty: 5 },
                ],
            },
            { gameweek: 25, fixtures: [] },
            { gameweek: 28, fixtures: [] },
        ]);
        expect(result[8]).toEqual([
            { gameweek: 24, fixtures: [{ opponent: 'ARS', isHome: false, difficulty: 4 }] },
            { gameweek: 25, fixtures: [{ opponent: 'LIV', isHome: true, difficulty: 4 }] },
            { gameweek: 28, fixtures: [] },
        ]);
    });
});

describe('buildCupStageGameweeks', () => {
    const events = [
        { fplEvent: { id: 24, finished: true }, end: new Date('2026-01-10T11:00:00Z') },
        { fplEvent: { id: 26, finished: false }, end: new Date('2026-02-01T11:00:00Z') },
    ] as unknown as GameWeekData[];

    it('labels two-legged knockout columns with leg numbers and marks completed legs', () => {
        const result = buildCupStageGameweeks(
            { stage: 'r16', leg: 2, gameweek: 26, playersRequired: 4, twoLegged: true },
            [24, 26],
            events,
            new Date('2026-01-20T12:00:00Z'),
        );

        expect(result).toEqual([
            { gameweek: 24, label: 'L1 · GW24', isCurrent: false, isCompleted: true },
            { gameweek: 26, label: 'L2 · GW26', isCurrent: true, isCompleted: false },
        ]);
    });

    it('labels league stage columns with GW numbers', () => {
        const result = buildCupStageGameweeks(
            { stage: 'league', leg: 1, gameweek: 26, playersRequired: 4, twoLegged: false },
            [24, 26],
            events,
            new Date('2026-01-20T12:00:00Z'),
        );

        expect(result.map((g) => g.label)).toEqual(['GW24', 'GW26']);
    });
});
