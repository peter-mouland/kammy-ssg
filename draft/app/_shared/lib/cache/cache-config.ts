// app/_shared/lib/cache/cache-config.ts
// Updated cache configuration for multi-division draft support

/** biome-ignore-all lint/style/useNamingConvention: <consts in'it> */

/**
 * Cache configuration with per-endpoint TTLs and invalidation rules
 * Centralizes all cache timing decisions in one place
 */

// Cache TTL configurations (in milliseconds)
const CACHE_TTL = {
    // FPL API Data - relatively static during gameWeek
    // 1 hour. The transfers page reads FPL's injury and suspension news from it, which changes
    // through the week and fastest before a deadline, when managers are making transfers. It is
    // only fetched when a page asks for it, so a quiet week costs nothing. /admin/new-players
    // shares the key, and fresher is harmless there.
    FPL_BOOTSTRAP: 60 * 60 * 1000,
    // 5 min. The fixture SCHEDULE changes rarely, but `started` and `finished` on it are
    // what the scoring badge reads to decide whether points need re-running -- at 24h it
    // could sit green through an entire match weekend. The transfers page also reads it,
    // for each club's next gameweeks; the schedule is all it needs, so 5 min is plenty fresh.
    FPL_FIXTURES: 5 * 60 * 1000,
    // 24h - player list changes rarely; invalidated by FPL_DATA_UPDATED.
    // Read by /cup (revealed player-name fallback), /cup/submit (catalog/club metadata), and player/scoring loaders.
    FPL_PLAYERS: 24 * 60 * 60 * 1000,
    FPL_TEAMS: 24 * 60 * 60 * 1000, // 24 hours - team data very static
    FPL_EVENTS: 4 * 60 * 60 * 1000, // 4 hours - gameWeek data changes rarely
    FPL_PLAYER_STATS: 24 * 60 * 60 * 1000, // 24 hours - detailed player stats change rarely

    // Google Sheets Data - manual data entry, changes less frequently
    SHEETS_DIVISIONS: 24 * 60 * 60 * 1000, // 24 hours - division structure rarely changes
    SHEETS_USER_TEAMS: 24 * 60 * 60 * 1000, // 24 hours - manager data rarely changes
    SHEETS_DRAFT_STATE: 2 * 60 * 1000, // 2 minutes - draft state changes during drafts (reduced from 5 min)
    SHEETS_DRAFT_ORDERS: 24 * 60 * 60 * 1000, // 24 hours - draft order set before draft
    SHEETS_DRAFT: 2 * 60 * 1000, // 2 minutes - draft picks change during drafts (reduced from 5 min)
    // 30s - read by /transfers, /admin/transfers, and /cup/submit (projected squad).
    // Invalidated immediately on transfer submission/approval via TRANSFERS_UPDATED(divisionId).
    SHEETS_TRANSFERS: 30 * 1000,
    SHEETS_PLAYERS: 24 * 60 * 60 * 1000, // 24 hours - player positions might be updated
    SHEETS_CUP: 30 * 1000, // 30s - cup submissions change up to the deadline
    SHEETS_CUP_CONFIG: 5 * 60 * 1000, // 5 min - stage->gameweek map, changed rarely by admin
    // 15 min - which published Google Doc /rules embeds. Swapped rarely; editing the doc's
    // text does not touch this cache at all. SHEETS_CLEAR applies a swap immediately.
    SHEETS_RULES_SETTINGS: 15 * 60 * 1000,

    // Firebase/Firestore Data - real-time or frequently changing
    FIREBASE_DRAFT_STATE: 150 * 1000, // 150 seconds - changes rapidly during draft
    FIREBASE_DRAFT_PICKS: 300 * 1000, // 300 seconds - picks happen frequently during draft
    FIRESTORE_CACHE_STATUS: 1 * 60 * 1000, // 1 minute - cache health status

    // NEW: Draft sync comparison data
    DRAFT_SYNC_COMPARISON: 2 * 60 * 1000, // 2 minutes
    DRAFT_SYNC_ALL_COMPARISONS: 2 * 60 * 1000, // 2 minutes

    // Default fallbacks
    DEFAULT: 1 * 60 * 1000, // 1 minute default
    SHORT: 30 * 1000, // 30 seconds for frequently changing data
    MEDIUM: 5 * 60 * 1000, // 5 minutes for moderately static data
    LONG: 30 * 60 * 1000, // 30 minutes for very static data
} as const;

/**
 * Cache key patterns for organized invalidation
 */
export const CACHE_KEYS = {
    // FPL API keys
    FPL: {
        BOOTSTRAP: 'fpl:bootstrap',
        FIXTURES: 'fpl:fixtures',
        PLAYERS: 'fpl:players',
        TEAMS: 'fpl:teams',
        EVENTS: 'fpl:events',
        CACHE_HEALTH: 'fpl:cache-health',
        TEAMS_BY_CODE: 'fpl:teams-by-code',
        PLAYER_STATS: (playerId: string) => `fpl:player-stats:${playerId}`,
        BATCH_PLAYER_STATS: (playerIds: string[]) => `fpl:batch-stats:${playerIds.sort().join(',')}`,
        GAMEWEEK_LIVE: (gw: number) => `fpl:gameweek-live:${gw}`,
    },

    // Google Sheets keys
    SHEETS: {
        DIVISIONS: 'sheets:divisions',
        USER_TEAMS: 'sheets:user-teams',
        DRAFT_STATE: 'sheets:draft-state',
        DRAFT_STATE_BY_DIVISION: (divisionId: string) => `sheets:draft-state:${divisionId}`, // NEW: Division-specific cache
        DRAFT_ORDERS: 'sheets:draft-orders',
        DRAFT: 'sheets:draft-picks',
        TRANSFERS: (divisionId: string) => `sheets:transfers:${divisionId}`,
        PLAYERS: 'sheets:players',
        // Cup is cross-division, so a single (non-division-scoped) key.
        CUP: 'sheets:cup',
        CUP_CONFIG: 'sheets:cup-config',
        CUP_BRACKET: 'sheets:cup-bracket',
        RULES_SETTINGS: 'sheets:rules-settings',
    },

    // Firebase keys
    FIREBASE: {
        DRAFT_STATE: (divisionId: string) => `firebase:draft-state:${divisionId}`,
        DRAFT_PICKS: (divisionId: string) => `firebase:draft-picks:${divisionId}`,
        CACHE_STATUS: 'firebase:cache-status',
    },

    // Draft sync comparison keys
    DRAFT_SYNC: {
        COMPARISON: (divisionId: string) => `draft-sync:comparison:${divisionId}`,
        ALL_COMPARISONS: 'draft-sync:all-comparisons',
    },
} as const;

/**
 * Cache invalidation rules - which caches to clear when certain actions happen
 */
export const CACHE_INVALIDATION_RULES = {
    // When FPL data is refreshed (e.g. cron @ 11pm)
    FPL_DATA_UPDATED: [
        CACHE_KEYS.FPL.BOOTSTRAP,
        CACHE_KEYS.FPL.FIXTURES,
        CACHE_KEYS.FPL.PLAYERS,
        CACHE_KEYS.FPL.TEAMS,
        CACHE_KEYS.FPL.EVENTS,
        CACHE_KEYS.FPL.CACHE_HEALTH,
        CACHE_KEYS.FPL.TEAMS_BY_CODE,
        'fpl:player-stats:', // Pattern - invalidates all player stats
        'fpl:gameweek-live:', // Pattern - invalidates all live gameweek scores
    ],

    // When transfers add submitted by managers
    TRANSFERS_UPDATED: (divisionId: string) => [CACHE_KEYS.SHEETS.TRANSFERS(divisionId)],

    // When a cup team is submitted (by a manager or admin)
    CUP_SUBMITTED: [CACHE_KEYS.SHEETS.CUP],

    // When an admin changes the stage->gameweek mapping
    // Submissions are read against that mapping, so they have to go too
    CUP_CONFIG_CHANGED: [CACHE_KEYS.SHEETS.CUP_CONFIG, CACHE_KEYS.SHEETS.CUP],

    // When an admin edits the knockout bracket
    CUP_BRACKET_UPDATED: [CACHE_KEYS.SHEETS.CUP_BRACKET],

    // When an admin refreshes the player-gw-points sheet for the cup:
    // drop cached per-player FPL stats (24h TTL) for fresh match history and
    // the Players sheet so tracked-player edits are re-read against the cached FPL player list.
    CUP_POINTS_REFRESH: ['fpl:player-stats:', CACHE_KEYS.SHEETS.PLAYERS],

    // When draft actions happen - UPDATED for multi-division
    DRAFT_ACTION: (divisionId: string) => [
        CACHE_KEYS.FIREBASE.DRAFT_STATE(divisionId),
        CACHE_KEYS.FIREBASE.DRAFT_PICKS(divisionId),
        CACHE_KEYS.SHEETS.DRAFT,
        CACHE_KEYS.SHEETS.DRAFT_STATE, // Invalidate all draft states
        CACHE_KEYS.SHEETS.DRAFT_STATE_BY_DIVISION(divisionId), // Invalidate division-specific state
        CACHE_KEYS.SHEETS.DRAFT_ORDERS,
        CACHE_KEYS.DRAFT_SYNC.COMPARISON(divisionId), // NEW: Invalidate sync comparison
        CACHE_KEYS.DRAFT_SYNC.ALL_COMPARISONS, // NEW: Invalidate all comparisons
    ],

    // NEW: When draft sync happens
    DRAFT_SYNC_ACTION: (divisionId: string) => [
        CACHE_KEYS.DRAFT_SYNC.COMPARISON(divisionId),
        CACHE_KEYS.DRAFT_SYNC.ALL_COMPARISONS,
        CACHE_KEYS.FIREBASE.DRAFT_STATE(divisionId),
        CACHE_KEYS.FIREBASE.DRAFT_PICKS(divisionId),
        CACHE_KEYS.SHEETS.DRAFT,
        CACHE_KEYS.SHEETS.DRAFT_STATE,
    ],

    SHEETS_CLEAR: (divisionId: string) => [
        CACHE_KEYS.SHEETS.TRANSFERS(divisionId),
        CACHE_KEYS.SHEETS.DRAFT,
        CACHE_KEYS.SHEETS.DRAFT_STATE,
        CACHE_KEYS.SHEETS.DRAFT_STATE_BY_DIVISION(divisionId), // NEW: Clear division-specific state
        CACHE_KEYS.SHEETS.DRAFT_ORDERS,
        CACHE_KEYS.SHEETS.PLAYERS,
        CACHE_KEYS.SHEETS.DIVISIONS,
        CACHE_KEYS.SHEETS.USER_TEAMS,
        CACHE_KEYS.SHEETS.RULES_SETTINGS,
        CACHE_KEYS.DRAFT_SYNC.COMPARISON(divisionId), // NEW: Clear sync comparison
        CACHE_KEYS.DRAFT_SYNC.ALL_COMPARISONS, // NEW: Clear all comparisons
    ],
} as const;

/**
 * Get TTL for a specific cache key
 */
export function getCacheTTL(key: string): number {
    // FPL keys
    if (key.includes('fpl:cache-health')) return CACHE_TTL.FIRESTORE_CACHE_STATUS;
    if (key.includes('fpl:bootstrap')) return CACHE_TTL.FPL_BOOTSTRAP;
    if (key.includes('fpl:fixtures')) return CACHE_TTL.FPL_FIXTURES;
    if (key.includes('fpl:players')) return CACHE_TTL.FPL_PLAYERS;
    if (key.includes('fpl:teams')) return CACHE_TTL.FPL_TEAMS;
    if (key.includes('fpl:events')) return CACHE_TTL.FPL_EVENTS;
    if (key.includes('fpl:gameweek-live')) return CACHE_TTL.FPL_PLAYER_STATS;
    if (key.includes('fpl:player-stats') || key.includes('fpl:batch-stats')) return CACHE_TTL.FPL_PLAYER_STATS;

    // Sheets keys
    if (key.includes('sheets:divisions')) return CACHE_TTL.SHEETS_DIVISIONS;
    if (key.includes('sheets:user-teams')) return CACHE_TTL.SHEETS_USER_TEAMS;
    if (key.includes('sheets:players')) return CACHE_TTL.SHEETS_PLAYERS;
    if (key.includes('sheets:transfers')) return CACHE_TTL.SHEETS_TRANSFERS;
    if (key.includes('sheets:cup-config')) return CACHE_TTL.SHEETS_CUP_CONFIG;
    if (key.includes('sheets:cup-bracket')) return CACHE_TTL.SHEETS_CUP_CONFIG;
    if (key.includes('sheets:rules-settings')) return CACHE_TTL.SHEETS_RULES_SETTINGS;
    if (key.includes('sheets:cup')) return CACHE_TTL.SHEETS_CUP;
    if (key.includes('sheets:draft-state')) return CACHE_TTL.SHEETS_DRAFT_STATE;
    if (key.includes('sheets:draft-picks')) return CACHE_TTL.SHEETS_DRAFT;
    if (key.includes('sheets:draft-orders')) return CACHE_TTL.SHEETS_DRAFT_ORDERS;

    // Firebase keys
    if (key.includes('firebase:draft-state')) return CACHE_TTL.FIREBASE_DRAFT_STATE;
    if (key.includes('firebase:draft-picks')) return CACHE_TTL.FIREBASE_DRAFT_PICKS;
    if (key.includes('firebase:cache-status')) return CACHE_TTL.FIRESTORE_CACHE_STATUS;

    // NEW: Draft sync comparison keys
    if (key.includes('draft-sync:comparison')) return CACHE_TTL.DRAFT_SYNC_COMPARISON;
    if (key.includes('draft-sync:all-comparisons')) return CACHE_TTL.DRAFT_SYNC_ALL_COMPARISONS;

    // Default
    return CACHE_TTL.DEFAULT;
}

type InvalidationRules = typeof CACHE_INVALIDATION_RULES;

/** The arguments a rule needs, or none for the rules that are a fixed key list. */
type RuleParams<K extends keyof InvalidationRules> = InvalidationRules[K] extends (...args: infer P) => unknown
    ? P
    : [];

/**
 * Resolve an action to the cache keys it invalidates
 *
 * Typed against the rules themselves, so a call site cannot name a rule that does not
 * exist, nor forget the divisionId that a division-scoped rule needs.
 */
export function getInvalidationKeys<K extends keyof InvalidationRules>(action: K, ...params: RuleParams<K>): string[] {
    const rule: unknown = CACHE_INVALIDATION_RULES[action];
    if (typeof rule === 'function') {
        return [...(rule as (...args: RuleParams<K>) => readonly string[])(...params)];
    }
    return [...(rule as readonly string[])];
}
