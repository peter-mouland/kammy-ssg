/* Location: app/cup/components/cup-stage-fixture-strip.tsx */

import type { CupStageGameweekInfo, CupStageMatch, CupStageTeamGameweek } from '../lib/cup-fixtures';
import styles from './cup-stage-fixture-strip.module.css';

const DIFFICULTY_CLASS: Record<number, string | undefined> = {
    1: styles.difficulty1,
    2: styles.difficulty2,
    3: styles.difficulty3,
    4: styles.difficulty4,
    5: styles.difficulty5,
};

function gridModifier(count: number): string {
    if (count <= 1) return styles.cols1;
    if (count === 2) return styles.cols2;
    if (count === 3) return styles.cols3;
    return styles.cols4;
}

/** Uppercase for home ("ARS"), lowercase for away ("ars"), matching Transfers' FixtureStrip. */
export function formatCupStageMatch(match: CupStageMatch): string {
    return match.isHome ? match.opponent.toUpperCase() : match.opponent.toLowerCase();
}

function describeCupStageMatch(gw: CupStageGameweekInfo, match: CupStageMatch): string {
    const venue = match.isHome ? 'at home' : 'away';
    const status = gw.isCompleted ? ' (completed)' : '';
    return `${gw.label}: ${match.opponent.toUpperCase()} ${venue}, difficulty ${match.difficulty}${status}`;
}

interface CupStageFixtureHeaderProps {
    stageGameweeks: CupStageGameweekInfo[];
}

/** Column headers aligned above every player's `CupStageFixtureStrip`. */
export function CupStageFixtureHeader({ stageGameweeks }: CupStageFixtureHeaderProps) {
    if (stageGameweeks.length === 0) return null;

    return (
        <div className={`${styles.strip} ${gridModifier(stageGameweeks.length)}`}>
            {stageGameweeks.map((gw) => (
                <div
                    key={gw.gameweek}
                    className={`${styles.headerCell} ${gw.isCurrent ? styles.currentHeader : ''} ${
                        gw.isCompleted ? styles.completedHeader : ''
                    }`}
                >
                    <span className={styles.headerLabel}>{gw.label}</span>
                    {gw.isCompleted && <span className={styles.doneBadge}>Done</span>}
                </div>
            ))}
        </div>
    );
}

interface CupStageFixtureStripProps {
    stageGameweeks: CupStageGameweekInfo[];
    teamGameweeks: CupStageTeamGameweek[] | undefined;
}

/**
 * One player's club fixtures across every gameweek in the viewed cup stage.
 * Completed legs render greyed out; the active round column is highlighted;
 * doubles stack vertically and blanks render a muted dash.
 */
export function CupStageFixtureStrip({ stageGameweeks, teamGameweeks }: CupStageFixtureStripProps) {
    if (stageGameweeks.length === 0) return null;

    const fixturesByGameweek = new Map(teamGameweeks?.map((slot) => [slot.gameweek, slot.fixtures]) ?? []);

    return (
        <div className={`${styles.strip} ${gridModifier(stageGameweeks.length)}`}>
            {stageGameweeks.map((gw) => {
                const matches = fixturesByGameweek.get(gw.gameweek);
                const cellClass = `${styles.gameweekCell} ${gw.isCurrent ? styles.currentCell : ''} ${
                    gw.isCompleted ? styles.completedCell : ''
                }`;

                if (!matches) {
                    return (
                        <div key={gw.gameweek} className={cellClass}>
                            <span className={styles.unknown}>–</span>
                        </div>
                    );
                }

                if (matches.length === 0) {
                    return (
                        <div key={gw.gameweek} className={cellClass}>
                            <span className={`${styles.fixture} ${styles.blank}`} title={`No game in ${gw.label}`}>
                                –
                            </span>
                        </div>
                    );
                }

                return (
                    <div key={gw.gameweek} className={cellClass}>
                        {matches.map((match) => (
                            <span
                                key={`${match.opponent}-${match.isHome}`}
                                className={`${styles.fixture} ${
                                    gw.isCompleted
                                        ? styles.completedFixture
                                        : (DIFFICULTY_CLASS[match.difficulty] ?? '')
                                }`}
                                title={describeCupStageMatch(gw, match)}
                            >
                                {formatCupStageMatch(match)}
                            </span>
                        ))}
                    </div>
                );
            })}
        </div>
    );
}
