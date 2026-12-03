// Database access. Production uses node-postgres against Neon; tests and local
// development can pass any object with the same `query(text, params)` shape
// (PGlite has it).

import { MIGRATIONS } from "./migrations.js";

/**
 * @typedef {{ query: (text: string, params?: any[]) => Promise<{ rows: any[], rowCount?: number | null, affectedRows?: number }> }} Db
 */

let poolPromise = null;

/**
 * Shared pool for this function instance.
 * @param {string} url
 * @returns {Promise<Db>}
 */
export function getPool(url) {
  if (!poolPromise) {
    poolPromise = (async () => {
      const { default: pg } = await import("pg");
      const pool = new pg.Pool({
        connectionString: url,
        max: 4,
        idleTimeoutMillis: 10000,
        connectionTimeoutMillis: 10000,
      });
      pool.on("error", () => {});
      return pool;
    })();
  }
  return poolPromise;
}

const migrated = new WeakSet();

/** Run a multi-statement SQL script. PGlite needs exec(); node-postgres takes query(). */
async function runScript(db, sql) {
  const anyDb = /** @type {any} */ (db);
  if (typeof anyDb.exec === "function") await anyDb.exec(sql);
  else await db.query(sql);
}

/**
 * Apply any migrations this database has not seen. Safe to call often.
 * @param {Db} db
 */
export async function migrate(db) {
  if (migrated.has(db)) return;
  await db.query(
    "CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())"
  );
  const { rows } = await db.query("SELECT version FROM schema_migrations");
  const done = new Set(rows.map((r) => Number(r.version)));
  for (const m of MIGRATIONS) {
    if (done.has(m.version)) continue;
    try {
      await runScript(db, m.sql);
    } catch (err) {
      // Two cold starts can race on CREATE ... IF NOT EXISTS; retry once.
      await new Promise((r) => setTimeout(r, 250));
      await runScript(db, m.sql);
    }
    await db.query(
      "INSERT INTO schema_migrations (version, name) VALUES ($1, $2) ON CONFLICT (version) DO NOTHING",
      [m.version, m.name]
    );
  }
  migrated.add(db);
}

/** @param {any} value */
export function toNum(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** @param {any} value */
export function toBuffer(value) {
  if (!value) return null;
  if (Buffer.isBuffer(value)) return value;
  return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
}

/** Rows changed by an UPDATE/DELETE, for both node-postgres and PGlite. */
export function changed(result) {
  return Number(result.rowCount ?? result.affectedRows ?? 0);
}
