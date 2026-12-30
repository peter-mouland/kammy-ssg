/* Location: app/cup/lib/cup-fixtures.ts */

import { now as clockNow } from '../../_shared/lib/clock';
import type { FplFixtureData, FplTeam, GameWeekData } from '../../_shared/lib/fpl/fpl-types';
import type { CupRound } from '../types/cup-types';
import { isDeadlinePassed } from './cup-deadlines';

/** One match from a club's point of view, matching Transfers' fixture pill format. */
export interface CupStageMatch {
    opponent: string;
    isHome: boolean;
    difficulty: number;
}

/** Metadata for one gameweek column in the cup submit stage fixture strip. */
export interface CupStageGameweekInfo {
    gameweek: number;
    /** Accessible column label, e.g. "GW21" for league/final or "L1 · GW24" for knockouts. */
    label: string;
    /** Optional leg prefix ("L1" / "L2") for two-legged knockout headers so they fit narrow columns. */
    legLabel?: string;
    isCurrent: boolean;
    isCompleted: boolean;
}

/** A club's matches in one stage gameweek: empty for a blank, two+ for a double. */
export interface CupStageTeamGameweek {
    gameweek: number;
    fixtures: CupStageMatch[];
}

export type CupStageFixturesByTeamCode = Record<number, CupStageTeamGameweek[]>;

/**
 * Column metadata for every gameweek in the viewed cup stage.
 * A leg counts as completed once its deadline has passed according to the app clock
 * (never `fplEvent.finished`, which is frozen in captured season fixtures).
 */
export function buildCupStageGameweeks(
    round: CupRound,
    stageGameweeks: number[],
    events: GameWeekData[],
    now: Date = clockNow(),
): CupStageGameweekInfo[] {
    const eventById = new Map(events.map((event) => [event.fplEvent.id, event]));
    return stageGameweeks.map((gameweek, index) => {
        const event = eventById.get(gameweek);
        const isCompleted = event ? isDeadlinePassed(event, now) : false;
        const legLabel = round.twoLegged ? `L${index + 1}` : undefined;
        const label = legLabel ? `${legLabel} · GW${gameweek}` : `GW${gameweek}`;
        return {
            gameweek,
            label,
            ...(legLabel ? { legLabel } : {}),
            isCurrent: gameweek === round.gameweek,
            isCompleted,
        };
    });
}

/**
 * Each club's fixtures across an arbitrary (possibly non-contiguous) list of
 * cup stage gameweeks, keyed by FPL team `code`. Every club gets one slot per
 * stage gameweek in exact order so blanks show as empty slots and doubles stack.
 */
export function buildStageFixturesByTeamCode(
    fixtures: FplFixtureData[],
    teams: FplTeam[],
    stageGameweeks: number[],
): CupStageFixturesByTeamCode {
    const teamsById = new Map(teams.map((team) => [team.id, team]));
    const indexByGameweek = new Map(stageGameweeks.map((gameweek, index) => [gameweek, index]));

    const byTeamCode: CupStageFixturesByTeamCode = {};
    for (const team of teams) {
        byTeamCode[team.code] = stageGameweeks.map((gameweek) => ({ gameweek, fixtures: [] }));
    }

    const inStage = fixtures
        .filter((fixture) => indexByGameweek.has(fixture.event))
        // FPL sends a null kick-off for undated matches despite the type.
        .sort((a, b) => (a.kickoff_time ?? '').localeCompare(b.kickoff_time ?? ''));

    for (const fixture of inStage) {
        const slotIndex = indexByGameweek.get(fixture.event);
        if (slotIndex === undefined) continue;
        addStageFixture(byTeamCode, teamsById, fixture, slotIndex, true);
        addStageFixture(byTeamCode, teamsById, fixture, slotIndex, false);
    }

    return byTeamCode;
}

function addStageFixture(
    byTeamCode: CupStageFixturesByTeamCode,
    teamsById: Map<number, FplTeam>,
    fixture: FplFixtureData,
    slotIndex: number,
    isHome: boolean,
) {
    const team = teamsById.get(isHome ? fixture.team_h : fixture.team_a);
    const opponent = teamsById.get(isHome ? fixture.team_a : fixture.team_h);
    const slot = team ? byTeamCode[team.code]?.[slotIndex] : undefined;
    if (!slot) return;
    slot.fixtures.push({
        opponent: opponent?.short_name ?? '?',
        isHome,
        difficulty: isHome ? fixture.team_h_difficulty : fixture.team_a_difficulty,
    });
}
