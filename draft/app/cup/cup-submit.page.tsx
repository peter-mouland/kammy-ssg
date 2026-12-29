/* Location: app/cup/cup-submit.page.tsx */

import { useState } from 'react';
import { Form, Link, useActionData, useLoaderData, useNavigation, useSearchParams } from 'react-router';
import { PageHeader } from '../_shared/components/page-header';
import { SelectUser } from '../_shared/components/select-user';
import { setUserSelection } from '../_shared/features/user-selection/user-selection.utils';
import { CupStageFixtureHeader, CupStageFixtureStrip } from './components/cup-stage-fixture-strip';
import styles from './cup-submit.module.css';
import { CUP_STAGES } from './lib/cup-rules';
import type { CupSubmitPageData } from './types/cup-page-types';

interface CupActionData {
    success?: boolean;
    error?: string;
    message?: string;
}

function CupSubmitPicker({
    data,
    isSubmitting,
}: {
    data: CupSubmitPageData & { selectedUserId: string; round: NonNullable<CupSubmitPageData['round']> };
    isSubmitting: boolean;
}) {
    const squadByCode = new Map(data.squad.map((player) => [player.code, player]));
    // Drop previously submitted picks that are no longer in the manager's projected
    // squad (e.g. transferred out after submitting) so the manager is not locked out
    // of picking a replacement.
    const initialSelected = data.existingPlayers.filter((code) => squadByCode.has(code));
    const removedExistingCount = data.existingPlayers.length - initialSelected.length;

    const [selected, setSelected] = useState<number[]>(initialSelected);
    const required = data.round.playersRequired;
    const usedPlayers = new Set(data.usedPlayers);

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

    const slots = Array.from({ length: required }, (_, index) => index);

    return (
        <>
            {removedExistingCount > 0 ? (
                <p className={styles.notice}>
                    {removedExistingCount} previously submitted{' '}
                    {removedExistingCount === 1 ? 'player is' : 'players are'} no longer in your projected squad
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
                    No squad is available for your division yet, so there is nobody to pick. An admin needs to commit
                    teams for your division, after which this picker loads automatically.
                </p>
            ) : null}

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
                            const player = code !== undefined ? squadByCode.get(code) : undefined;
                            if (!player) {
                                return (
                                    <span key={`empty-${slotIndex}`} className={styles.emptySlot}>
                                        #{slotIndex + 1} —
                                    </span>
                                );
                            }
                            return (
                                <span key={player.code} className={styles.selectedChip}>
                                    <span className={styles.chipRank}>#{slotIndex + 1}</span>
                                    <span className={styles.chipName}>{player.name}</span>
                                    {player.isPending && <span className={styles.pendingBadge}>pending</span>}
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
                </section>

                {data.squad.length > 0 && (
                    <div className={styles.squadTable}>
                        <div className={styles.squadHeader}>
                            <span className={styles.squadHeaderTitle}>Player</span>
                            <CupStageFixtureHeader stageGameweeks={data.stageGameweeks} />
                        </div>

                        <div className={styles.squadRows}>
                            {data.squad.map((player) => {
                                const usedInGw = data.usedPlayersByGameweek[player.code];
                                const isUsed = usedPlayers.has(player.code) || usedInGw !== undefined;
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
                                        <div className={styles.playerInfo}>
                                            <div className={styles.playerTitleLine}>
                                                {isChecked && <span className={styles.rankBadge}>#{rank}</span>}
                                                <span className={styles.playerName}>{player.name}</span>
                                            </div>
                                            <div className={styles.playerMeta}>
                                                <span className={styles.playerPosition}>{player.position}</span>
                                                {player.clubShortName && (
                                                    <span className={styles.playerClub}>{player.clubShortName}</span>
                                                )}
                                                {player.isPending && (
                                                    <span className={styles.pendingBadge}>pending</span>
                                                )}
                                                {isUsed && (
                                                    <span className={styles.usedBadge}>
                                                        {usedInGw !== undefined
                                                            ? `Used GW${usedInGw}`
                                                            : 'already used in this stage'}
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        <CupStageFixtureStrip
                                            stageGameweeks={data.stageGameweeks}
                                            teamGameweeks={teamFixtures}
                                        />
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}
            </Form>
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
