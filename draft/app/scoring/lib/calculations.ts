/* Location: app/scoring/lib/calculations.ts */

import type { CustomPosition } from '../../_shared/types/league-types';
import type { PlayerGameweekStatsData, Points } from '../../_shared/types/performance-types';
import { POSITION_RULES } from './rules';
import { isStatRelevant } from './utils';

const baselineStats: Points = {
    appearance: 0,
    goals: 0,
    assists: 0,
    cleanSheets: 0,
    yellowCards: 0,
    redCards: 0,
    saves: 0,
    penaltiesSaved: 0,
    goalsConceded: 0,
    defensiveContribution: 0,
    total: 0,
};

/** The raw components behind the defensive-contribution metric. */
export type DefensiveComponents = Pick<
    PlayerGameweekStatsData,
    'clearancesBlocksInterceptions' | 'tackles' | 'recoveries'
>;

/**
 * Count a match's defensive actions, using OUR custom position to decide the metric:
 * CBIT (clearances+blocks+interceptions+tackles) for defenders, CBIRT (+ recoveries)
 * for midfielders.
 *
 * This is the number the scoring rule is applied to, so it is also the number the DC
 * column should show. We do NOT use FPL's aggregate `defensive_contribution`, which
 * bakes in FPL's own position and is wrong whenever our position disagrees with FPL's
 * (e.g. Matheus Nunes).
 *
 * Only cb, fb and mid have a defensive-contribution rule, so mid is the only position
 * that counts recoveries. If wa/ca ever gain a rule, revisit whether they should too.
 */
export function calculateDefensiveActions(stats: DefensiveComponents, position: CustomPosition): number {
    const cbit = (stats.clearancesBlocksInterceptions || 0) + (stats.tackles || 0);
    return position === 'mid' ? cbit + (stats.recoveries || 0) : cbit;
}

/**
 * Calculate defensive-contribution points for a single match: the rule's points for
 * every full multiple of `every` (a CB with 24 scores 2 × 1pt). Always one match at a
 * time -- two matches of a double gameweek are never added together first.
 */
export function calculateDefensiveContribution(stats: DefensiveComponents, position: CustomPosition): number {
    const rule = POSITION_RULES[position];
    if (!('defensiveContribution' in rule)) return 0;

    const { every, points } = rule.defensiveContribution;
    return Math.floor(calculateDefensiveActions(stats, position) / every) * points;
}
/**
 * Calculate appearance points based on minutes played
 */
export function calculateAppearancePoints(appearance: number, position: CustomPosition): number {
    if (appearance === 0) return 0;
    return appearance < 45
        ? POSITION_RULES[position].appearance.under45Min
        : POSITION_RULES[position].appearance.over45Min;
}

/**
 * Calculate goal points based on position
 */
export function calculateGoalPoints(goals: number, position: CustomPosition): number {
    return goals * POSITION_RULES[position].goalPoints;
}

/**
 * Calculate assist points (same for all positions)
 */
export function calculateAssistPoints(assists: number, position: CustomPosition): number {
    return assists * POSITION_RULES[position].assists;
}

/**
 * Calculate clean sheet points based on position
 */
export function calculateCleanSheetPoints(cleanSheets: number, position: CustomPosition): number {
    const rule = POSITION_RULES[position];
    if (!('cleanSheetPoints' in rule)) return 0;

    return cleanSheets * (rule.cleanSheetPoints || 0);
}

/**
 * Calculate yellow card penalty (same for all positions)
 */
export function calculateYellowCardPenalty(yellowCards: number, position: CustomPosition): number {
    return yellowCards * POSITION_RULES[position].yellowCard;
}

/**
 * Calculate red card penalty based on position
 */
export function calculateRedCardPenalty(redCards: number, position: CustomPosition): number {
    const rule = POSITION_RULES[position];
    return redCards * rule.redCardPenalty;
}

/**
 * Calculate saves bonus (goalkeepers only)
 */
export function calculateSavesBonus(saves: number, position: CustomPosition): number {
    if (position !== 'gk') return 0;

    const rule = POSITION_RULES.gk;
    if (saves <= rule.savesThreshold) return 0;
    return Math.floor(saves / rule.savesRatio);
}

/**
 * Calculate penalties saved (goalkeepers only)
 */
export function calculatePenaltiesSaved(saved: number, position: CustomPosition): number {
    const rule = POSITION_RULES[position];
    if (!('penaltiesSaved' in rule)) return 0;

    return saved * rule.penaltiesSaved;
}

/**
 * Calculate goals conceded penalty for defenders and goalkeepers
 */
export function calculateGoalsConcededPenalty(goalsConceded: number, position: CustomPosition): number {
    const rule = POSITION_RULES[position];

    if (!('goalsConcededPenalty' in rule)) return 0;

    if (goalsConceded === 0) return 0; // i.e. do not give a point for having a clean sheet
    return goalsConceded * rule.goalsConcededPenalty + 1;
}

/**
 * Calculate total custom points for a player's gameweek performance
 */
export function calculateGameweekPoints(gws: PlayerGameweekStatsData[], position: CustomPosition): Points {
    const points = gws.reduce(
        (acc, stats) => {
            const breakdown: Points = {
                appearance: acc.appearance + calculateAppearancePoints(stats.appearance, position),
                goals: acc.goals + calculateGoalPoints(stats.goals, position),
                assists: acc.assists + calculateAssistPoints(stats.assists, position),
                cleanSheets: acc.cleanSheets + calculateCleanSheetPoints(stats.cleanSheets, position),
                yellowCards: acc.yellowCards + calculateYellowCardPenalty(stats.yellowCards, position),
                redCards: acc.redCards + calculateRedCardPenalty(stats.redCards, position),
                saves: acc.saves + calculateSavesBonus(stats.saves, position),
                penaltiesSaved: acc.penaltiesSaved + calculatePenaltiesSaved(stats.penaltiesSaved, position),
                goalsConceded: acc.goalsConceded + calculateGoalsConcededPenalty(stats.goalsConceded, position),
                defensiveContribution: acc.defensiveContribution + calculateDefensiveContribution(stats, position),
                total: 0,
            };

            return breakdown;
        },
        {
            appearance: 0,
            goals: 0,
            assists: 0,
            cleanSheets: 0,
            yellowCards: 0,
            redCards: 0,
            saves: 0,
            penaltiesSaved: 0,
            goalsConceded: 0,
            defensiveContribution: 0,
            total: 0,
        },
    );

    // Calculate total points
    points.total = Object.entries(points)
        .filter(([key]) => key !== 'total')
        .reduce((sum, [, value]) => sum + value, 0);

    return points;
}

/**
 * Calculate season total points from gameweek data
 */
export function calculateSeasonPoints(
    gameweekStats: PlayerGameweekStatsData[],
    position: CustomPosition,
): { points: Points; stats: Points } {
    const points = { ...baselineStats };
    const stats = { ...baselineStats };

    // Sum up all gameweek breakdowns
    gameweekStats.forEach((gwStats) => {
        const gwBreakdown = calculateGameweekPoints([gwStats], position);

        Object.entries(gwBreakdown).forEach(([key, value]) => {
            if (key !== 'total') {
                (points as any)[key] += value;
                (stats as any)[key] +=
                    // The DC stat is our own count for our position, not FPL's
                    // `defensiveContribution`, so the number shown is the one that was scored.
                    key === 'defensiveContribution'
                        ? calculateDefensiveActions(gwStats, position)
                        : gwStats[key as keyof PlayerGameweekStatsData] || 0;
            }
        });
    });

    // Calculate season total
    points.total = Object.entries(points)
        .filter(([key]) => key !== 'total')
        .reduce((sum, [, value]) => sum + value, 0);

    return { points, stats };
}

const pts = (n: number) => `${n}${n === 1 ? 'pt' : 'pts'}`;
const games = (n: number) => `${n} ${n === 1 ? 'game' : 'games'}`;

/**
 * Explain defensive-contribution points match by match, because the rule is applied to
 * each match on its own: "1 game × 1pt, 1 game × 2pts (every 10 in a match = 1pt)".
 */
function describeDefensiveContribution(gameweeks: DefensiveComponents[], position: CustomPosition): string {
    const rule = POSITION_RULES[position];
    if (!('defensiveContribution' in rule)) return 'Not applicable for this position';

    const gamesByPoints = new Map<number, number>();
    for (const gameweek of gameweeks) {
        const earned = calculateDefensiveContribution(gameweek, position);
        if (earned > 0) gamesByPoints.set(earned, (gamesByPoints.get(earned) || 0) + 1);
    }

    const tiers = [...gamesByPoints.entries()]
        .sort(([a], [b]) => a - b)
        .map(([earned, count]) => `${games(count)} × ${pts(earned)}`);
    const { every, points } = rule.defensiveContribution;

    return `${tiers.length ? tiers.join(', ') : 'No games'} (every ${every} in a match = ${pts(points)})`;
}

/**
 * Get full breakdown with detailed formulas and relevance info
 */
export function getFullBreakdown(
    gameweeks: any[],
    position: CustomPosition,
    { points, stats }: { points: Points; stats: Points },
) {
    const rules = POSITION_RULES[position.toLowerCase() as keyof typeof POSITION_RULES] || {};

    const gcByGameCount = gameweeks
        .sort((a, b) => (a.goals_conceded < b.goals_conceded ? -1 : 1))
        .reduce(
            (acc, v) => ({
                ...acc,
                [v.goals_conceded]: acc[v.goals_conceded] ? acc[v.goals_conceded] + 1 : 1,
            }),
            {},
        );

    const savesByGameCount = gameweeks
        .sort((a, b) => (a.saves < b.saves ? -1 : 1))
        .reduce(
            (acc, v) => ({
                ...acc,
                [v.saves]: acc[v.saves] ? acc[v.saves] + 1 : 1,
            }),
            {},
        );

    return {
        appearance: {
            label: 'Appearance',
            stat: stats.appearance,
            points: points.appearance || 0,
            formula: [
                `${gameweeks.filter((g) => g.appearance >= 45).length} games (45+ min) × ${rules.appearance?.over45Min || 0}pts`,
                `${gameweeks.filter((g) => g.appearance > 0 && g.appearance < 45).length} games (<45 min) × ${
                    rules.appearance?.under45Min || 0
                }pt`,
            ],
            isRelevant: true,
        },
        goals: {
            label: 'Goals',
            stat: stats.goals,
            points: points.goals || 0,
            formula: `${stats.goals} × ${rules.goalPoints || 0} pts`,
            isRelevant: true,
        },
        assists: {
            label: 'Assists',
            stat: stats.assists,
            points: points.assists || 0,
            formula: `${stats.assists} × ${rules.assists || 0} pts`,
            isRelevant: true,
        },
        cleanSheets: {
            label: 'Clean Sheets',
            stat: stats.cleanSheets,
            points: points.cleanSheets || 0,
            formula: isStatRelevant('cleanSheets', position)
                ? `${stats.cleanSheets} × ${rules.cleanSheetPoints || 0} pts`
                : 'Not applicable for this position',
            isRelevant: isStatRelevant('cleanSheets', position),
        },
        yellowCards: {
            label: 'Yellow Cards',
            stat: stats.yellowCards,
            points: points.yellowCards || 0,
            formula: `${stats.yellowCards} × ${rules.yellowCard || 0} pts`,
            isRelevant: true,
        },
        redCards: {
            label: 'Red Cards',
            stat: stats.redCards,
            points: points.redCards || 0,
            formula: `${stats.redCards} × ${rules.redCardPenalty || 0} pts`,
            isRelevant: true,
        },
        saves: {
            label: 'Saves',
            stat: stats.saves,
            points: points.saves || 0,
            formula: isStatRelevant('saves', position)
                ? `${Object.entries(savesByGameCount)
                      .map(([saves, count]) => `${count} games with ${saves} saves`)
                      .join(', ')}`
                : 'Not applicable for this position',
            isRelevant: isStatRelevant('saves', position),
        },
        penaltiesSaved: {
            label: 'Penalties Saved',
            stat: stats.penaltiesSaved,
            points: points.penaltiesSaved || 0,
            formula: isStatRelevant('penaltiesSaved', position)
                ? `${stats.penaltiesSaved} × ${'penaltiesSaved' in rules ? rules.penaltiesSaved : 0} pts`
                : 'Not applicable for this position',
            isRelevant: isStatRelevant('penaltiesSaved', position),
        },
        goalsConceded: {
            label: 'Goals Conceded',
            stat: stats.goalsConceded,
            points: points.goalsConceded || 0,
            formula: isStatRelevant('goalsConceded', position)
                ? `${Object.entries(gcByGameCount)
                      .map(([gc, count]) => `${count} games with ${gc} goals conceded`)
                      .join(', ')}`
                : 'Not applicable for this position',
            isRelevant: isStatRelevant('goalsConceded', position),
        },
        defensiveContribution: {
            label: 'Defensive Contribution',
            stat: stats.defensiveContribution,
            points: points.defensiveContribution || 0,
            formula: describeDefensiveContribution(gameweeks, position.toLowerCase() as CustomPosition),
            isRelevant: isStatRelevant('defensiveContribution', position),
        },
        total: {
            label: 'Total',
            stat: stats.total,
            points: points.total || 0,
            formula: 'Sum of all point categories',
            isRelevant: true,
        },
    };
}
