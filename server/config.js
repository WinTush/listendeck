// Server settings. Every value can be overridden with an environment variable.

function num(name, fallback) {
  const raw = process.env[name];
  const value = raw === undefined || raw === "" ? NaN : Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

/** @typedef {ReturnType<typeof loadConfig>} Config */

export function loadConfig(overrides = {}) {
  return {
    /** Postgres connection string (Neon pooled URL in production). */
    databaseUrl: process.env.DATABASE_URL || process.env.POSTGRES_URL || "",
    /** Optional ListenBrainz token: requests then count against one account's quota. */
    lbToken: process.env.LB_TOKEN || "",
    lbBaseUrl: process.env.LB_BASE_URL || "https://api.listenbrainz.org/1",
    userAgent: process.env.LB_USER_AGENT || "listendeck/1.0 (+https://listendeck.vercel.app)",
    cronSecret: process.env.CRON_SECRET || "",
    /** Gap between ListenBrainz calls across every server instance. */
    lbMinIntervalMs: num("LB_MIN_INTERVAL_MS", 1100),
    /** If the next ListenBrainz slot is further away than this, answer "busy". */
    lbMaxWaitMs: num("LB_MAX_WAIT_MS", 8000),
    lbTimeoutMs: num("LB_TIMEOUT_MS", 15000),
    pageSize: 1000,
    /** Work done by one sync request before it reports progress. */
    stepBudgetMs: num("SYNC_STEP_BUDGET_MS", 20000),
    cronBudgetMs: num("CRON_BUDGET_MS", 240000),
    leaseMs: num("SYNC_LEASE_MS", 90000),
    /** A UTC month is final this long after it ends (48 h late listens + 14 h time zones). */
    finalDelaySec: 62 * 3600,
    /** Each refresh of new listens re-reads this much already-held history. */
    headOverlapSec: 72 * 3600,
    /** Do not look for new listens more often than this per user. */
    headMinIntervalSec: num("SYNC_HEAD_INTERVAL_SEC", 120),
    /** Delete a user's cache after this many days without a visit. */
    retentionDays: num("RETENTION_DAYS", 180),
    /** Cached listens may use this much space (Neon's free plan has 1 GB); least recently seen users go first. */
    storageBudgetMb: num("STORAGE_BUDGET_MB", 800),
    /** Oldest date a client may ask the server to cache. */
    minFromSec: Date.UTC(2002, 0, 1) / 1000,
    ...overrides,
  };
}
