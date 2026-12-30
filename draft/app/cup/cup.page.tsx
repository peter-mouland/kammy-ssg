/* Location: app/cup/cup.page.tsx */

import { useState } from 'react';
import { Link, useLoaderData, useSearchParams } from 'react-router';
import { PageHeader } from '../_shared/components/page-header';
import { SelectUser } from '../_shared/components/select-user';
import { setUserSelection } from '../_shared/features/user-selection/user-selection.utils';
import styles from './cup.module.css';
import { buildLeagueTables, type CupLeagueTable } from './lib/cup-leagues';
import type { CupMatchupSide, CupMatchupView } from './lib/cup-matchups';
import { CUP_STAGES } from './lib/cup-rules';
import type { CupManagerRoundSummary, CupPageData, CupRevealedPick, CupStageTab } from './types/cup-page-types';
import type { CupStageId } from './types/cup-types';

interface LeagueRowModel {
    manager: string;
    userName: string;
    subtitle?: string;
    points: number;
    disqualified: boolean;
    rounds: CupManagerRoundSummary[];
}

function buildLeagueCards(data: CupPageData): { title: string; rows: LeagueRowModel[] }[] {
    let tables: CupLeagueTable[] = data.leagueTables;
    if (tables.length === 0) {
        const managerInfo = new Map(
            data.rows.map((row) => [
                row.manager,
                {
                    userName: row.userName,
                    teamName: row.teamName,
                    visibility: row.visibility,
                    points: row.points,
                    picks: row.picks,
                    isAutopick: row.isAutopick,
                    rounds: row.rounds,
                },
            ]),
        );
        const [allManagers] = buildLeagueTables({
            leagues: [data.rows.map((row) => row.manager)],
            standings: data.standings,
            managerInfo,
        });
        tables = allManagers ? [{ ...allManagers, name: 'All Managers' }] : [];
    }

    return tables.map((league) => ({
        title: league.name,
        rows: league.entries.map((entry) => ({
            manager: entry.manager,
            userName: entry.userName,
            subtitle: entry.teamName !== entry.userName ? entry.teamName : undefined,
            points: entry.points,
            disqualified: entry.disqualified,
            rounds: entry.rounds,
        })),
    }));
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
                const stateClass = isActive ? styles.stageTabActive : tab.hasDraw ? '' : styles.stageTabPending;
                return (
                    <button
                        key={tab.stage}
                        id={`cup-tab-${tab.stage}`}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        aria-controls={`cup-panel-${tab.stage}`}
                        className={`${styles.stageTab} ${stateClass}`}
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

function formatPoints(points: number | null | undefined): string {
    const value = points ?? 0;
    return `${value} ${value === 1 ? 'pt' : 'pts'}`;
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
                    <span className={styles.roundStatusHidden}>
                        <span aria-hidden="true">🔒</span> Submitted · hidden until deadline
                    </span>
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
                <span className={styles.roundPoints}>{formatPoints(round.points)}</span>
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
                <span aria-hidden="true">🔒</span>
                <span className="u-sr-only">Submitted, hidden until deadline</span>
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
                                <span className={styles.managerIdentity}>
                                    <span className={styles.leaguePos}>{index + 1}</span>
                                    <span className={styles.managerText}>
                                        <span className={styles.managerNameLine}>
                                            <span className={styles.managerName}>{row.userName}</span>
                                            {isMe && <span className={styles.youBadge}>You</span>}
                                            {row.disqualified && <span className={styles.dqBadge}>DQ</span>}
                                            <span className={styles.chevron} aria-hidden="true">
                                                {isOpen ? '▴' : '▾'}
                                            </span>
                                        </span>
                                        {row.subtitle && <span className={styles.teamName}>{row.subtitle}</span>}
                                    </span>
                                </span>
                                <span className={styles.scoreColumns}>
                                    {leagueGameweeks.map((gw) => (
                                        <RoundScoreCell
                                            key={gw}
                                            round={roundByGw.get(gw)}
                                            isActive={gw === activeLeagueGameweek}
                                        />
                                    ))}
                                    <span className={`${styles.totalCol} ${styles.totalPoints}`}>{row.points}</span>
                                </span>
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

    const cards = buildLeagueCards(data);
    const activeGw = data.activeLeagueGameweek;
    const hasRevealedActiveGw =
        activeGw !== null &&
        cards.some((card) =>
            card.rows.some((row) =>
                row.rounds.some(
                    (r) => r.gameweek === activeGw && r.visibility === 'revealed' && (r.picks?.length ?? 0) > 0,
                ),
            ),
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

function tieAggregateScore(side: CupMatchupSide): number | null {
    if (side.aggregate !== null) return side.aggregate;
    const revealedPoints = side.legs.map((leg) => leg.points).filter((points): points is number => points !== null);
    if (revealedPoints.length === 0) return null;
    return revealedPoints.reduce((total, points) => total + points, 0);
}

function stageSubtitle(data: CupPageData): string | undefined {
    const stageLabel = data.activeStage ? CUP_STAGES[data.activeStage].label : null;
    if (!stageLabel) return undefined;
    if (data.activeStage === 'league' && data.leagueGameweeks.length > 0) {
        return `${stageLabel} · ${data.leagueGameweeks.map((gw) => `GW${gw}`).join(', ')}`;
    }
    const activeTab = data.stageTabs.find((tab) => tab.stage === data.activeStage);
    if (data.round?.twoLegged && activeTab && activeTab.gameweeks.length > 0) {
        return `${stageLabel} · ${activeTab.gameweeks.map((gw) => `GW${gw}`).join(', ')}`;
    }
    return `${stageLabel} · GW${data.gameweek}`;
}

function TieSideRow({
    side,
    gameweeks,
    twoLegged,
    isWinner,
    isMe,
    showChevron,
    isOpen,
}: {
    side: CupMatchupSide;
    gameweeks: number[];
    twoLegged: boolean;
    isWinner: boolean;
    isMe: boolean;
    showChevron: boolean;
    isOpen: boolean;
}) {
    const legByGw = new Map(side.legs.map((leg) => [leg.gameweek, leg]));
    const isBye = side.manager === null;
    const aggregate = twoLegged ? tieAggregateScore(side) : null;
    const nameClass = isBye ? styles.tieSideBye : isWinner ? styles.tieSideWinner : '';

    return (
        <span className={styles.tieSideRow}>
            <span className={styles.tieSideNameGroup}>
                <span className={`${styles.tieSideName} ${nameClass}`}>{side.name}</span>
                {isMe && <span className={styles.youBadge}>You</span>}
                {showChevron && (
                    <span className={styles.chevron} aria-hidden="true">
                        {isOpen ? '▴' : '▾'}
                    </span>
                )}
            </span>
            <span className={styles.scoreColumns}>
                {gameweeks.map((gw) => (
                    <RoundScoreCell key={gw} round={legByGw.get(gw)} isActive={!twoLegged} />
                ))}
                {twoLegged && (
                    <span
                        className={`${styles.totalCol} ${aggregate !== null ? styles.totalPoints : styles.scoreMuted}`}
                    >
                        {aggregate ?? '–'}
                    </span>
                )}
            </span>
        </span>
    );
}

function TieSideLegBreakdown({ side, leg }: { side: CupMatchupSide; leg: CupManagerRoundSummary | undefined }) {
    if (!side.manager) return null;
    if (!leg || leg.visibility === 'not_submitted') {
        return (
            <div className={styles.tieLegSide}>
                <div className={styles.roundHeader}>
                    <span className={styles.roundLabelMuted}>{side.name}</span>
                    <span className={styles.roundStatusMuted}>Not submitted</span>
                </div>
            </div>
        );
    }

    if (leg.visibility === 'submitted_hidden') {
        return (
            <div className={styles.tieLegSide}>
                <div className={styles.roundHeader}>
                    <span className={styles.roundLabel}>{side.name}</span>
                    <span className={styles.roundStatusHidden}>
                        <span aria-hidden="true">🔒</span> Submitted · hidden until deadline
                    </span>
                </div>
            </div>
        );
    }

    return (
        <div className={styles.tieLegSide}>
            <div className={styles.roundHeader}>
                <div className={styles.roundTitleGroup}>
                    <span className={styles.roundLabel}>{side.name}</span>
                    {leg.isAutopick && <span className={styles.autopickBadge}>Auto-generated</span>}
                </div>
                <span className={styles.roundPoints}>{formatPoints(leg.points)}</span>
            </div>
            <PickChips picks={leg.picks} />
        </div>
    );
}

function TieCard({
    matchup,
    stage,
    selectedUserId,
    isOpen,
    onToggle,
}: {
    matchup: CupMatchupView;
    stage: CupStageId | null;
    selectedUserId: string | null;
    isOpen: boolean;
    onToggle: () => void;
}) {
    const isHomeMe = selectedUserId !== null && matchup.home.manager === selectedUserId;
    const isAwayMe = selectedUserId !== null && matchup.away.manager === selectedUserId;
    const involvesMe = isHomeMe || isAwayMe;
    const title = stage === 'final' ? 'Grand Final' : `Tie ${matchup.tie + 1}`;
    const homeLegByGw = new Map(matchup.home.legs.map((leg) => [leg.gameweek, leg]));
    const awayLegByGw = new Map(matchup.away.legs.map((leg) => [leg.gameweek, leg]));

    return (
        <section className={`${styles.tieCard} ${involvesMe ? styles.tieCardSelected : ''}`}>
            <div className={styles.tieCardHeader}>
                <h2 className={styles.tieCardTitle}>{title}</h2>
                <div className={styles.scoreColumns}>
                    {matchup.gameweeks.map((gw) => (
                        <span
                            key={gw}
                            className={`${styles.gwCol} ${styles.colHeader} ${matchup.twoLegged ? '' : styles.colHeaderActive}`}
                        >
                            GW{gw}
                        </span>
                    ))}
                    {matchup.twoLegged && (
                        <span className={`${styles.totalCol} ${styles.colHeader} ${styles.colHeaderActive}`}>Agg</span>
                    )}
                </div>
            </div>

            <button type="button" aria-expanded={isOpen} className={styles.tieButton} onClick={onToggle}>
                <TieSideRow
                    side={matchup.home}
                    gameweeks={matchup.gameweeks}
                    twoLegged={matchup.twoLegged}
                    isWinner={Boolean(matchup.winner && matchup.winner === matchup.home.manager)}
                    isMe={isHomeMe}
                    showChevron
                    isOpen={isOpen}
                />
                <TieSideRow
                    side={matchup.away}
                    gameweeks={matchup.gameweeks}
                    twoLegged={matchup.twoLegged}
                    isWinner={Boolean(matchup.winner && matchup.winner === matchup.away.manager)}
                    isMe={isAwayMe}
                    showChevron={false}
                    isOpen={isOpen}
                />
            </button>

            {isOpen && (
                <div className={styles.tieExpandedPanel}>
                    {matchup.gameweeks.map((gw, index) => (
                        <div key={gw} className={styles.tieLegSection}>
                            <h3 className={styles.tieLegHeading}>
                                {matchup.twoLegged ? `Leg ${index + 1} · GW${gw}` : `GW${gw}`}
                            </h3>
                            <div className={styles.tieLegSides}>
                                <TieSideLegBreakdown side={matchup.home} leg={homeLegByGw.get(gw)} />
                                <TieSideLegBreakdown side={matchup.away} leg={awayLegByGw.get(gw)} />
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </section>
    );
}

function StageMatchups({
    data,
    onSelectGameweek,
}: {
    data: CupPageData;
    onSelectGameweek: (gameweek: number) => void;
}) {
    const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());
    const activeTab = data.stageTabs.find((tab) => tab.stage === data.activeStage);
    const label = data.round ? CUP_STAGES[data.round.stage].label : (activeTab?.label ?? '');
    const stageGameweeks = activeTab?.gameweeks ?? [];
    const isTwoLegged = data.round?.twoLegged ?? false;

    function handleToggleTie(key: string) {
        setExpandedKeys((previous) => {
            const next = new Set(previous);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    }

    return (
        <div className={styles.knockoutStage}>
            {!isTwoLegged && stageGameweeks.length > 1 && (
                <nav className={styles.legSwitcher} aria-label="Select gameweek">
                    {stageGameweeks.map((gw) => {
                        const isSelected = gw === data.selectedGameweek;
                        return (
                            <button
                                key={gw}
                                type="button"
                                aria-pressed={isSelected}
                                className={`${styles.legButton} ${isSelected ? styles.legButtonActive : ''}`}
                                onClick={() => onSelectGameweek(gw)}
                            >
                                GW{gw}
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
                <>
                    <div className={styles.leagueToolbar}>
                        <span className={styles.toolbarHint}>
                            {isTwoLegged ? 'Click any tie to see picks for each leg' : 'Click any tie to see picks'}
                        </span>
                    </div>
                    <div className={styles.tieList}>
                        {data.stageMatchups.map((matchup) => {
                            const tieKey = `${data.activeStage}:${data.selectedGameweek}:${matchup.tie}`;
                            return (
                                <TieCard
                                    key={tieKey}
                                    matchup={matchup}
                                    stage={data.activeStage}
                                    selectedUserId={data.selectedUserId}
                                    isOpen={expandedKeys.has(tieKey)}
                                    onToggle={() => handleToggleTie(tieKey)}
                                />
                            );
                        })}
                    </div>
                </>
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

    const subTitle = stageSubtitle(data);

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
                    <div
                        role="tabpanel"
                        id={data.activeStage ? `cup-panel-${data.activeStage}` : undefined}
                        aria-labelledby={data.activeStage ? `cup-tab-${data.activeStage}` : undefined}
                    >
                        {isKnockout ? (
                            <StageMatchups data={data} onSelectGameweek={handleGameweekChange} />
                        ) : (
                            <LeagueStageView data={data} />
                        )}
                    </div>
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
