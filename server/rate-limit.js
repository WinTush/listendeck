// One ListenBrainz call per interval across every server instance. The next
// free slot lives in a single Postgres row, so concurrent functions queue up
// behind each other instead of each pacing themselves.

import { BusyError } from "./errors.js";

/**
 * @param {import("./db/index.js").Db} db
 * @param {{ intervalMs: number, maxWaitMs: number, sleep?: (ms: number) => Promise<void> }} opts
 */
export function createDbRateLimiter(db, { intervalMs, maxWaitMs, sleep = defaultSleep }) {
  return {
    /** Wait for a slot. Throws BusyError if the queue is longer than maxWaitMs. */
    async acquire() {
      const { rows } = await db.query(
        `UPDATE lb_rate
            SET next_at = GREATEST(next_at, clock_timestamp()) + make_interval(secs => $1::float8 / 1000)
          WHERE id = 1
            AND next_at < clock_timestamp() + make_interval(secs => $2::float8 / 1000)
        RETURNING (extract(epoch FROM (next_at - clock_timestamp())) * 1000)::float8 - $1::float8 AS wait_ms`,
        [intervalMs, maxWaitMs]
      );
      if (!rows.length) {
        const ahead = await this.queueMs();
        throw new BusyError(ahead);
      }
      const wait = Number(rows[0].wait_ms);
      if (wait > 0) await sleep(wait);
    },
    /** Push every caller back, e.g. after a 429. */
    async penalize(ms) {
      await db.query(
        `UPDATE lb_rate
            SET next_at = GREATEST(next_at, clock_timestamp() + make_interval(secs => $1::float8 / 1000))
          WHERE id = 1`,
        [ms]
      );
    },
    async queueMs() {
      const { rows } = await db.query(
        "SELECT GREATEST(0, extract(epoch FROM (next_at - clock_timestamp())) * 1000)::float8 AS ms FROM lb_rate WHERE id = 1"
      );
      return rows.length ? Number(rows[0].ms) : 0;
    },
  };
}

/** In-process limiter for tests and local development. */
export function createMemoryRateLimiter({ intervalMs = 0, maxWaitMs = Infinity, sleep = defaultSleep } = {}) {
  let nextAt = 0;
  return {
    calls: 0,
    async acquire() {
      const now = Date.now();
      if (nextAt - now > maxWaitMs) throw new BusyError(nextAt - now);
      const slot = Math.max(nextAt, now);
      nextAt = slot + intervalMs;
      this.calls += 1;
      if (slot > now) await sleep(slot - now);
    },
    async penalize(ms) {
      nextAt = Math.max(nextAt, Date.now() + ms);
    },
    async queueMs() {
      return Math.max(0, nextAt - Date.now());
    },
  };
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
