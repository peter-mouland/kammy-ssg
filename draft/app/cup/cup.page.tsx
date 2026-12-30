/* Location: app/cup/cup.page.tsx */

import { useState } from 'react';
import { Link, useLoaderData, useSearchParams } from 'react-router';
import { PageHeader } from '../_shared/components/page-header';
import { SelectUser } from '../_shared/components/select-user';
import { setUserSelection } from '../_shared/features/user-selection/user-selection.utils';
import styles from './cup.module.css';
import type { CupMatchupSide } from './lib/cup-matchups';
import { CUP_STAGES } from './lib/cup-rules';
import type { CupManagerRoundSummary, CupPageData, CupRevealedPick, CupStageTab } from './types/cup-page-types';
import type { CupStageId } from './types/cup-types';

interface LeagueRowModel {
    manager: string;
    userName: string;
    teamName: string;
    subtitle?: string;
    points: number;
    disqualified: boolean;
    rounds: CupManagerRoundSummary[];
}

function StageTabs({
    tabs,
    activeStage,
    onSelectStage,
}: {
    tabs: CupStageTab[];
    activeStage: CupStageId | null;
    onSelectStage: (stage: CupStageId) => void;
}) {
    if (tabs.length === 0) return null;
    return (
        <div className={styles.stageTabs} role="tablist" aria-label="Cup stages">
            {tabs.map((tab) => {
                const isActive = tab.stage === activeStage;
                return (
                    <button
                        key={tab.stage}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        className={`${styles.stageTab} ${isActive ? styles.stageTabActive : ''} ${tab.hasDraw ? '' : styles.stageTabPending}`}
                        onClick={() => onSelectStage(tab.stage)}
                    >
                        {tab.label}
                    </button>
                );
            })}
        </div>
    );
}

function PickChips({ picks }: { picks: CupRevealedPick[] | null | undefined }) {
    if (!picks || picks.length === 0) return null;
    return (
        <ul className={styles.pickChips}>
            {picks.map((pick, index) => (
                <li key={`${index}-${pick.code}`} className={styles.pickChip}>
                    <span className={styles.pickLabel}>
                        <span className={styles.pickRank}>#{index + 1}</span>{' '}
                        <span className={styles.pickName}>{pick.name}</span>
                    </span>
                    <span className={`${styles.pickPoints} ${pick.points === 0 ? styles.pickPointsZero : ''}`}>
                        {pick.points}
                    </span>
                </li>
            ))}
        </ul>
    );
}

function RoundBreakdown({ round }: { round: CupManagerRoundSummary }) {
    if (round.visibility === 'not_submitted') {
        return (
            <div className={styles.roundRow}>
                <div className={styles.roundHeader}>
                    <span className={styles.roundLabelMuted}>GW{round.gameweek}</span>
                    <span className={styles.roundStatusMuted}>Not submitted</span>
                </div>
            </div>
        );
    }

    if (round.visibility === 'submitted_hidden') {
        return (
            <div className={styles.roundRow}>
                <div className={styles.roundHeader}>
                    <span className={styles.roundLabel}>GW{round.gameweek}</span>
                    <span className={styles.roundStatusHidden}>🔒 Submitted · hidden until deadline</span>
                </div>
            </div>
        );
    }

    return (
        <div className={styles.roundRow}>
            <div className={styles.roundHeader}>
                <div className={styles.roundTitleGroup}>
                    <span className={styles.roundLabel}>GW{round.gameweek}</span>
                    {round.isAutopick && <span className={styles.autopickBadge}>Auto-generated</span>}
                </div>
                <span className={styles.roundPoints}>{round.points ?? 0} pts</span>
            </div>
            <PickChips picks={round.picks} />
        </div>
    );
}

function RoundScoreCell({ round, isActive }: { round: CupManagerRoundSummary | undefined; isActive: boolean }) {
    if (!round || round.visibility === 'not_submitted') {
        return <span className={`${styles.gwCol} ${styles.scoreMuted}`}>–</span>;
    }
    if (round.visibility === 'submitted_hidden') {
        return (
            <span className={`${styles.gwCol} ${styles.scoreHidden}`} title="Submitted · hidden until deadline">
                🔒
            </span>
        );
    }
    return (
        <span className={`${styles.gwCol} ${isActive ? styles.scoreActive : styles.scoreValue}`}>
            {round.points ?? 0}
        </span>
    );
}

function LeagueCard({
    title,
    rows,
    leagueGameweeks,
    activeLeagueGameweek,
    selectedUserId,
    expandedKeys,
    showActivePicks,
    onToggleRow,
}: {
    title: string;
    rows: LeagueRowModel[];
    leagueGameweeks: number[];
    activeLeagueGameweek: number | null;
    selectedUserId: string | null;
    expandedKeys: Set<string>;
    showActivePicks: boolean;
    onToggleRow: (key: string) => void;
}) {
    return (
        <section className={styles.leagueCard}>
            <div className={styles.leagueCardHeader}>
                <h2 className={styles.leagueCardTitle}>{title}</h2>
                <div className={styles.scoreColumns}>
                    {leagueGameweeks.map((gw) => (
                        <span
                            key={gw}
                            className={`${styles.gwCol} ${styles.colHeader} ${gw === activeLeagueGameweek ? styles.colHeaderActive : ''}`}
                        >
                            GW{gw}
                        </span>
                    ))}
                    <span className={`${styles.totalCol} ${styles.colHeader} ${styles.colHeaderActive}`}>Tot</span>
                </div>
            </div>

            <div className={styles.leagueList}>
                {rows.map((row, index) => {
                    const rowKey = `${title}:${row.manager}`;
                    const isOpen = expandedKeys.has(rowKey);
                    const isMe = selectedUserId === row.manager;
                    const roundByGw = new Map(row.rounds.map((r) => [r.gameweek, r]));
                    const activeRound = activeLeagueGameweek !== null ? roundByGw.get(activeLeagueGameweek) : undefined;
                    const showSubtitle = Boolean(row.subtitle && row.subtitle !== row.userName);

                    return (
                        <div
                            key={row.manager}
                            className={`${styles.leagueItem} ${isMe ? styles.leagueItemSelected : ''}`}
                        >
                            <button
                                type="button"
                                aria-expanded={isOpen}
                                className={styles.managerRowButton}
                                onClick={() => onToggleRow(rowKey)}
                            >
                                <div className={styles.managerIdentity}>
                                    <span className={styles.leaguePos}>{index + 1}</span>
                                    <div className={styles.managerText}>
                                        <span className={styles.managerNameLine}>
                                            <span className={styles.managerName}>{row.userName}</span>
                                            {isMe && <span className={styles.youBadge}>You</span>}
                                            {row.disqualified && <span className={styles.dqBadge}>DQ</span>}
                                            <span className={styles.chevron} aria-hidden="true">
                                                {isOpen ? '▴' : '▾'}
                                            </span>
                                        </span>
                                        {showSubtitle && <span className={styles.teamName}>{row.subtitle}</span>}
                                    </div>
                                </div>
                                <div className={styles.scoreColumns}>
                                    {leagueGameweeks.map((gw) => (
                                        <RoundScoreCell
                                            key={gw}
                                            round={roundByGw.get(gw)}
                                            isActive={gw === activeLeagueGameweek}
                                        />
                                    ))}
                                    <span className={`${styles.totalCol} ${styles.totalPoints}`}>{row.points}</span>
                                </div>
                            </button>

                            {!isOpen &&
                                showActivePicks &&
                                activeRound?.visibility === 'revealed' &&
                                (activeRound.picks?.length ?? 0) > 0 && (
                                    <div className={styles.inlinePicksStrip}>
                                        {activeRound.isAutopick && (
                                            <span className={styles.autopickBadge}>Auto-generated</span>
                                        )}
                                        <PickChips picks={activeRound.picks} />
                                    </div>
                                )}

                            {isOpen && (
                                <div className={styles.expandedPanel}>
                                    {row.rounds.map((round) => (
                                        <RoundBreakdown key={round.gameweek} round={round} />
                                    ))}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </section>
    );
}

function LeagueStageView({ data }: { data: CupPageData }) {
    const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());
    const [showActivePicks, setShowActivePicks] = useState(false);

    function handleToggleRow(key: string) {
        setExpandedKeys((previous) => {
            const next = new Set(previous);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    }

    const standingByManager = new Map(data.standings.map((standing) => [standing.manager, standing]));
    const cards: { title: string; rows: LeagueRowModel[] }[] =
        data.leagueTables.length > 0
            ? data.leagueTables.map((league) => ({
                  title: league.name,
                  rows: league.entries.map((entry) => ({
                      manager: entry.manager,
                      userName: entry.userName,
                      teamName: entry.teamName,
                      subtitle: entry.teamName !== entry.userName ? entry.teamName : undefined,
                      points: entry.points,
                      disqualified: entry.disqualified,
                      rounds: entry.rounds,
                  })),
              }))
            : [
                  {
                      title: 'All Managers',
                      rows: [...data.rows]
                          .map((row) => {
                              const standing = standingByManager.get(row.manager);
                              return {
                                  manager: row.manager,
                                  userName: row.userName,
                                  teamName: row.teamName,
                                  subtitle: row.teamName !== row.userName ? row.teamName : undefined,
                                  points: standing?.points ?? 0,
                                  disqualified: standing?.disqualified ?? false,
                                  rank: standing?.rank ?? null,
                                  rounds: row.rounds,
                              };
                          })
                          .sort((a, b) => {
                              if (a.disqualified !== b.disqualified) return a.disqualified ? 1 : -1;
                              if (b.points !== a.points) return b.points - a.points;
                              if (a.rank !== b.rank) {
                                  if (a.rank === null) return 1;
                                  if (b.rank === null) return -1;
                                  return a.rank - b.rank;
                              }
                              return a.userName.localeCompare(b.userName);
                          }),
                  },
              ];

    const activeGw = data.activeLeagueGameweek;
    const hasRevealedActiveGw =
        activeGw !== null &&
        cards.some((card) =>
            card.rows.some((row) => row.rounds.some((r) => r.gameweek === activeGw && r.visibility === 'revealed')),
        );

    return (
        <div className={styles.leagueStage}>
            {data.leagueTables.length === 0 && (
                <p className={styles.notice}>
                    The leagues haven&apos;t been generated yet, so everyone is in one table. An admin can draw them
                    from the cup admin page.
                </p>
            )}

            <div className={styles.leagueToolbar}>
                <span className={styles.toolbarHint}>Click any manager to see all gameweeks &amp; picks</span>
                {hasRevealedActiveGw && activeGw !== null && (
                    <button
                        type="button"
                        className={styles.toolbarButton}
                        onClick={() => setShowActivePicks((current) => !current)}
                    >
                        {showActivePicks ? `Hide GW${activeGw} picks` : `Show all GW${activeGw} picks`}
                    </button>
                )}
            </div>

            {cards.map((card) => (
                <LeagueCard
                    key={card.title}
                    title={card.title}
                    rows={card.rows}
                    leagueGameweeks={data.leagueGameweeks}
                    activeLeagueGameweek={activeGw}
                    selectedUserId={data.selectedUserId}
                    expandedKeys={expandedKeys}
                    showActivePicks={showActivePicks}
                    onToggleRow={handleToggleRow}
                />
            ))}
        </div>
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

function StageMatchups({
    data,
    onSelectGameweek,
}: {
    data: CupPageData;
    onSelectGameweek: (gameweek: number) => void;
}) {
    const activeTab = data.stageTabs.find((tab) => tab.stage === data.activeStage);
    const label = data.round ? CUP_STAGES[data.round.stage].label : (activeTab?.label ?? '');
    const legGameweeks = activeTab?.gameweeks ?? [];

    return (
        <div className={styles.knockoutStage}>
            {legGameweeks.length > 1 && (
                <nav className={styles.legSwitcher} aria-label="Select leg">
                    {legGameweeks.map((gw, index) => {
                        const isSelected = gw === data.selectedGameweek;
                        return (
                            <button
                                key={gw}
                                type="button"
                                className={`${styles.legButton} ${isSelected ? styles.legButtonActive : ''}`}
                                onClick={() => onSelectGameweek(gw)}
                            >
                                Leg {index + 1} · GW{gw}
                            </button>
                        );
                    })}
                </nav>
            )}

            {data.stageMatchups.length === 0 ? (
                <p className={styles.notice}>
                    The {label} draw hasn&apos;t been generated yet — an admin can create it from the cup admin page.
                </p>
            ) : (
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
            )}
        </div>
    );
}

export function CupPage() {
    const data = useLoaderData<CupPageData>();
    const [searchParams, setSearchParams] = useSearchParams();
    const isKnockout = !!data.activeStage && data.activeStage !== 'league';

    function handleUserChange(userId: string) {
        setUserSelection(userId, false); // persist to the cookie so /cup/submit sees it
        const next = new URLSearchParams(searchParams);
        next.set('userId', userId);
        setSearchParams(next);
    }

    function handleStageChange(stage: CupStageId) {
        const next = new URLSearchParams(searchParams);
        next.set('stage', stage);
        next.delete('gameweek');
        setSearchParams(next);
    }

    function handleGameweekChange(gameweek: number) {
        const next = new URLSearchParams(searchParams);
        next.set('gameweek', String(gameweek));
        setSearchParams(next);
    }

    const stageLabel = data.activeStage ? CUP_STAGES[data.activeStage].label : null;
    const subTitle =
        data.activeStage === 'league' && data.leagueGameweeks.length > 0
            ? `${stageLabel} · ${data.leagueGameweeks.map((gw) => `GW${gw}`).join(', ')}`
            : stageLabel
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
                        <Link to="/cup/submit" className={styles.submitLink}>
                            Submit my team
                        </Link>
                    </div>
                }
            />

            {data.hasConfig ? (
                <>
                    <StageTabs tabs={data.stageTabs} activeStage={data.activeStage} onSelectStage={handleStageChange} />
                    {isKnockout ? (
                        <StageMatchups data={data} onSelectGameweek={handleGameweekChange} />
                    ) : (
                        <LeagueStageView data={data} />
                    )}
                </>
            ) : (
                <p className={styles.notice}>
                    The cup isn&apos;t set up for this gameweek yet. An admin needs to map the cup stages to gameweeks.
                </p>
            )}
        </div>
    );
}

export default CupPage;
