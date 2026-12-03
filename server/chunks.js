// Storage of cached listens: one gzipped row per user per UTC month.

import { gzipSync, gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { normalizeTuples } from "../shared/listen-format.js";
import { toBuffer, toNum } from "./db/index.js";

/** @param {any[][]} tuples */
export function encodeTuples(tuples) {
  const json = JSON.stringify(tuples);
  return {
    data: gzipSync(json, { level: 9 }),
    hash: createHash("sha1").update(json).digest("hex").slice(0, 16),
  };
}

/** @param {Buffer | Uint8Array | null} data */
export function decodeTuples(data) {
  const buf = toBuffer(data);
  if (!buf || !buf.length) return [];
  return JSON.parse(gunzipSync(buf).toString("utf8"));
}

/**
 * @param {import("./db/index.js").Db} db
 * @param {string} name
 */
export async function listChunks(db, name) {
  const { rows } = await db.query(
    "SELECT month, listen_count, hash FROM listen_chunks WHERE name = $1 ORDER BY month",
    [name]
  );
  return rows.map((r) => ({ month: r.month, count: Number(r.listen_count), hash: r.hash }));
}

/**
 * @param {import("./db/index.js").Db} db
 * @param {string} name
 * @param {string} month
 */
export async function readChunk(db, name, month) {
  const { rows } = await db.query(
    "SELECT month, listen_count, hash, data, fetched_at FROM listen_chunks WHERE name = $1 AND month = $2",
    [name, month]
  );
  if (!rows.length) return null;
  const r = rows[0];
  return {
    month: r.month,
    count: Number(r.listen_count),
    hash: r.hash,
    data: toBuffer(r.data),
    fetchedAt: toNum(r.fetched_at),
  };
}

/**
 * Chunks for a range of months, decoded.
 * @param {import("./db/index.js").Db} db
 * @param {string} name
 * @param {string} fromMonth
 * @param {string} toMonth
 */
export async function readTuplesForMonths(db, name, fromMonth, toMonth) {
  const { rows } = await db.query(
    "SELECT month, data FROM listen_chunks WHERE name = $1 AND month >= $2 AND month <= $3 ORDER BY month",
    [name, fromMonth, toMonth]
  );
  const out = [];
  for (const r of rows) {
    for (const t of decodeTuples(r.data)) out.push(t);
  }
  return out;
}

/**
 * Replace a month's listens. Returns how the stored count changed, and
 * whether the content changed at all.
 * @param {import("./db/index.js").Db} db
 * @param {string} name
 * @param {string} month
 * @param {any[][]} tuples
 * @param {{ count: number, hash: string } | null} existing
 * @param {number} nowSec
 */
export async function writeChunk(db, name, month, tuples, existing, nowSec) {
  const clean = normalizeTuples(tuples);
  if (!clean.length) {
    if (existing) {
      await db.query("DELETE FROM listen_chunks WHERE name = $1 AND month = $2", [name, month]);
      await invalidateRollups(db, name, month);
      return { delta: -existing.count, changed: true };
    }
    return { delta: 0, changed: false };
  }
  const { data, hash } = encodeTuples(clean);
  if (existing && existing.hash === hash) {
    await db.query("UPDATE listen_chunks SET fetched_at = $3 WHERE name = $1 AND month = $2", [name, month, nowSec]);
    return { delta: 0, changed: false };
  }
  await db.query(
    `INSERT INTO listen_chunks (name, month, listen_count, hash, data, fetched_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (name, month) DO UPDATE
       SET listen_count = EXCLUDED.listen_count, hash = EXCLUDED.hash,
           data = EXCLUDED.data, fetched_at = EXCLUDED.fetched_at`,
    [name, month, clean.length, hash, data, nowSec]
  );
  if (existing) await invalidateRollups(db, name, month);
  return { delta: clean.length - (existing ? existing.count : 0), changed: true };
}

/** Drop stored rollups that include a month whose listens changed. */
async function invalidateRollups(db, name, month) {
  await db.query("DELETE FROM rollups WHERE name = $1 AND first_month <= $2 AND last_month >= $2", [name, month]);
}

/** @param {import("./db/index.js").Db} db @param {string} name */
export async function heldTotal(db, name) {
  const { rows } = await db.query(
    "SELECT COALESCE(SUM(listen_count), 0) AS total FROM listen_chunks WHERE name = $1",
    [name]
  );
  return Number(rows[0]?.total || 0);
}
