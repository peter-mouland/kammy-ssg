/* Location: app/cup/lib/cup-visibility.ts */

/**
 * Public visibility of a manager's cup team for a round.
 * - not_submitted: no counting team on record (rejected rows do not count)
 * - submitted_hidden: counting team on record, but hidden until the deadline passes
 *   (or while `subsConfirmed` is false, if a caller gates on confirmation)
 * - revealed: deadline passed (and `subsConfirmed` is true), so the team + points are shown
 */
export type CupTeamVisibility = 'not_submitted' | 'submitted_hidden' | 'revealed';

export function getTeamVisibility(params: {
    hasSubmission: boolean;
    deadlinePassed: boolean;
    subsConfirmed: boolean;
}): CupTeamVisibility {
    if (!params.hasSubmission) return 'not_submitted';
    if (params.deadlinePassed && params.subsConfirmed) return 'revealed';
    return 'submitted_hidden';
}

export function isRevealed(visibility: CupTeamVisibility): boolean {
    return visibility === 'revealed';
}
