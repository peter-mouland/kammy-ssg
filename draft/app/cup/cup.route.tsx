/* Location: app/cup/cup.route.tsx */

import type { LoaderFunctionArgs, MetaFunction } from 'react-router';
import { data } from 'react-router';
import { getUserSelection } from '../_shared/features/user-selection/user-selection.utils';
import { describeGameweekAvailability } from '../_shared/lib/gameweek-availability';
import { cupEligibleManagers } from '../_shared/lib/league-divisions';
import { friendlyErrorResponse } from '../_shared/lib/loader-error';
import { readDivisions } from '../_shared/lib/sheets/divisions';
import { readPlayerGameweekPointsFromSheet } from '../_shared/lib/sheets/player-gw-points';
import { readUserTeams } from '../_shared/lib/sheets/user-teams';
import { CupPage } from './cup.page';
import { buildCupStageTabs } from './lib/cup-config';
import { isDeadlinePassed } from './lib/cup-deadlines';
import { buildStageMatchups } from './lib/cup-matchups';
import { buildPlayerNameMap } from './lib/cup-scoring';
import { playoffRoundsFromBracket } from './lib/knockout';
import { getCupPageData } from './server/cup.server';
import { readCupBracket, readCupConfig, readCupSubmissions } from './server/cup-sheets';
import type { CupPageData } from './types/cup-page-types';
import type { CupStageId } from './types/cup-types';

export const meta: MetaFunction = () => {
    return [
        { title: 'Cup - Fantasy Football Draft' },
        { name: 'description', content: 'Cup standings and knockout progress' },
    ];
};

const EMPTY: CupPageData = {
    hasConfig: false,
    activeStage: null,
    stageTabs: [],
    leagueGameweeks: [],
    activeLeagueGameweek: null,
    round: null,
    gameweek: 0,
    deadlinePassed: false,
    rows: [],
    standings: [],
    leagueTables: [],
    qualifiers: [],
    bracket: [],
    selectedGameweek: 0,
    gameweekOptions: [],
    stageMatchups: [],
    userTeams: [],
    selectedUserId: null,
};

export async function loader({ request }: LoaderFunctionArgs) {
    const { fplApiCache } = await import('../_shared/lib/fpl/api-cache');
    const [selectionGameweekData, events, allUserTeams, fplPlayersByCode] = await Promise.all([
        // Selection, because a cup round is entered before its deadline and the page shows
        // who has submitted. Falling back to the round just played matters at the end of a
        // season: nothing is open, but there is still a final to look at.
        Promise.all([fplApiCache.getSelectionGameweekData(), fplApiCache.getScoringGameweekData()]).then(
            ([selection, scoring]) => selection ?? scoring,
        ),
        fplApiCache.getFplEvents(),
        readUserTeams(),
        fplApiCache.getPlayersByCode().catch(() => ({})),
    ]);

    // Only divisions whose `cup` flag is set take part. Without this the cup silently
    // includes every manager in the league -- no crash, just the wrong competition, with
    // people ranked for the 16 qualifying places who should not be in the running.
    const userTeams = cupEligibleManagers(allUserTeams, await readDivisions());

    // No current gameweek is an explainable state, not a crash. Distinguishes an
    // unpopulated database from a season that has ended or not yet begun.
    const availability = describeGameweekAvailability(events, selectionGameweekData);
    if (!availability.available) {
        throw friendlyErrorResponse(availability.title, availability.detail);
    }
    // Past the guard there is a gameweek; take it from the guard rather than re-reading
    // the nullable it was given, so the rest of the loader needs no further checks.
    const selectionGameweek = availability.gameweek;

    const selectedUserId = getUserSelection(request).selectedUserId;

    // The cup config/sheet may not be set up yet — degrade gracefully rather than 500.
    try {
        const [cupConfig, submissions, pointsRows, bracket] = await Promise.all([
            readCupConfig(),
            readCupSubmissions(),
            readPlayerGameweekPointsFromSheet(),
            readCupBracket().catch(() => []),
        ]);

        // Resolve which stage tab and gameweek to view:
        // 1. Explicit ?gameweek=N wins (keeps deep links & knockout leg switches working)
        // 2. Explicit ?stage=... selects that stage tab's active/first gameweek
        // 3. Default: current gameweek if it is a cup or play-off gameweek, else first cup gameweek.
        const { resolveCupRounds } = await import('./lib/cup-config');
        const playoffRounds = playoffRoundsFromBracket(bracket);
        const stageTabs = buildCupStageTabs(cupConfig, bracket);
        const cupGameweeks = [
            ...resolveCupRounds(cupConfig).map((round) => round.gameweek),
            ...playoffRounds.map((round) => round.gameweek),
        ].filter((gw) => Number.isInteger(gw) && gw > 0);
        const searchParams = new URL(request.url).searchParams;
        const requestedGw = Number.parseInt(searchParams.get('gameweek') ?? '', 10);
        const requestedStage = searchParams.get('stage') as CupStageId | null;
        const currentId = selectionGameweek.fplEvent.id;

        const stageTab = requestedStage ? stageTabs.find((tab) => tab.stage === requestedStage) : undefined;
        let selectedGameweek: number;
        if (Number.isInteger(requestedGw) && requestedGw > 0) {
            selectedGameweek = requestedGw;
        } else if (stageTab) {
            selectedGameweek = stageTab.gameweeks.includes(currentId)
                ? currentId
                : (stageTab.gameweeks[0] ?? currentId);
        } else {
            selectedGameweek = cupGameweeks.includes(currentId) ? currentId : (cupGameweeks[0] ?? currentId);
        }
        const gameweekData = events.find((event) => event.fplEvent.id === selectedGameweek) ?? selectionGameweek;

        const playerNameByCode = buildPlayerNameMap(pointsRows, fplPlayersByCode);
        const pageData = getCupPageData({
            userTeams,
            gameweekData,
            events,
            cupConfig,
            submissions,
            pointsRows,
            playerNameByCode,
            extraRounds: playoffRounds,
        });

        const activeStage = pageData.round?.stage ?? stageTab?.stage ?? null;

        // For a knockout or play-off stage, pair the drawn bracket into head-to-head matchups with scores.
        const eventsById = new Map(events.map((event) => [event.fplEvent.id, event]));
        const userNameById = new Map(userTeams.map((team) => [team.userId, team.userName]));
        const stageMatchups =
            pageData.round && pageData.round.stage !== 'league'
                ? buildStageMatchups({
                      bracket,
                      round: pageData.round,
                      cupConfig,
                      submissions,
                      pointsRows,
                      userNameById,
                      playerNameByCode,
                      deadlinePassedFor: (gameweek) => {
                          const event = eventsById.get(gameweek);
                          return event ? isDeadlinePassed(event) : false;
                      },
                  })
                : [];

        return data<CupPageData>({
            ...pageData,
            activeStage,
            stageTabs,
            bracket,
            stageMatchups,
            userTeams,
            selectedUserId,
        });
    } catch (error) {
        if (error instanceof Response) throw error;
        console.error('Cup loader (config/submissions) error:', error);
        return data<CupPageData>({ ...EMPTY, gameweek: selectionGameweek.fplEvent.id, userTeams, selectedUserId });
    }
}

export default CupPage;
