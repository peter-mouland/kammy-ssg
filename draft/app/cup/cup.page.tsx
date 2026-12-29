/* Location: app/cup/cup.page.tsx */

import { Link, useLoaderData, useSearchParams } from 'react-router';
import { PageHeader } from '../_shared/components/page-header';
import { SelectUser } from '../_shared/components/select-user';
import { setUserSelection } from '../_shared/features/user-selection/user-selection.utils';
import { CupFixtures } from './components/cup-fixtures';
import styles from './cup.module.css';
import type { CupMatchupSide } from './lib/cup-matchups';
import { CUP_STAGES } from './lib/cup-rules';
import type { CupOverviewRow, CupPageData, CupRevealedPick } from './types/cup-page-types';

function GameweekSelector({ data }: { data: CupPageData }) {
    const [searchParams, setSearchParams] = useSearchParams();
    if (data.gameweekOptions.length === 0) return null;
    return (
        <label className={styles.selector}>
            <span className={styles.selectorLabel}>Round</span>
            <select
                className={styles.select}
                value={data.selectedGameweek}
                onChange={(event) => {
                    const next = new URLSearchParams(searchParams);
                    next.set('gameweek', event.target.value);
                    setSearchParams(next);
                }}
            >
                {data.gameweekOptions.map((option) => (
                    <option key={option.gameweek} value={option.gameweek}>
                        {option.label}
                    </option>
                ))}
            </select>
        </label>
    );
}

function RevealedPicksList({ picks, className }: { picks: CupRevealedPick[] | null | undefined; className?: string }) {
    if (!picks || picks.length === 0) return null;
    return (
        <ul className={className ? `${styles.revealedPicks} ${className}` : styles.revealedPicks}>
            {picks.map((pick, index) => (
                <li key={`${index}-${pick.code}`} className={styles.revealedPick}>
                    #{index + 1} {pick.name} ({pick.points})
                </li>
            ))}
        </ul>
    );
}

/** One status cell for every cup table, so they cannot drift apart. */
function SubmissionStatus({
    visibility,
    points,
    picks,
    isAutopick,
}: {
    visibility: CupOverviewRow['visibility'];
    points?: number | null;
    picks?: CupRevealedPick[] | null;
    isAutopick?: boolean;
}) {
    if (visibility === 'revealed') {
        return (
            <div className={styles.revealedCell}>
                <div className={styles.revealedHeader}>
                    <span className={styles.revealed}>{points ?? 0} pts</span>
                    {isAutopick && <span className={styles.autopickBadge}>Auto-generated</span>}
                </div>
                <RevealedPicksList picks={picks} />
            </div>
        );
    }
    if (visibility === 'submitted_hidden') {
        return <span className={styles.hidden}>🔒 Hidden until deadline</span>;
    }
    return <span className={styles.pending}>Not submitted</span>;
}

function StatusCell({ row }: { row: CupOverviewRow }) {
    return (
        <SubmissionStatus
            visibility={row.visibility}
            points={row.points}
            picks={row.picks}
            isAutopick={row.isAutopick}
        />
    );
}

function sideScore(points: number | null, aggregate: number | null): string {
    if (aggregate !== null) return `${points ?? 0} (agg ${aggregate})`;
    return points === null ? '–' : String(points);
}

function MatchupSidePicks({ side, align }: { side: CupMatchupSide; align: 'home' | 'away' }) {
    const hasPicks = (side.picks?.length ?? 0) > 0;
    if (!hasPicks && !side.isAutopick) return null;
    const sideClass = align === 'home' ? styles.home : styles.away;
    return (
        <div className={`${styles.matchupSidePicks} ${sideClass}`}>
            {side.isAutopick && <span className={styles.autopickBadge}>Auto-generated</span>}
            <RevealedPicksList picks={side.picks} className={sideClass} />
        </div>
    );
}

function StageMatchups({ data }: { data: CupPageData }) {
    const label = data.round ? CUP_STAGES[data.round.stage].label : '';
    if (data.stageMatchups.length === 0) {
        return (
            <p className={styles.notice}>
                The {label} draw hasn't been generated yet — an admin can create it from the cup admin page.
            </p>
        );
    }
    return (
        <ul className={styles.matchupList}>
            {data.stageMatchups.map((matchup) => {
                const hasDetails =
                    (matchup.home.picks?.length ?? 0) > 0 ||
                    (matchup.away.picks?.length ?? 0) > 0 ||
                    matchup.home.isAutopick ||
                    matchup.away.isAutopick;
                return (
                    <li key={matchup.tie} className={styles.matchupCard}>
                        <div className={styles.matchup}>
                            <span
                                className={`${styles.matchupName} ${matchup.winner && matchup.winner === matchup.home.manager ? styles.matchupWinner : ''}`}
                            >
                                {matchup.home.name}
                            </span>
                            <span className={styles.matchupScore}>
                                {sideScore(matchup.home.points, matchup.home.aggregate)}
                            </span>
                            <span className={styles.vs}>v</span>
                            <span className={styles.matchupScore}>
                                {sideScore(matchup.away.points, matchup.away.aggregate)}
                            </span>
                            <span
                                className={`${styles.matchupName} ${matchup.winner && matchup.winner === matchup.away.manager ? styles.matchupWinner : ''}`}
                            >
                                {matchup.away.name}
                            </span>
                        </div>
                        {hasDetails && (
                            <div className={styles.matchupPicks}>
                                <MatchupSidePicks side={matchup.home} align="home" />
                                <MatchupSidePicks side={matchup.away} align="away" />
                            </div>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}

function LeagueTables({ data }: { data: CupPageData }) {
    return (
        <>
            {data.leagueTables.map((league) => (
                <section key={league.name} className={styles.qualifiers}>
                    <h2 className={styles.sectionTitle}>{league.name}</h2>
                    <table className={styles.table}>
                        <thead>
                            <tr>
                                <th className={styles.headerCell}>Pos</th>
                                <th className={styles.headerCell}>Manager</th>
                                <th className={styles.headerCell}>Overall</th>
                                <th className={styles.headerCell}>Pts</th>
                                <th className={styles.headerCell}>Status</th>
                            </tr>
                        </thead>
                        <tbody>
                            {league.entries.map((entry, index) => (
                                <tr key={entry.manager}>
                                    <td className={styles.cell}>{index + 1}</td>
                                    <td className={styles.cell}>
                                        <span className={styles.managerName}>{entry.userName}</span>
                                        <span className={styles.teamName}>{entry.teamName}</span>
                                    </td>
                                    <td className={styles.cell}>
                                        {entry.disqualified ? 'DQ' : entry.rank ? `#${entry.rank}` : '–'}
                                    </td>
                                    <td className={styles.cell}>{entry.points}</td>
                                    <td className={styles.cell}>
                                        <SubmissionStatus
                                            visibility={entry.visibility}
                                            points={entry.gameweekPoints}
                                            picks={entry.picks}
                                            isAutopick={entry.isAutopick}
                                        />
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </section>
            ))}
        </>
    );
}

function QualifiersTable({ data }: { data: CupPageData }) {
    if (data.qualifiers.length === 0) return null;
    return (
        <section className={styles.qualifiers}>
            <h2 className={styles.sectionTitle}>Qualifiers (Round of 16)</h2>
            <ol className={styles.qualifierList}>
                {data.qualifiers.map((qualifier) => (
                    <li key={qualifier.manager} className={styles.qualifierItem}>
                        <span className={styles.qualifierRank}>{qualifier.rank}</span>
                        <span className={styles.qualifierName}>{qualifier.userName}</span>
                    </li>
                ))}
            </ol>
        </section>
    );
}

export function CupPage() {
    const data = useLoaderData<CupPageData>();
    const [searchParams, setSearchParams] = useSearchParams();
    const stageLabel = data.round ? CUP_STAGES[data.round.stage].label : null;
    const isKnockout = !!data.round && data.round.stage !== 'league';

    function handleUserChange(userId: string) {
        setUserSelection(userId, false); // persist to the cookie so /cup/submit sees it
        const next = new URLSearchParams(searchParams);
        next.set('userId', userId);
        setSearchParams(next);
    }

    const subTitle = stageLabel
        ? `${stageLabel}${data.round?.twoLegged ? ` · Leg ${data.round.leg}` : ''} · GW${data.gameweek}`
        : undefined;

    return (
        <div className={styles.page}>
            <PageHeader
                title="Cup"
                subTitle={subTitle}
                actions={
                    <div className={styles.headerActions}>
                        <SelectUser
                            users={data.userTeams}
                            selectedUser={data.selectedUserId}
                            handleUserChange={handleUserChange}
                        />
                        <GameweekSelector data={data} />
                        <Link to={`/cup/submit?gameweek=${data.selectedGameweek}`} className={styles.submitLink}>
                            Submit my team
                        </Link>
                    </div>
                }
            />

            <CupFixtures fixtures={data.fixtures} gameweek={data.selectedGameweek} />

            {data.hasConfig ? (
                isKnockout ? (
                    <StageMatchups data={data} />
                ) : data.leagueTables.length > 0 ? (
                    <LeagueTables data={data} />
                ) : (
                    <>
                        <p className={styles.notice}>
                            The leagues haven't been generated yet, so everyone is in one table. An admin can draw them
                            from the cup admin page.
                        </p>
                        <table className={styles.table}>
                            <thead>
                                <tr>
                                    <th className={styles.headerCell}>Manager</th>
                                    <th className={styles.headerCell}>Division</th>
                                    <th className={styles.headerCell}>Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.rows.map((row) => (
                                    <tr key={row.manager}>
                                        <td className={styles.cell}>
                                            <span className={styles.managerName}>{row.userName}</span>
                                            <span className={styles.teamName}>{row.teamName}</span>
                                        </td>
                                        <td className={styles.cell}>{row.division}</td>
                                        <td className={styles.cell}>
                                            <StatusCell row={row} />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </>
                )
            ) : (
                <p className={styles.notice}>
                    The cup isn't set up for this gameweek yet. An admin needs to map the cup stages to gameweeks.
                </p>
            )}

            {!isKnockout && <QualifiersTable data={data} />}
        </div>
    );
}

export default CupPage;
