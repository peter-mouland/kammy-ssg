/* Location: app/cup/cup-admin.route.tsx */

import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from 'react-router';
import { data } from 'react-router';
import { requestFormData } from '../_shared/lib/form-data';
import { cupEligibleManagers } from '../_shared/lib/league-divisions';
import { readDivisions } from '../_shared/lib/sheets/divisions';
import { readPlayerGameweekPointsFromSheet } from '../_shared/lib/sheets/player-gw-points';
import { readUserTeams } from '../_shared/lib/sheets/user-teams';
import { CupAdminPage } from './cup-admin.page';
import { buildGameweekOptions, parseAndValidateCupConfigForm } from './lib/cup-config';
import { leagueName } from './lib/cup-leagues';
import { summarizePointsSheet } from './lib/cup-scoring';
import { fisherYatesShuffle, pairIntoMatchups, playoffRoundsFromBracket } from './lib/knockout';
import {
    readCupBracket,
    readCupConfig,
    readCupSubmissions,
    writeCupBracket,
    writeCupConfig,
} from './server/cup-sheets';
import {
    CUP_ADMIN_ACTION_REFRESH_POINTS,
    type CupAdminActionData,
    type CupAdminPageData,
    type CupGameweekOption,
} from './types/cup-page-types';
import type { CupConfig } from './types/cup-types';

export const meta: MetaFunction = () => [{ title: 'Cup Admin - Fantasy Football Draft' }];

export async function loader(_args: LoaderFunctionArgs) {
    try {
        const [config, bracket, submissions, pointsRows, userTeams] = await Promise.all([
            readCupConfig().catch(() => null),
            readCupBracket().catch(() => []),
            readCupSubmissions(),
            readPlayerGameweekPointsFromSheet().catch(() => null),
            readUserTeams(),
        ]);

        const pointsError = pointsRows === null;
        const resolvedPointsRows = pointsRows ?? [];
        const pointsSummary = summarizePointsSheet(resolvedPointsRows);
        let qualifiers: CupAdminPageData['qualifiers'] = [];
        let gameweekOptions: CupGameweekOption[] = [];
        let leagues: CupAdminPageData['leagues'] = [];
        let managerCount = 0;
        let divisionsError = false;
        if (config) {
            // A failed Divisions read is an outage, not zero managers: say so
            // on the page rather than letting the count read as a data problem
            // or ranking managers from non-cup divisions as qualifiers.
            const divisions = await readDivisions().catch(() => null);
            if (divisions === null) {
                divisionsError = true;
            } else {
                const eligible = cupEligibleManagers(userTeams, divisions);
                managerCount = eligible.length;

                const { getCupStandings } = await import('./server/cup.server');
                qualifiers = getCupStandings({
                    userTeams: eligible,
                    cupConfig: config,
                    submissions,
                    pointsRows: resolvedPointsRows,
                }).qualifiers;
            }
            gameweekOptions = buildGameweekOptions(config, playoffRoundsFromBracket(bracket, { openOnly: true }));
            const userNameById = new Map(userTeams.map((team) => [team.userId, team.userName]));
            leagues = (config.leagues ?? []).map((managerIds, index) => ({
                name: leagueName(index),
                members: managerIds.map((manager) => userNameById.get(manager) ?? manager),
            }));
        }

        return data<CupAdminPageData>({
            config,
            qualifiers,
            bracket,
            gameweekOptions,
            leagues,
            managerCount,
            divisionsError,
            pointsError,
            pointsSummary,
        });
    } catch (error) {
        console.error('Cup admin loader error:', error);
        return data<CupAdminPageData>({
            config: null,
            qualifiers: [],
            bracket: [],
            gameweekOptions: [],
            leagues: [],
            managerCount: 0,
            pointsError: true,
            pointsSummary: { playerCount: 0, latestGameweek: null },
        });
    }
}

export async function action({ request, context }: ActionFunctionArgs) {
    try {
        const formData = await requestFormData({ request, context });
        const actionType = String(formData.get('actionType') ?? '');

        if (actionType === 'setConfig') {
            const parsed = parseAndValidateCupConfigForm({
                league: String(formData.get('league') ?? ''),
                r16: String(formData.get('r16') ?? ''),
                qf: String(formData.get('qf') ?? ''),
                sf: String(formData.get('sf') ?? ''),
                final: String(formData.get('final') ?? ''),
            });
            if (!parsed.valid) {
                return data<CupAdminActionData>({ success: false, error: parsed.error });
            }

            // Generated leagues live in the same config rows: keep them, or saving
            // gameweeks would silently un-generate the leagues. A failed read
            // must fail the save, not default the leagues to empty.
            const existing = await readCupConfig();
            const config: CupConfig = {
                season: String(formData.get('season') ?? ''),
                ...parsed.gameweeks,
                leagueSize: existing.leagueSize ?? 0,
                leagues: existing.leagues ?? [],
            };
            await writeCupConfig(config);
            return data<CupAdminActionData>({ success: true, message: 'Cup gameweeks saved.' });
        }

        if (actionType === 'generateLeagues') {
            const leagueSize = Number.parseInt(String(formData.get('leagueSize') ?? ''), 10);
            const [config, allUserTeams, divisions] = await Promise.all([
                readCupConfig(),
                readUserTeams(),
                readDivisions(),
            ]);
            // Never reshuffle the leagues mid-stage: once the first league
            // gameweek's deadline has passed, managers have been following
            // these tables. Same anti-clobber rule as advancing a round (#176).
            const firstLeagueGameweek = config.league.length > 0 ? Math.min(...config.league) : undefined;
            if (firstLeagueGameweek === undefined) {
                return data<CupAdminActionData>({
                    success: false,
                    error: 'Save the cup gameweeks first, then generate the leagues.',
                });
            }
            const { fplApiCache } = await import('../_shared/lib/fpl/api-cache');
            const events = await fplApiCache.getFplEvents();
            const firstEvent = events.find((event) => event.fplEvent.id === firstLeagueGameweek);
            const { isDeadlinePassed } = await import('./lib/cup-deadlines');
            if (!firstEvent) {
                return data<CupAdminActionData>({
                    success: false,
                    error: `Gameweek ${firstLeagueGameweek} is not in the FPL calendar, so the league stage start cannot be checked.`,
                });
            }
            if (isDeadlinePassed(firstEvent)) {
                return data<CupAdminActionData>({
                    success: false,
                    error: `The league stage started at GW${firstLeagueGameweek}, so the leagues can no longer be regenerated.`,
                });
            }
            const eligible = cupEligibleManagers(allUserTeams, divisions);
            if (eligible.length < 2) {
                return data<CupAdminActionData>({ success: false, error: 'Not enough cup managers to draw leagues.' });
            }
            const { generateLeagues } = await import('./lib/cup-leagues');
            let leagues: string[][];
            try {
                leagues = generateLeagues(
                    eligible.map((team) => team.userId),
                    leagueSize,
                );
            } catch (error) {
                return data<CupAdminActionData>({
                    success: false,
                    error: error instanceof Error ? error.message : 'Invalid league size.',
                });
            }
            await writeCupConfig({ ...config, leagueSize, leagues });
            return data<CupAdminActionData>({
                success: true,
                message: `Generated ${leagues.length} leagues from ${eligible.length} managers (${leagues
                    .map((league) => league.length)
                    .join(', ')} per league).`,
            });
        }

        if (actionType === 'generateDraw') {
            // Do not swallow readCupBracket() failures: a transient Sheets error
            // must abort rather than make a live bracket look empty and clobber it.
            const [config, bracket, submissions, pointsRows, allUserTeams, divisions] = await Promise.all([
                readCupConfig(),
                readCupBracket(),
                readCupSubmissions(),
                readPlayerGameweekPointsFromSheet(),
                readUserTeams(),
                readDivisions(),
            ]);
            const hasKnockoutResults = bracket.some(
                (matchup) =>
                    matchup.winner || matchup.homeAggregate !== undefined || matchup.awayAggregate !== undefined,
            );
            if (hasKnockoutResults) {
                return data<CupAdminActionData>({
                    success: false,
                    error: 'Cannot regenerate the Round of 16 draw once knockout results have been recorded.',
                });
            }
            const userTeams = cupEligibleManagers(allUserTeams, divisions);
            const { getCupStandings } = await import('./server/cup.server');
            const { qualifiers } = getCupStandings({ userTeams, cupConfig: config, submissions, pointsRows });
            if (qualifiers.length < 2) {
                return data<CupAdminActionData>({ success: false, error: 'Not enough qualifiers to draw yet.' });
            }
            const order = fisherYatesShuffle(
                qualifiers.map((q) => q.manager),
                () => Math.random(),
            );
            await writeCupBracket(pairIntoMatchups(order, 'r16'));
            return data<CupAdminActionData>({ success: true, message: 'Round of 16 draw generated.' });
        }

        if (actionType === 'resolveTie') {
            const stage = String(formData.get('stage') ?? '');
            const tie = Number.parseInt(String(formData.get('tie') ?? ''), 10);
            const { resolveTieAction } = await import('./server/actions/resolve-tie.action');
            const result = await resolveTieAction({ stage, tie });
            return data<CupAdminActionData>(result);
        }

        if (actionType === 'generateAutopicks') {
            const gameweek = Number.parseInt(String(formData.get('gameweek') ?? ''), 10);
            const { generateAutopicksAction } = await import('./server/actions/generate-autopicks.action');
            const result = await generateAutopicksAction({ gameweek });
            return data<CupAdminActionData>(result);
        }

        if (actionType === 'createPlayoff') {
            const stage = String(formData.get('stage') ?? '');
            const tie = Number.parseInt(String(formData.get('tie') ?? ''), 10);
            const gameweek = Number.parseInt(String(formData.get('gameweek') ?? ''), 10);
            const { createPlayoffAction } = await import('./server/actions/create-playoff.action');
            const result = await createPlayoffAction({ stage, tie, gameweek });
            return data<CupAdminActionData>(result);
        }

        if (actionType === 'advanceRound') {
            const stage = String(formData.get('stage') ?? '');
            const { advanceRoundAction } = await import('./server/actions/advance-round.action');
            const result = await advanceRoundAction({ stage });
            return data<CupAdminActionData>(result);
        }

        if (actionType === CUP_ADMIN_ACTION_REFRESH_POINTS) {
            const { refreshCupPointsAction } = await import('./server/actions/refresh-cup-points.action');
            const result = await refreshCupPointsAction();
            return data<CupAdminActionData>(result);
        }

        return data<CupAdminActionData>({ success: false, error: `Unknown action: ${actionType}` });
    } catch (error) {
        console.error('Cup admin action error:', error);
        return data<CupAdminActionData>({
            success: false,
            error: error instanceof Error ? error.message : 'Cup admin action failed',
        });
    }
}

export default CupAdminPage;
