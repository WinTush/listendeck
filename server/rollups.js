// Period rollups (day, month, year in the listener's time zone). Finished
// periods are stored; anything still open is built from cached listens on
// each request.

import { buildRollup, ROLLUP_VERSION } from "../shared/stats/rollup.js";
import { periodWindow, isValidTimeZone, monthOf } from "../shared/stats/time.js";
import { readTuplesForMonths } from "./chunks.js";
import { loadUser, normalizeName, effectiveFinalThrough } from "./sync.js";
import { HttpError } from "./errors.js";

const PERIODS = new Set(["day", "month", "year"]);
const LATE_LISTEN_SEC = 48 * 3600;

/**
 * @param {import("./sync.js").Ctx} ctx
 * @param {string} rawName
 * @param {{ period: string, start: string, tz: string }} q
 */
export async function getRollup(ctx, rawName, { period, start, tz }) {
  const { key } = normalizeName(rawName);
  if (!PERIODS.has(period)) throw new HttpError(400, "bad_period", "period must be day, month or year");
  if (!isValidTimeZone(tz)) throw new HttpError(400, "bad_tz", "tz must be an IANA time zone such as Europe/London");
  const win = periodWindow(/** @type {"day"|"month"|"year"} */ (period), start, tz);
  if (!win) throw new HttpError(400, "bad_start", "start must look like 2026, 2026-03 or 2026-03-14 to match period");

  const user = await loadUser(ctx.db, key);
  if (!user || user.coveredFrom === null) throw new HttpError(404, "not_synced", "Sync this user first");
  const nowSec = Math.floor(ctx.now() / 1000);
  if (win.startTs > nowSec) throw new HttpError(400, "future", "That period has not started yet");

  const nothingOlder = user.historyFrom !== null && user.historyFrom >= user.coveredFrom;
  if (user.coveredFrom > win.startTs && !nothingOlder) {
    throw new HttpError(409, "not_synced", "Listens for that period are not cached yet; sync from its start first");
  }

  const firstMonth = monthOf(win.startTs);
  const lastMonth = monthOf(Math.min(win.endTs, nowSec + 1) - 1);
  const ft = effectiveFinalThrough(user);
  const final =
    win.endTs + LATE_LISTEN_SEC <= nowSec && Boolean(ft) && lastMonth <= ft && user.syncedTo >= win.endTs;

  if (final) {
    const { rows } = await ctx.db.query(
      "SELECT data FROM rollups WHERE name = $1 AND tz = $2 AND period = $3 AND start = $4 AND version = $5",
      [key, tz, period, start, ROLLUP_VERSION]
    );
    if (rows.length) {
      const data = typeof rows[0].data === "string" ? JSON.parse(rows[0].data) : rows[0].data;
      return { rollup: data, final: true, stored: true, syncedTo: user.syncedTo };
    }
  }

  const tuples = await readTuplesForMonths(ctx.db, key, firstMonth, lastMonth);
  const rollup = buildRollup(tuples, { tz, startTs: win.startTs, endTs: win.endTs, period, start });

  if (final) {
    await ctx.db.query(
      `INSERT INTO rollups (name, tz, period, start, version, first_month, last_month, data, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
       ON CONFLICT (name, tz, period, start, version) DO NOTHING`,
      [key, tz, period, start, ROLLUP_VERSION, firstMonth, lastMonth, JSON.stringify(rollup), nowSec]
    );
  }
  return { rollup, final, stored: false, syncedTo: user.syncedTo };
}
