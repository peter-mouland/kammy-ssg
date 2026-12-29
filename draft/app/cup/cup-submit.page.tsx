/* Location: app/cup/cup-submit.page.tsx */

import { useState } from 'react';
import { Form, Link, useActionData, useLoaderData, useNavigation, useSearchParams } from 'react-router';
import { PageHeader } from '../_shared/components/page-header';
import { SelectUser } from '../_shared/components/select-user';
import { setUserSelection } from '../_shared/features/user-selection/user-selection.utils';
import { fuzzyStringMatch } from '../_shared/lib/fuzzy-string-match';
import type { CustomPosition } from '../_shared/types/league-types';
import { CupStageFixtureHeader, CupStageFixtureStrip } from './components/cup-stage-fixture-strip';
import styles from './cup-submit.module.css';
import { CUP_STAGES } from './lib/cup-rules';
import type { CupCatalogPlayer, CupSquadPlayer } from './lib/cup-squad';
import type { CupSubmitPageData } from './types/cup-page-types';

interface CupActionData {
    success?: boolean;
    error?: string;
    message?: string;
}

const POSITION_OPTIONS: { value: '' | CustomPosition; label: string }[] = [
    { value: '', label: 'All positions' },
    { value: 'gk', label: 'GK' },
    { value: 'cb', label: 'CB' },
    { value: 'fb', label: 'FB' },
    { value: 'mid', label: 'MID' },
    { value: 'wa', label: 'WA' },
    { value: 'ca', label: 'CA' },
];

const INITIAL_CATALOG_LIMIT = 50;

const PICKER_TAB = {
    squad: 'squad',
    all: 'all',
} as const;

type PickerTab = (typeof PICKER_TAB)[keyof typeof PICKER_TAB];

interface PickerRowPlayer {
    code: number;
    name: string;
    position: CustomPosition;
    teamCode?: number;
    clubShortName?: string;
    isPending: boolean;
    inSquad: boolean;
}

function toSquadRow(player: CupSquadPlayer): PickerRowPlayer {
    return {
        code: player.code,
        name: player.name,
        position: player.position,
        teamCode: player.teamCode,
        clubShortName: player.clubShortName,
        isPending: player.isPending,
        inSquad: true,
    };
}

function toCatalogRow(player: CupCatalogPlayer, squadByCode: Map<number, CupSquadPlayer>): PickerRowPlayer {
    const squadMatch = squadByCode.get(player.code);
    return {
        code: player.code,
        name: player.name,
        position: player.position,
        teamCode: player.teamCode,
        clubShortName: player.clubShortName || undefined,
        isPending: squadMatch?.isPending ?? false,
        inSquad: squadMatch !== undefined,
    };
}

function CupSubmitPicker({
    data,
    isSubmitting,
}: {
    data: CupSubmitPageData & { selectedUserId: string; round: NonNullable<CupSubmitPageData['round']> };
    isSubmitting: boolean;
}) {
    const squadByCode = new Map(data.squad.map((player) => [player.code, player]));
    const catalogByCode = new Map(data.allPlayers.map((player) => [player.code, player]));

    // Preserve previously submitted picks that exist in the manager's projected squad
    // or in the league player catalog (so fallback picks stay visible on reload, while
    // truly unknown codes can never lock a manager out).
    const initialSelected = data.existingPlayers.filter((code) => squadByCode.has(code) || catalogByCode.has(code));
    const removedExistingCount = data.existingPlayers.length - initialSelected.length;

    const [selected, setSelected] = useState<number[]>(initialSelected);
    const [activeTab, setActiveTab] = useState<PickerTab>(
        data.squad.length === 0 && data.allPlayers.length > 0 ? PICKER_TAB.all : PICKER_TAB.squad,
    );
    const [searchQuery, setSearchQuery] = useState('');
    const [positionFilter, setPositionFilter] = useState<'' | CustomPosition>('');
    const [clubFilter, setClubFilter] = useState('');
    const [showAllCatalog, setShowAllCatalog] = useState(false);

    const required = data.round.playersRequired;
    const hasAnyPlayers = data.squad.length > 0 || data.allPlayers.length > 0;
    const outOfSquadSelected = selected.filter((code) => !squadByCode.has(code));

    function toggle(code: number) {
        setSelected((current) => {
            if (current.includes(code)) return current.filter((c) => c !== code);
            if (current.length >= required) return current; // enforce the cap client-side
            return [...current, code];
        });
    }

    function remove(code: number) {
        setSelected((current) => current.filter((c) => c !== code));
    }

    const clubOptions = [...new Set(data.allPlayers.map((p) => p.clubShortName).filter(Boolean))].sort();

    const trimmedSearch = searchQuery.trim();
    const filteredCatalog =
        activeTab === PICKER_TAB.all
            ? data.allPlayers.filter((player) => {
                  if (trimmedSearch && !fuzzyStringMatch(player.name, trimmedSearch)) return false;
                  if (positionFilter && player.position !== positionFilter) return false;
                  if (clubFilter && player.clubShortName !== clubFilter) return false;
                  return true;
              })
            : [];

    const visibleCatalog = showAllCatalog ? filteredCatalog : filteredCatalog.slice(0, INITIAL_CATALOG_LIMIT);
    const rows: PickerRowPlayer[] =
        activeTab === PICKER_TAB.squad
            ? data.squad.map(toSquadRow)
            : visibleCatalog.map((player) => toCatalogRow(player, squadByCode));

    const slots = Array.from({ length: required }, (_, index) => index);
    const activeTabId = activeTab === PICKER_TAB.squad ? 'cup-tab-squad' : 'cup-tab-all';

    return (
        <>
            {removedExistingCount > 0 ? (
                <p className={styles.notice}>
                    {removedExistingCount} previously submitted{' '}
                    {removedExistingCount === 1 ? 'player is' : 'players are'} no longer available
                    {data.submissionOpen
                        ? ` — pick ${removedExistingCount === 1 ? 'a replacement' : 'replacements'} and resubmit.`
                        : '.'}
                </p>
            ) : null}
            {data.hasPendingTransfers ? (
                <p className={styles.notice}>
                    Showing your projected squad including pending transfers, trades or loans
                    {data.squadGameweek ? ` (based on GW${data.squadGameweek})` : ''}. Transfers are confirmed at the
                    deadline.
                </p>
            ) : data.squadGameweek ? (
                <p className={styles.notice}>
                    Picking provisionally from your GW{data.squadGameweek} squad, the most recent processed one.
                    Transfers for this gameweek are only checked at the deadline, so your cup team is confirmed once
                    they have been processed.
                </p>
            ) : null}
            {data.squad.length === 0 ? (
                <p className={styles.notice}>
                    {data.allPlayers.length > 0
                        ? 'No squad is loaded for your division yet — you can still pick from All Players below (flagged for admin review at the deadline).'
                        : 'No squad is available for your division yet, so there is nobody to pick. An admin needs to commit teams for your division, after which this picker loads automatically.'}
                </p>
            ) : null}

            {hasAnyPlayers && (
                <Form method="post">
                    <input type="hidden" name="manager" value={data.selectedUserId} />
                    <input type="hidden" name="division" value={data.division ?? ''} />
                    <input type="hidden" name="gameweek" value={data.round.gameweek} />
                    <input type="hidden" name="players" value={selected.join(',')} />

                    <section className={styles.tray} aria-label="Selected cup team">
                        <div className={styles.trayHeader}>
                            <div>
                                <p className={styles.counter}>
                                    Selected {selected.length} / {required}
                                </p>
                                <p className={styles.hint}>
                                    Pick in rank order — your first pick settles tied scores first (rule 4.7).
                                </p>
                            </div>
                            <button
                                type="submit"
                                className={styles.submit}
                                disabled={isSubmitting || selected.length !== required || !data.submissionOpen}
                            >
                                {isSubmitting ? 'Submitting…' : 'Submit team'}
                            </button>
                        </div>

                        <div className={styles.selectedSlots}>
                            {slots.map((slotIndex) => {
                                const code = selected[slotIndex];
                                const squadPlayer = code !== undefined ? squadByCode.get(code) : undefined;
                                const catalogPlayer = code !== undefined ? catalogByCode.get(code) : undefined;
                                const player = squadPlayer ?? catalogPlayer;
                                if (!player) {
                                    return (
                                        <span key={`empty-${slotIndex}`} className={styles.emptySlot}>
                                            #{slotIndex + 1} —
                                        </span>
                                    );
                                }
                                const isOutOfSquad = squadPlayer === undefined;
                                return (
                                    <span
                                        key={player.code}
                                        className={`${styles.selectedChip} ${isOutOfSquad ? styles.outOfSquad : ''}`}
                                    >
                                        <span className={styles.chipRank}>#{slotIndex + 1}</span>
                                        <span className={styles.chipName}>{player.name}</span>
                                        {squadPlayer?.isPending && <span className={styles.pendingBadge}>pending</span>}
                                        {isOutOfSquad && <span className={styles.outOfSquadBadge}>not in squad</span>}
                                        {data.submissionOpen && (
                                            <button
                                                type="button"
                                                className={styles.chipRemove}
                                                aria-label={`Remove ${player.name}`}
                                                onClick={() => remove(player.code)}
                                            >
                                                ×
                                            </button>
                                        )}
                                    </span>
                                );
                            })}
                        </div>

                        {outOfSquadSelected.length > 0 && (
                            <output className={styles.warningNotice}>
                                {outOfSquadSelected.length} selected{' '}
                                {outOfSquadSelected.length === 1 ? 'player is' : 'players are'} not in your loaded squad
                                —{' '}
                                {data.submissionOpen
                                    ? 'your submission will be flagged for admin review at the deadline.'
                                    : 'flagged for admin review.'}
                            </output>
                        )}
                    </section>

                    {data.allPlayers.length > 0 && (
                        <div className={styles.tabs} role="tablist" aria-label="Player list source">
                            <button
                                type="button"
                                id="cup-tab-squad"
                                role="tab"
                                aria-selected={activeTab === PICKER_TAB.squad}
                                aria-controls="cup-picker-panel"
                                className={`${styles.tab} ${activeTab === PICKER_TAB.squad ? styles.active : ''}`}
                                onClick={() => setActiveTab(PICKER_TAB.squad)}
                            >
                                {`My Squad (${data.squad.length})`}
                            </button>
                            <button
                                type="button"
                                id="cup-tab-all"
                                role="tab"
                                aria-selected={activeTab === PICKER_TAB.all}
                                aria-controls="cup-picker-panel"
                                className={`${styles.tab} ${activeTab === PICKER_TAB.all ? styles.active : ''}`}
                                onClick={() => setActiveTab(PICKER_TAB.all)}
                            >
                                {`All Players (${data.allPlayers.length})`}
                            </button>
                        </div>
                    )}

                    <div id="cup-picker-panel" role="tabpanel" aria-labelledby={activeTabId}>
                        {activeTab === PICKER_TAB.all && (
                            <div className={styles.catalogControls}>
                                <p className={styles.catalogHint}>
                                    Missing a player from your squad? Search the full player list below — picks outside
                                    your loaded squad are submitted and flagged for admin review at the deadline.
                                </p>
                                <div className={styles.filters}>
                                    <input
                                        type="search"
                                        className={styles.searchInput}
                                        aria-label="Search players"
                                        placeholder="Search player name…"
                                        value={searchQuery}
                                        onChange={(event) => {
                                            setSearchQuery(event.target.value);
                                            setShowAllCatalog(false);
                                        }}
                                    />
                                    <select
                                        className={styles.select}
                                        aria-label="Filter by position"
                                        value={positionFilter}
                                        onChange={(event) => {
                                            setPositionFilter(event.target.value as '' | CustomPosition);
                                            setShowAllCatalog(false);
                                        }}
                                    >
                                        {POSITION_OPTIONS.map((option) => (
                                            <option key={option.value || 'all'} value={option.value}>
                                                {option.label}
                                            </option>
                                        ))}
                                    </select>
                                    {clubOptions.length > 0 && (
                                        <select
                                            className={styles.select}
                                            aria-label="Filter by club"
                                            value={clubFilter}
                                            onChange={(event) => {
                                                setClubFilter(event.target.value);
                                                setShowAllCatalog(false);
                                            }}
                                        >
                                            <option value="">All clubs</option>
                                            {clubOptions.map((club) => (
                                                <option key={club} value={club}>
                                                    {club}
                                                </option>
                                            ))}
                                        </select>
                                    )}
                                </div>
                            </div>
                        )}

                        {rows.length > 0 ? (
                            <div className={styles.squadTable}>
                                <div className={styles.squadHeader}>
                                    <span className={styles.squadHeaderTitle}>Player</span>
                                    <CupStageFixtureHeader stageGameweeks={data.stageGameweeks} />
                                </div>

                                <div className={styles.squadRows}>
                                    {rows.map((player) => {
                                        const usedInGw = data.usedPlayersByGameweek[player.code];
                                        const isUsed = usedInGw !== undefined;
                                        const rank = selected.indexOf(player.code) + 1;
                                        const isChecked = rank > 0;
                                        const teamFixtures =
                                            player.teamCode !== undefined
                                                ? data.stageFixturesByTeamCode[player.teamCode]
                                                : undefined;

                                        return (
                                            <button
                                                type="button"
                                                key={player.code}
                                                className={`${styles.playerRow} ${isChecked ? styles.selected : ''} ${
                                                    isUsed ? styles.used : ''
                                                }`}
                                                disabled={isUsed || !data.submissionOpen}
                                                onClick={() => toggle(player.code)}
                                            >
                                                <span className={styles.playerInfo}>
                                                    <span className={styles.playerTitleLine}>
                                                        {isChecked && <span className={styles.rankBadge}>#{rank}</span>}
                                                        <span className={styles.playerName}>{player.name}</span>
                                                    </span>
                                                    <span className={styles.playerMeta}>
                                                        <span className={styles.playerPosition}>{player.position}</span>
                                                        {player.clubShortName && (
                                                            <span className={styles.playerClub}>
                                                                {player.clubShortName}
                                                            </span>
                                                        )}
                                                        {activeTab === PICKER_TAB.all && player.inSquad && (
                                                            <span className={styles.inSquadBadge}>in squad</span>
                                                        )}
                                                        {!player.inSquad && isChecked && (
                                                            <span className={styles.outOfSquadBadge}>not in squad</span>
                                                        )}
                                                        {player.isPending && (
                                                            <span className={styles.pendingBadge}>pending</span>
                                                        )}
                                                        {usedInGw !== undefined && (
                                                            <span className={styles.usedBadge}>
                                                                {`Used GW${usedInGw}`}
                                                            </span>
                                                        )}
                                                    </span>
                                                </span>

                                                <CupStageFixtureStrip
                                                    stageGameweeks={data.stageGameweeks}
                                                    teamGameweeks={teamFixtures}
                                                />
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        ) : activeTab === PICKER_TAB.all ? (
                            <p className={styles.notice}>No players match your search filters.</p>
                        ) : null}

                        {activeTab === PICKER_TAB.all &&
                            !showAllCatalog &&
                            filteredCatalog.length > INITIAL_CATALOG_LIMIT && (
                                <div className={styles.catalogFooter}>
                                    <span className={styles.hint}>
                                        {`Showing ${visibleCatalog.length} of ${filteredCatalog.length} players`}
                                    </span>
                                    <button
                                        type="button"
                                        className={styles.showAllButton}
                                        onClick={() => setShowAllCatalog(true)}
                                    >
                                        {`Show all ${filteredCatalog.length} players`}
                                    </button>
                                </div>
                            )}
                    </div>
                </Form>
            )}
        </>
    );
}

export function CupSubmitPage() {
    const data = useLoaderData<CupSubmitPageData>();
    const actionData = useActionData<CupActionData>();
    const navigation = useNavigation();
    const [searchParams, setSearchParams] = useSearchParams();
    const isSubmitting = navigation.state === 'submitting';

    function handleUserChange(userId: string) {
        setUserSelection(userId, false);
        const next = new URLSearchParams(searchParams);
        next.set('userId', userId);
        setSearchParams(next);
    }

    const managerPicker = (
        <SelectUser users={data.userTeams} selectedUser={data.selectedUserId} handleUserChange={handleUserChange} />
    );

    function handleGameweekChange(gameweek: string) {
        const next = new URLSearchParams(searchParams);
        next.set('gameweek', gameweek);
        setSearchParams(next);
    }

    const gameweekPicker =
        data.gameweekOptions.length > 0 ? (
            <label className={styles.selector}>
                <span className={styles.label}>Round</span>
                <select
                    className={styles.select}
                    value={data.selectedGameweek}
                    onChange={(event) => handleGameweekChange(event.target.value)}
                >
                    {data.gameweekOptions.map((option) => (
                        <option key={option.gameweek} value={option.gameweek}>
                            {option.label}
                        </option>
                    ))}
                </select>
            </label>
        ) : null;

    if (!data.selectedUserId) {
        return (
            <div className={styles.page}>
                <PageHeader title="Submit Cup Team" />
                <p className={styles.notice}>Pick your manager to load your squad:</p>
                {managerPicker}
                <Link to="/cup" className={styles.backLink}>
                    Back to cup
                </Link>
            </div>
        );
    }

    if (!data.hasConfig || !data.round) {
        return (
            <div className={styles.page}>
                <PageHeader title="Submit Cup Team" />
                <p className={styles.notice}>No cup round in that gameweek — pick a round to submit for:</p>
                <div className={styles.pickers}>
                    {gameweekPicker}
                    {managerPicker}
                </div>
                <Link to="/cup" className={styles.backLink}>
                    Back to cup
                </Link>
            </div>
        );
    }

    const stageLabel = CUP_STAGES[data.round.stage].label;
    const subTitle = `${stageLabel}${data.round.twoLegged ? ` · Leg ${data.round.leg}` : ''}`;
    const pickerKey = `${data.selectedUserId}:${data.selectedGameweek}:${data.existingPlayers.join(',')}`;

    return (
        <div className={styles.page}>
            <PageHeader
                title="Submit Cup Team"
                subTitle={subTitle}
                actions={
                    <>
                        {gameweekPicker}
                        {managerPicker}
                    </>
                }
            />

            <div className={styles.deadline}>
                <span className={styles.deadlineLabel}>Deadline:</span>
                <span className={styles.deadlineValue}>{data.deadline}</span>
                {data.submissionOpen ? (
                    <span className={styles.open}>✓ Open</span>
                ) : (
                    <span className={styles.closed}>✗ Closed</span>
                )}
            </div>

            {actionData?.error && <p className={styles.error}>{actionData.error}</p>}
            {actionData?.success && <p className={styles.success}>{actionData.message}</p>}

            {/* Keyed on manager + round + loaded picks so switching resets state synchronously with no stale frame. */}
            <CupSubmitPicker
                key={pickerKey}
                data={{ ...data, selectedUserId: data.selectedUserId, round: data.round }}
                isSubmitting={isSubmitting}
            />

            <Link to="/cup" className={styles.backLink}>
                Back to cup
            </Link>
        </div>
    );
}

export default CupSubmitPage;
