// Sync engine: keeps a user's cached listens complete and current.
//
// Coverage is one contiguous range [covered_from, synced_to). Two resumable
// "walks" page backward through ListenBrainz with max_ts:
//   head: from now down to a little before synced_to, to pick up new and late
//         listens (and to re-read a whole month once it becomes final);
//   tail: a backfill below covered_from, or a full re-check ("verify") of the
//         covered range after ListenBrainz's listen count stops adding up.
// Listens are written one UTC month at a time, when the walk passes the start
// of that month, so a stored month is never half-written.

import { randomUUID } from "node:crypto";
import { listenToTuple, listenKey, F } from "../shared/listen-format.js";
import { monthOf, monthStart, monthEnd, nextMonth, prevMonth, MAX_TZ_OFFSET_SEC } from "../shared/stats/time.js";
import { readChunk, writeChunk, listChunks, heldTotal, encodeTuples, decodeTuples } from "./chunks.js";
import { BusyError, HttpError, UpstreamError } from "./errors.js";
import { toNum, changed } from "./db/index.js";

/**
 * @typedef {import("./db/index.js").Db} Db
 * @typedef {import("./config.js").Config} Config
 * @typedef {{
 *   db: Db,
 *   lb: { getListens: Function, getListenCount: Function },
 *   config: Config,
 *   now: () => number,
 * }} Ctx
 * @typedef {{
 *   kind: "head" | "backfill" | "verify",
 *   high: number | null,
 *   low: number,
 *   cursor: number | null,
 *   month: string | null,
 *   startedAt: number,
 *   pages: number,
 * }} Job
 */

const NAME_RE = /^[^\u0000-\u001f\u007f/\\?#%]{1,64}$/;

/** @param {unknown} raw */
export function normalizeName(raw) {
  const display = typeof raw === "string" ? raw.trim() : "";
  if (!NAME_RE.test(display)) {
    throw new HttpError(400, "bad_name", "That is not a valid ListenBrainz user name");
  }
  return { key: display.toLowerCase(), display };
}

/** Months are cached in UTC, so reach back far enough for any time zone. */
export function alignFrom(fromSec, config) {
  const clamped = Math.max(config.minFromSec, Math.floor(fromSec) - MAX_TZ_OFFSET_SEC);
  return monthStart(monthOf(clamped));
}

export function defaultFrom(nowSec) {
  return Date.UTC(new Date(nowSec * 1000).getUTCFullYear(), 0, 1) / 1000;
}

/** Latest UTC month that ended long enough ago to be final. */
export function latestEligibleMonth(nowSec, config) {
  return prevMonth(monthOf(nowSec - config.finalDelaySec));
}

function laterMonth(a, b) {
  if (!a) return b;
  if (!b) return a;
  return a > b ? a : b;
}

/** Final months run from the first covered month through this one. */
export function effectiveFinalThrough(user) {
  if (user.coveredFrom === null) return user.finalThrough;
  return laterMonth(user.finalThrough, prevMonth(monthOf(user.coveredFrom)));
}

// ---------------------------------------------------------------------------
// Users

const USER_SELECT = `SELECT name, display_name, wanted_from, covered_from, synced_to, final_through,
  history_from, last_head_at, lb_count, count_offset, pending_offset, dirty,
  head_job, head_buf, tail_job, tail_buf, last_seen, created_at FROM users WHERE name = $1`;

function parseJob(value) {
  if (!value) return null;
  return typeof value === "string" ? JSON.parse(value) : value;
}

/** @param {Db} db @param {string} key */
export async function loadUser(db, key) {
  const { rows } = await db.query(USER_SELECT, [key]);
  if (!rows.length) return null;
  const r = rows[0];
  return {
    name: r.name,
    displayName: r.display_name,
    wantedFrom: toNum(r.wanted_from),
    coveredFrom: toNum(r.covered_from),
    syncedTo: toNum(r.synced_to),
    finalThrough: r.final_through || null,
    historyFrom: toNum(r.history_from),
    lastHeadAt: toNum(r.last_head_at),
    lbCount: toNum(r.lb_count),
    countOffset: toNum(r.count_offset),
    pendingOffset: toNum(r.pending_offset),
    dirty: Boolean(r.dirty),
    headJob: /** @type {Job | null} */ (parseJob(r.head_job)),
    headBuf: r.head_buf ? decodeTuples(r.head_buf) : [],
    tailJob: /** @type {Job | null} */ (parseJob(r.tail_job)),
    tailBuf: r.tail_buf ? decodeTuples(r.tail_buf) : [],
    lastSeen: toNum(r.last_seen),
    createdAt: toNum(r.created_at),
  };
}

/** @typedef {NonNullable<Awaited<ReturnType<typeof loadUser>>>} User */

async function createUser(db, key, display, wantedFrom, nowSec) {
  await db.query(
    `INSERT INTO users (name, display_name, wanted_from, last_seen, created_at)
     VALUES ($1, $2, $3, $4, $4) ON CONFLICT (name) DO NOTHING`,
    [key, display, wantedFrom, nowSec]
  );
  return loadUser(db, key);
}

/** @param {Db} db @param {User} u */
async function saveUser(db, u) {
  const res = await db.query(
    `UPDATE users SET display_name = $2, wanted_from = $3, covered_from = $4, synced_to = $5,
        final_through = $6, history_from = $7, last_head_at = $8, lb_count = $9,
        count_offset = $10, pending_offset = $11, dirty = $12,
        head_job = $13::jsonb, head_buf = $14, tail_job = $15::jsonb, tail_buf = $16, last_seen = $17
      WHERE name = $1`,
    [
      u.name,
      u.displayName,
      u.wantedFrom,
      u.coveredFrom,
      u.syncedTo,
      u.finalThrough,
      u.historyFrom,
      u.lastHeadAt,
      u.lbCount,
      u.countOffset,
      u.pendingOffset,
      u.dirty,
      u.headJob ? JSON.stringify(u.headJob) : null,
      u.headJob && u.headBuf.length ? encodeTuples(u.headBuf).data : null,
      u.tailJob ? JSON.stringify(u.tailJob) : null,
      u.tailJob && u.tailBuf.length ? encodeTuples(u.tailBuf).data : null,
      u.lastSeen,
    ]
  );
  if (changed(res) !== 1) throw new HttpError(410, "gone", "This user's cache was deleted while syncing");
}

async function acquireLease(db, key, owner, nowMs, leaseMs) {
  const res = await db.query(
    `UPDATE users SET lease_until = $3, lease_owner = $2
      WHERE name = $1 AND (lease_until IS NULL OR lease_until < $4)`,
    [key, owner, nowMs + leaseMs, nowMs]
  );
  return changed(res) === 1;
}

async function releaseLease(db, key, owner) {
  await db.query("UPDATE users SET lease_until = NULL, lease_owner = NULL WHERE name = $1 AND lease_owner = $2", [
    key,
    owner,
  ]);
}

/** @param {Db} db @param {string} key */
export async function deleteUser(db, key) {
  const res = await db.query("DELETE FROM users WHERE name = $1", [key]);
  return changed(res) > 0;
}

// ---------------------------------------------------------------------------
// Planning

function headStale(user, nowSec, config) {
  return user.syncedTo !== null && nowSec - (user.lastHeadAt ?? 0) >= config.headMinIntervalSec;
}

/** A month became final but has not been re-read in full since. */
export function finalizationDue(user, nowSec, config) {
  if (user.syncedTo === null) return false;
  const next = nextMonth(effectiveFinalThrough(user));
  return next <= latestEligibleMonth(nowSec, config) && monthStart(next) < user.syncedTo;
}

function needsBackfill(user) {
  if (user.coveredFrom === null || user.coveredFrom <= user.wantedFrom) return false;
  return !(user.historyFrom !== null && user.historyFrom >= user.coveredFrom);
}

/** Cached data reaches back to `alignedFrom` and was refreshed recently. */
export function readyFor(user, alignedFrom, nowSec, config) {
  if (user.syncedTo === null || user.headJob) return false;
  if (headStale(user, nowSec, config)) return false;
  if (user.coveredFrom <= alignedFrom) return true;
  return user.historyFrom !== null && user.historyFrom >= user.coveredFrom;
}

function newHeadJob(user, nowSec, config) {
  let low = user.syncedTo - config.headOverlapSec;
  const next = nextMonth(effectiveFinalThrough(user));
  if (next <= latestEligibleMonth(nowSec, config)) low = Math.min(low, monthStart(next));
  low = Math.max(low, user.coveredFrom);
  return /** @type {Job} */ ({ kind: "head", high: null, low, cursor: null, month: null, startedAt: nowSec, pages: 0 });
}

// ---------------------------------------------------------------------------
// Walking

function boundaryKeys(buf, ts) {
  const keys = new Set();
  for (let i = buf.length - 1; i >= 0 && buf[i][F.TS] <= ts; i--) {
    if (buf[i][F.TS] === ts) keys.add(listenKey(buf[i]));
  }
  return keys;
}

/**
 * Write every month from `fromMonth` down to `toMonth` that the walk has fully
 * passed. `fetched` holds the walk's listens for `fromMonth`; older months in
 * the range had none.
 * @param {Ctx} ctx @param {User} user @param {Job} job
 */
async function flushRange(ctx, user, job, fromMonth, toMonth, fetched) {
  const { db } = ctx;
  const nowSec = Math.floor(ctx.now() / 1000);
  const { rows } = await db.query(
    "SELECT month, listen_count, hash FROM listen_chunks WHERE name = $1 AND month >= $2 AND month <= $3",
    [user.name, toMonth, fromMonth]
  );
  const existing = new Map(rows.map((r) => [r.month, { count: Number(r.listen_count), hash: r.hash }]));
  for (let m = fromMonth; m >= toMonth; m = prevMonth(m)) {
    const own = m === fromMonth ? fetched : [];
    const ex = existing.get(m) || null;
    if (!ex && !own.length) continue;
    const winLo = Math.max(monthStart(m), job.low);
    const winHi = job.high === null ? monthEnd(m) : Math.min(monthEnd(m), job.high);
    let kept = [];
    if (ex && (winLo > monthStart(m) || winHi < monthEnd(m))) {
      const full = await readChunk(db, user.name, m);
      kept = decodeTuples(full?.data || null).filter((t) => t[F.TS] < winLo || t[F.TS] >= winHi);
    }
    await writeChunk(db, user.name, m, kept.concat(own), ex, nowSec);
  }
  if (job.kind === "backfill") {
    user.coveredFrom = Math.min(user.coveredFrom, Math.max(job.low, monthStart(toMonth)));
  }
}

/**
 * Compare ListenBrainz's listen count with what is cached. A difference that
 * shows up twice in a row means listens were imported or deleted in the past,
 * so the covered range gets re-checked.
 * @param {Ctx} ctx @param {User} user
 */
async function checkCounts(ctx, user) {
  // A backfill or re-check in progress moves the cached total on its own.
  if (user.tailJob) return;
  let count;
  try {
    count = await ctx.lb.getListenCount(user.displayName);
  } catch (err) {
    if (err instanceof BusyError || err instanceof UpstreamError) return;
    throw err;
  }
  const held = await heldTotal(ctx.db, user.name);
  const offset = count - held;
  user.lbCount = count;
  if (user.countOffset === null) {
    user.countOffset = offset;
    user.pendingOffset = null;
  } else if (offset === user.countOffset) {
    user.pendingOffset = null;
  } else if (offset === user.pendingOffset) {
    user.dirty = true;
    user.pendingOffset = null;
  } else {
    user.pendingOffset = offset;
  }
}

/** @param {Ctx} ctx @param {User} user @param {"head" | "tail"} slot @param {Job} job */
async function completeJob(ctx, user, slot, job) {
  const { config } = ctx;
  if (job.kind === "head") {
    const ftNext = monthStart(nextMonth(effectiveFinalThrough(user)));
    user.syncedTo = job.startedAt;
    user.lastHeadAt = job.startedAt;
    if (job.low <= Math.max(ftNext, user.coveredFrom)) {
      user.finalThrough = laterMonth(user.finalThrough, latestEligibleMonth(job.startedAt, config));
    }
    user.headJob = null;
    user.headBuf = [];
    await checkCounts(ctx, user);
    return;
  }
  if (job.kind === "backfill") {
    user.coveredFrom = Math.min(user.coveredFrom, job.low);
  } else {
    user.dirty = false;
  }
  // Coverage changed, so take a new count baseline after the next refresh.
  user.countOffset = null;
  user.pendingOffset = null;
  user.tailJob = null;
  user.tailBuf = [];
}

/**
 * Page through ListenBrainz for one job until it finishes or time runs out.
 * @param {Ctx} ctx @param {User} user @param {"head" | "tail"} slot @param {number} deadline
 * @returns {Promise<boolean>} true when the job finished
 */
async function advanceJob(ctx, user, slot, deadline) {
  const { config } = ctx;
  const job = slot === "head" ? user.headJob : user.tailJob;
  const setBuf = (buf) => {
    if (slot === "head") user.headBuf = buf;
    else user.tailBuf = buf;
  };
  let buf = slot === "head" ? user.headBuf : user.tailBuf;
  const pageReserveMs = 2500;

  while (ctx.now() + pageReserveMs < deadline) {
    const maxTs = job.cursor ?? job.high;
    const page = await ctx.lb.getListens(user.displayName, { maxTs, count: config.pageSize });
    job.pages += 1;
    if (page.userId) user.displayName = page.userId;
    if (page.oldestListenTs) user.historyFrom = page.oldestListenTs;

    const tuples = page.listens
      .map(listenToTuple)
      .filter(Boolean)
      .sort((a, b) => b[F.TS] - a[F.TS]);
    const seen = job.cursor === null ? new Set() : boundaryKeys(buf, job.cursor - 1);
    let reachedLow = false;
    let progressed = false;

    for (const t of tuples) {
      const ts = t[F.TS];
      if (job.high !== null && ts >= job.high) continue;
      if (ts < job.low) {
        reachedLow = true;
        break;
      }
      if (seen.has(listenKey(t))) continue;
      const m = monthOf(ts);
      if (job.month && m !== job.month) {
        await flushRange(ctx, user, job, job.month, nextMonth(m), buf);
        buf = [];
        setBuf(buf);
      }
      job.month = m;
      buf.push(t);
      progressed = true;
    }
    setBuf(buf);

    const oldest = tuples.length ? tuples[tuples.length - 1][F.TS] : null;
    const exhausted =
      oldest === null ||
      page.listens.length < config.pageSize ||
      (page.oldestListenTs !== null && oldest <= page.oldestListenTs);

    if (reachedLow || exhausted) {
      const nowSec = Math.floor(ctx.now() / 1000);
      const top = job.month ?? monthOf(Math.max(job.low, (job.cursor ?? job.high ?? nowSec + 1) - 1));
      await flushRange(ctx, user, job, top, monthOf(job.low), job.month ? buf : []);
      setBuf([]);
      await completeJob(ctx, user, slot, job);
      return true;
    }
    // Re-read the oldest second next time: other listens may share it.
    // If a whole page was one second we already had, step past it.
    job.cursor = progressed ? oldest + 1 : oldest;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Status

/** @param {Ctx} ctx @param {User} user @param {number} alignedFrom */
export async function buildStatus(ctx, user, alignedFrom) {
  const nowSec = Math.floor(ctx.now() / 1000);
  const ready = readyFor(user, alignedFrom, nowSec, ctx.config);
  const ft = effectiveFinalThrough(user);
  const firstMonth = user.coveredFrom === null ? null : monthOf(user.coveredFrom);
  const chunks = firstMonth ? (await listChunks(ctx.db, user.name)).filter((c) => c.month >= firstMonth) : [];

  let progress = 0;
  if (ready) progress = 1;
  else if (user.syncedTo !== null) {
    const target = Math.max(alignedFrom, user.historyFrom ?? alignedFrom);
    let reach = user.coveredFrom;
    if (user.tailJob?.kind === "backfill" && user.tailJob.cursor !== null) reach = Math.min(reach, user.tailJob.cursor);
    const span = user.syncedTo - target;
    progress = span > 0 ? Math.max(0, Math.min(0.99, (user.syncedTo - reach) / span)) : 0.99;
  }

  return {
    user: user.displayName,
    ready,
    progress: Math.round(progress * 1000) / 1000,
    job: user.headJob ? "head" : user.tailJob ? user.tailJob.kind : null,
    coveredFrom: user.coveredFrom,
    syncedTo: user.syncedTo,
    historyFrom: user.historyFrom,
    finalThrough: ft,
    dirty: user.dirty,
    months: chunks.map((c) => ({ ...c, final: Boolean(ft && c.month <= ft) })),
  };
}

// ---------------------------------------------------------------------------
// Entry points

/**
 * Run one bounded step of syncing for a user and report where it got to.
 * mode "client": stop as soon as data back to `from` is cached and fresh.
 * mode "cron": finish open walks, finalize months and re-check dirty users.
 * @param {Ctx} ctx
 * @param {string} rawName
 * @param {{ from?: number | null, mode?: "client" | "cron", budgetMs?: number }} [opts]
 */
export async function syncStep(ctx, rawName, { from = null, mode = "client", budgetMs } = {}) {
  const { db, config } = ctx;
  const { key, display } = normalizeName(rawName);
  const startMs = ctx.now();
  const startSec = Math.floor(startMs / 1000);
  const budget = budgetMs ?? config.stepBudgetMs;
  const requested = Number.isFinite(from) ? Math.min(Number(from), startSec) : defaultFrom(startSec);
  const alignedFrom = alignFrom(requested, config);

  let user = await loadUser(db, key);
  if (!user) {
    if (mode === "cron") return null;
    try {
      await ctx.lb.getListenCount(display); // 404s for unknown users before anything is stored
    } catch (err) {
      // Too busy right now: remember the user so the daily cron fills the cache in.
      if (err instanceof BusyError) await createUser(db, key, display, alignedFrom, startSec);
      throw err;
    }
    user = await createUser(db, key, display, alignedFrom, startSec);
    if (!user) throw new HttpError(500, "create_failed", "Could not create the user");
  }

  const owner = randomUUID();
  if (!(await acquireLease(db, key, owner, startMs, budget + 30000))) {
    return { ...(await buildStatus(ctx, user, alignedFrom)), busy: true };
  }

  let stopError = null;
  let pages = 0;
  try {
    if (mode === "client") {
      user.wantedFrom = Math.min(user.wantedFrom, alignedFrom);
      user.lastSeen = startSec;
    }
    if (user.syncedTo === null) {
      user.syncedTo = startSec;
      user.coveredFrom = startSec;
      user.lastHeadAt = startSec;
      user.finalThrough = latestEligibleMonth(startSec, config);
    }
    if (user.tailJob?.kind === "verify" && needsBackfill(user)) {
      user.tailJob = null; // the backfill matters more; the check restarts later
      user.tailBuf = [];
    }

    const deadline = startMs + budget;
    while (ctx.now() < deadline) {
      const nowSec = Math.floor(ctx.now() / 1000);
      if (mode === "client" && readyFor(user, alignedFrom, nowSec, config)) break;

      /** @type {"head" | "tail" | null} */
      let slot = null;
      if (user.headJob) slot = "head";
      else if (mode === "client" ? headStale(user, nowSec, config) : finalizationDue(user, nowSec, config)) {
        user.headJob = newHeadJob(user, nowSec, config);
        user.headBuf = [];
        slot = "head";
      } else if (user.tailJob) slot = "tail";
      else if (needsBackfill(user)) {
        user.tailJob = {
          kind: "backfill",
          high: user.coveredFrom,
          low: user.wantedFrom,
          cursor: null,
          month: null,
          startedAt: nowSec,
          pages: 0,
        };
        user.tailBuf = [];
        slot = "tail";
      } else if (user.coveredFrom > user.wantedFrom) {
        user.coveredFrom = user.wantedFrom; // ListenBrainz has nothing older
        continue;
      } else if (user.dirty && mode === "cron") {
        user.tailJob = {
          kind: "verify",
          high: user.syncedTo,
          low: user.coveredFrom,
          cursor: null,
          month: null,
          startedAt: nowSec,
          pages: 0,
        };
        user.tailBuf = [];
        slot = "tail";
      } else break;

      const job = slot === "head" ? user.headJob : user.tailJob;
      const before = job.pages;
      const done = await advanceJob(ctx, user, slot, deadline);
      pages += job.pages - before;
      if (!done) break;
    }
  } catch (err) {
    if (err instanceof BusyError || err instanceof UpstreamError) stopError = err;
    else {
      await releaseLease(db, key, owner).catch(() => {});
      throw err;
    }
  }

  await saveUser(db, user);
  await releaseLease(db, key, owner);

  const status = await buildStatus(ctx, user, alignedFrom);
  if (stopError && !status.ready) {
    if (pages === 0) throw stopError;
    return { ...status, retryAfterMs: stopError instanceof BusyError ? stopError.retryAfterMs : 2000 };
  }
  return status;
}

/** Status without doing any work. @param {Ctx} ctx @param {string} rawName @param {number | null} from */
export async function getStatus(ctx, rawName, from = null) {
  const { key } = normalizeName(rawName);
  const user = await loadUser(ctx.db, key);
  if (!user) return null;
  const nowSec = Math.floor(ctx.now() / 1000);
  const requested = Number.isFinite(from) ? Math.min(Number(from), nowSec) : defaultFrom(nowSec);
  return buildStatus(ctx, user, alignFrom(requested, ctx.config));
}

/**
 * Daily housekeeping: forget users who have not visited in a long time, then
 * spend the run's ListenBrainz budget on open walks, months that became final,
 * and users whose counts stopped adding up.
 * @param {Ctx} ctx
 */
export async function runCron(ctx) {
  const { db, config } = ctx;
  const startMs = ctx.now();
  const nowSec = Math.floor(startMs / 1000);
  const deadline = startMs + config.cronBudgetMs;
  const expired = await db.query("DELETE FROM users WHERE last_seen < $1", [nowSec - config.retentionDays * 86400]);

  const { rows } = await db.query(
    `SELECT name FROM users
      WHERE (lease_until IS NULL OR lease_until < $1)
      ORDER BY (head_job IS NOT NULL OR tail_job IS NOT NULL) DESC, dirty DESC, last_seen DESC
      LIMIT 500`,
    [startMs]
  );

  const evicted = await evictForSpace(ctx);
  const summary = { expired: changed(expired), evicted, visited: 0, worked: 0, removed: 0, stoppedEarly: false };
  for (const { name } of rows) {
    const left = deadline - ctx.now();
    if (left < 15000) {
      summary.stoppedEarly = true;
      break;
    }
    const user = await loadUser(db, name);
    if (!user) continue;
    const t = Math.floor(ctx.now() / 1000);
    const hasWork =
      user.syncedTo === null ||
      user.headJob ||
      user.tailJob ||
      user.dirty ||
      needsBackfill(user) ||
      finalizationDue(user, t, config);
    summary.visited += 1;
    if (!hasWork) continue;
    try {
      await syncStep(ctx, name, { mode: "cron", budgetMs: Math.min(60000, left - 10000) });
      summary.worked += 1;
    } catch (err) {
      if (err?.code === "not_found") {
        await deleteUser(db, name); // the ListenBrainz account is gone
        summary.removed += 1;
      } else if (err instanceof BusyError) {
        summary.stoppedEarly = true;
        break;
      } else if (!(err instanceof UpstreamError)) {
        throw err;
      }
    }
  }
  return summary;
}

/**
 * Keep cached listens under the storage budget by forgetting the users who
 * have gone longest without a visit.
 * @param {Ctx} ctx
 */
export async function evictForSpace(ctx) {
  const budget = ctx.config.storageBudgetMb * 1024 * 1024;
  const { rows } = await ctx.db.query(
    `SELECT u.name, u.last_seen, COALESCE(SUM(octet_length(c.data)), 0)::float8 AS bytes
       FROM users u LEFT JOIN listen_chunks c ON c.name = u.name
      GROUP BY u.name, u.last_seen
      ORDER BY u.last_seen ASC`
  );
  let total = rows.reduce((sum, r) => sum + Number(r.bytes), 0);
  let evicted = 0;
  for (const r of rows) {
    if (total <= budget) break;
    await deleteUser(ctx.db, r.name);
    total -= Number(r.bytes);
    evicted += 1;
  }
  return evicted;
}
