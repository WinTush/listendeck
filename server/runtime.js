// Wires config, database, rate limiter and ListenBrainz client together.

import { loadConfig } from "./config.js";
import { getPool, migrate } from "./db/index.js";
import { createDbRateLimiter } from "./rate-limit.js";
import { createLbClient } from "./lb.js";
import { UnavailableError } from "./errors.js";

/**
 * @param {{ config?: import("./config.js").Config, db?: import("./db/index.js").Db, fetch?: typeof fetch }} [opts]
 * @returns {() => Promise<import("./sync.js").Ctx>}
 */
export function createContextFactory({ config = loadConfig(), db: givenDb, fetch: fetchImpl } = {}) {
  let ready = null;
  return function getCtx() {
    if (!ready) {
      ready = (async () => {
        let db = givenDb;
        if (!db) {
          if (!config.databaseUrl) throw new UnavailableError();
          db = await getPool(config.databaseUrl);
        }
        await migrate(db);
        const limiter = createDbRateLimiter(db, { intervalMs: config.lbMinIntervalMs, maxWaitMs: config.lbMaxWaitMs });
        const lb = createLbClient({
          fetch: fetchImpl,
          limiter,
          baseUrl: config.lbBaseUrl,
          userAgent: config.userAgent,
          token: config.lbToken,
          timeoutMs: config.lbTimeoutMs,
        });
        return { db, lb, config, now: () => Date.now() };
      })().catch((err) => {
        ready = null;
        throw err;
      });
    }
    return ready;
  };
}
