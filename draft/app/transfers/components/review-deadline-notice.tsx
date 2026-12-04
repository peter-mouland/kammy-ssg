/* Location: app/transfers/components/review-deadline-notice.tsx */

import { useEffect, useState } from 'react';
import { now } from '../../_shared/lib/clock';
import {
    describeReviewDeadline,
    formatRemaining,
    msUntilNextChange,
    type GameweekDeadline,
} from '../lib/review-deadline';
import styles from './review-deadline-notice.module.css';

/** The longest wait between checks, so a sleeping device catches up within the hour. */
const MAX_WAIT_MS = 60 * 60 * 1000;

/**
 * The deadline on the review step: which gameweek an approved transfer starts scoring in,
 * a countdown in the last five minutes, and what happens once the deadline has passed,
 * whether the manager was here when it did or arrived in the five minutes after. It never
 * stops them submitting.
 *
 * A new-player request gets only the deadline and that the draw follows it. Draws are made by
 * hand, at a time that can vary, so a countdown or a "deadline passed" message could mislead;
 * how the deadline should work for draws is left to the dedicated new-player PR.
 */
export function ReviewDeadlineNotice({
    selectionGameweek,
    previousGameweek,
    isDrawRequest = false,
}: {
    selectionGameweek: GameweekDeadline;
    previousGameweek?: GameweekDeadline;
    /** A new-player request: no countdown, and nothing shown once the deadline has passed. */
    isDrawRequest?: boolean;
}) {
    const [at, setAt] = useState(now);
    const input = { selection: selectionGameweek, previous: previousGameweek };
    const waitMs = msUntilNextChange(input, at);

    // Re-render only when the notice would change: each second in the countdown, otherwise not at all.
    useEffect(() => {
        if (waitMs === null) return;
        const timer = setTimeout(() => setAt(now()), Math.min(waitMs, MAX_WAIT_MS));
        return () => clearTimeout(timer);
    }, [at, waitMs]);

    const deadline = describeReviewDeadline(input, at);

    if (deadline.state === 'passed') {
        if (isDrawRequest) return null;
        return (
            <div role="note" aria-label="Deadline" className={`${styles.notice} ${styles.passed}`}>
                <span className={styles.line}>
                    Deadline for GW{deadline.gameweek}: <strong>{deadline.deadlineLabel}</strong>
                </span>
                <span className={styles.line}>
                    {isDrawRequest
                        ? "Requests submitted after the deadline go into next week's draw."
                        : "Changes submitted after the deadline will count in the following week's transfer window."}
                </span>
            </div>
        );
    }

    const showCountdown = deadline.isClosingSoon && !isDrawRequest;

    return (
        <div role="note" aria-label="Deadline" className={styles.notice}>
            <span className={styles.line}>
                Deadline:{' '}
                <strong className={showCountdown ? styles.closingSoon : styles.deadline}>
                    {deadline.deadlineLabel}
                </strong>{' '}
                (UK time)
            </span>
            {isDrawRequest ? (
                <span className={styles.line}>
                    Requests submitted before this deadline go into the draw made shortly after it.
                </span>
            ) : (
                <span className={styles.line}>
                    If approved, transfers submitted before this deadline start scoring in{' '}
                    <strong className={styles.deadline}>GW{deadline.gameweek}</strong>.
                </span>
            )}
            {showCountdown ? (
                <>
                    <span className={styles.countdown}>{formatRemaining(deadline.remainingMs)}</span>
                    <small className={styles.smallPrint}>
                        Timer runs from your device clock, so may differ from the true deadline countdown.
                    </small>
                </>
            ) : null}
        </div>
    );
}
