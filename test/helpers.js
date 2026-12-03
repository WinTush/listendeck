import { PGlite } from "@electric-sql/pglite";
import { migrate } from "../server/db/index.js";
import { loadConfig } from "../server/config.js";
import { createLbClient } from "../server/lb.js";
import { createMemoryRateLimiter } from "../server/rate-limit.js";

/** Small deterministic PRNG so tests are repeatable. */
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const TRACKS = [
  ["Night Drive", "Neon Coast", "Afterglow", "rec-1", "rel-1", 210000],
  ["Paper Boats", "The Lanterns", "Harbour", "rec-2", "rel-2", 185000],
  ["Static Bloom", "Neon Coast", "Afterglow", "rec-3", "rel-1", 0],
  ["Low Tide", "Mara Quell", "", "", "", 240000],
  ["Glass Garden", "The Lanterns", "Harbour", "rec-5", "rel-2", 199000],
];

let msidCounter = 0;

/** A ListenBrainz-shaped listen. */
export function makeListen(ts, i = 0) {
  const [track, artist, release, rec, rel, dur] = TRACKS[i % TRACKS.length];
  msidCounter += 1;
  return {
    listened_at: ts,
    recording_msid: `msid-${msidCounter}`,
    track_metadata: {
      track_name: track,
      artist_name: artist,
      release_name: release,
      additional_info: { duration_ms: dur || undefined, music_service_name: "spotify.com" },
      mbid_mapping: rec
        ? {
            recording_mbid: rec,
            release_mbid: rel,
            caa_release_mbid: rel,
            caa_id: 42,
            artists: [{ artist_credit_name: artist, artist_mbid: `mbid-${artist}`, join_phrase: "" }],
          }
        : undefined,
    },
  };
}

/** Random listens between two timestamps. */
export function randomListens(fromTs, toTs, count, seed = 7) {
  const r = rng(seed);
  const out = [];
  for (let i = 0; i < count; i++) {
    out.push(makeListen(Math.floor(fromTs + r() * (toTs - fromTs)), Math.floor(r() * 100)));
  }
  return out;
}

/**
 * In-memory ListenBrainz that answers like the real API: newest first,
 * max_ts exclusive, count capped, 404 for unknown users.
 */
export function createFakeListenBrainz({ clock, msPerCall = 1000 } = {}) {
  const users = new Map();
  const lb = {
    calls: 0,
    listensCalls: 0,
    /** @type {string[]} */
    log: [],
    addUser(name, listens = []) {
      users.set(name.toLowerCase(), { name, listens: [...listens] });
    },
    add(name, listens) {
      users.get(name.toLowerCase()).listens.push(...listens);
    },
    remove(name, predicate) {
      const u = users.get(name.toLowerCase());
      u.listens = u.listens.filter((l) => !predicate(l));
    },
    all(name) {
      return users.get(name.toLowerCase()).listens;
    },
    async fetch(url) {
      lb.calls += 1;
      if (clock) clock.advance(msPerCall);
      const u = new URL(url);
      lb.log.push(u.pathname + u.search);
      const m = /\/user\/([^/]+)\/(listens|listen-count)$/.exec(u.pathname);
      const user = m ? users.get(decodeURIComponent(m[1]).toLowerCase()) : null;
      if (!user) return new Response(JSON.stringify({ code: 404, error: "Cannot find user" }), { status: 404 });
      if (m[2] === "listen-count") {
        return Response.json({ payload: { count: user.listens.length } });
      }
      lb.listensCalls += 1;
      const maxTs = u.searchParams.has("max_ts") ? Number(u.searchParams.get("max_ts")) : Infinity;
      const count = Math.min(1000, Number(u.searchParams.get("count") || 25));
      const sorted = [...user.listens].sort((a, b) => b.listened_at - a.listened_at);
      const page = sorted.filter((l) => l.listened_at < maxTs).slice(0, count);
      return Response.json({
        payload: {
          count: page.length,
          listens: page,
          user_id: user.name,
          latest_listen_ts: sorted[0]?.listened_at ?? 0,
          oldest_listen_ts: sorted[sorted.length - 1]?.listened_at ?? 0,
        },
      });
    },
  };
  return lb;
}

export function createClock(startMs) {
  let now = startMs;
  return {
    now: () => now,
    advance(ms) {
      now += ms;
    },
    set(ms) {
      now = ms;
    },
  };
}

/**
 * A full server context on PGlite with a fake ListenBrainz.
 * @param {{ start?: number, config?: Record<string, any>, msPerCall?: number }} [opts]
 */
export async function createTestContext({ start = Date.UTC(2026, 11, 3, 10), config = {}, msPerCall = 1000 } = {}) {
  const db = new PGlite();
  await migrate(db);
  const clock = createClock(start);
  const fakeLb = createFakeListenBrainz({ clock, msPerCall });
  const cfg = loadConfig({ pageSize: 100, stepBudgetMs: 3600000, cronBudgetMs: 3600000, cronSecret: "s3cret", ...config });
  const lb = createLbClient({
    fetch: (url) => fakeLb.fetch(url),
    limiter: createMemoryRateLimiter(),
    baseUrl: "https://lb.test/1",
    userAgent: "listendeck-test",
  });
  return { ctx: { db, lb, config: cfg, now: clock.now }, db, clock, fakeLb };
}

/** Every cached tuple for a user, newest first. */
export async function cachedTuples(db, name) {
  const { decodeTuples } = await import("../server/chunks.js");
  const { rows } = await db.query("SELECT data FROM listen_chunks WHERE name = $1 ORDER BY month DESC", [name]);
  return rows.flatMap((r) => decodeTuples(r.data));
}

export function sortedTs(listens) {
  return listens.map((l) => (Array.isArray(l) ? l[0] : l.listened_at)).sort((a, b) => b - a);
}
