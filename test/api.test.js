import { describe, it, expect } from "vitest";
import { gunzipSync } from "node:zlib";
import { createApp, restoreRewrittenPath } from "../server/app.js";
import { createTestContext, randomListens } from "./helpers.js";
import { createDbRateLimiter } from "../server/rate-limit.js";
import { tupleToListen, LISTEN_FIELDS } from "../shared/listen-format.js";

const ts = (y, m, d, h = 0) => Date.UTC(y, m - 1, d, h) / 1000;

async function setup() {
  const t = await createTestContext();
  t.fakeLb.addUser("Marcelo1989", randomListens(ts(2025, 11, 1), ts(2026, 12, 3, 9), 1200, 5));
  const app = createApp(async () => t.ctx);
  const call = (path, init) => app.request(`http://x/api/v1${path}`, init);
  const sync = async (name = "Marcelo1989", from = ts(2026, 1, 1)) => {
    for (let i = 0; i < 20; i++) {
      const res = await call(`/users/${name}/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from }),
      });
      const body = await res.json();
      if (res.status !== 200 || body.ready) return { res, body };
    }
    throw new Error("sync never became ready");
  };
  return { ...t, app, call, sync };
}

describe("API", () => {
  it("reports health", async () => {
    const { call } = await setup();
    const res = await call("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("syncs, lists months and serves a month gzipped with cache headers", async () => {
    const { call, sync } = await setup();
    const { res, body } = await sync();
    expect(res.status).toBe(200);
    expect(body.ready).toBe(true);
    const oct = body.months.find((m) => m.month === "2026-10");
    expect(oct.final).toBe(true);

    const monthRes = await call(`/users/marcelo1989/listens/2026-10?v=${oct.hash}`, {
      headers: { "Accept-Encoding": "gzip" },
    });
    expect(monthRes.status).toBe(200);
    expect(monthRes.headers.get("Content-Encoding")).toBe("gzip");
    expect(monthRes.headers.get("Cache-Control")).toContain("immutable");
    const tuples = JSON.parse(gunzipSync(Buffer.from(await monthRes.arrayBuffer())).toString());
    expect(tuples.length).toBe(oct.count);
    expect(tuples[0].length).toBe(LISTEN_FIELDS.length);
    const listen = tupleToListen(tuples[0]);
    expect(listen.track_metadata.track_name).toBeTruthy();

    // Wrong or missing version: the browser must revalidate.
    const stale = await call(`/users/marcelo1989/listens/2026-10?v=old`, { headers: { "Accept-Encoding": "gzip" } });
    expect(stale.headers.get("Cache-Control")).toBe("private, no-cache");

    // Without gzip support the server decompresses.
    const plain = await call(`/users/marcelo1989/listens/2026-10`);
    expect(plain.headers.get("Content-Encoding")).toBeNull();
    expect((await plain.json()).length).toBe(oct.count);

    // The open month is never marked immutable.
    const dec = body.months.find((m) => m.month === "2026-12");
    const decRes = await call(`/users/marcelo1989/listens/2026-12?v=${dec.hash}`);
    expect(decRes.headers.get("Cache-Control")).toBe("private, no-cache");
    expect(decRes.headers.get("X-Month-Final")).toBe("0");
  });

  it("refuses months outside the cached range", async () => {
    const { call, sync } = await setup();
    await sync();
    const res = await call("/users/marcelo1989/listens/2025-06");
    expect(res.status).toBe(409);
    expect((await call("/users/marcelo1989/listens/June")).status).toBe(400);
  });

  it("returns 404 for unknown ListenBrainz users", async () => {
    const { call } = await setup();
    const res = await call("/users/nobody/sync", { method: "POST" });
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("not_found");
  });

  it("builds rollups and stores finished ones", async () => {
    const { call, sync, db } = await setup();
    await sync();
    const res = await call("/users/marcelo1989/rollups?period=month&start=2026-03&tz=America/New_York");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.final).toBe(true);
    expect(body.rollup.listens).toBeGreaterThan(0);
    expect(body.rollup.hours.reduce((a, b) => a + b, 0)).toBe(body.rollup.listens);
    const { rows } = await db.query("SELECT count(*)::int AS n FROM rollups");
    expect(rows[0].n).toBe(1);
    const again = await (await call("/users/marcelo1989/rollups?period=month&start=2026-03&tz=America/New_York")).json();
    expect(again.stored).toBe(true);
    expect(again.rollup).toEqual(body.rollup);

    const open = await (await call("/users/marcelo1989/rollups?period=year&start=2026&tz=UTC")).json();
    expect(open.final).toBe(false);
    expect((await call("/users/marcelo1989/rollups?period=year&start=2026&tz=Mars/Base")).status).toBe(400);
    expect((await call("/users/marcelo1989/rollups?period=year&start=2019&tz=UTC")).status).toBe(409);
  });

  it("forgets a user", async () => {
    const { call, sync } = await setup();
    await sync();
    const del = await call("/users/Marcelo1989", { method: "DELETE" });
    expect(await del.json()).toEqual({ deleted: true });
    expect((await call("/users/marcelo1989/sync")).status).toBe(404);
  });

  it("guards the cron endpoint with the secret", async () => {
    const { call } = await setup();
    expect((await call("/cron/daily")).status).toBe(401);
    expect((await call("/cron/daily", { headers: { Authorization: "Bearer nope" } })).status).toBe(401);
    const ok = await call("/cron/daily", { headers: { Authorization: "Bearer s3cret" } });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ expired: 0 });
  });

  it("answers 503 when the database is not configured", async () => {
    const { UnavailableError } = await import("../server/errors.js");
    const app = createApp(async () => {
      throw new UnavailableError();
    });
    const res = await app.request("http://x/api/v1/users/someone/sync", { method: "POST" });
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("unavailable");
  });

  it("restores the path Vercel's rewrite moved into the query", async () => {
    const req = new Request("https://listendeck.test/api/v1?__path=users%2FMarcelo1989%2Fsync&from=5", {
      method: "POST",
      body: "{}",
    });
    const restored = await restoreRewrittenPath(req);
    const url = new URL(restored.url);
    expect(url.pathname).toBe("/api/v1/users/Marcelo1989/sync");
    expect(url.searchParams.get("from")).toBe("5");
    expect(url.searchParams.has("__path")).toBe(false);
    expect(await restored.text()).toBe("{}");

    const untouched = new Request("https://listendeck.test/api/v1/users/x/sync?__path=users%2Fx%2Fsync");
    expect(new URL((await restoreRewrittenPath(untouched)).url).pathname).toBe("/api/v1/users/x/sync");
  });
});

describe("shared rate limiter", () => {
  it("spaces calls across callers and says busy when the queue is too long", async () => {
    const { db } = await createTestContext();
    const limiter = createDbRateLimiter(db, { intervalMs: 60, maxWaitMs: 150 });
    const started = Date.now();
    await Promise.all([limiter.acquire(), limiter.acquire(), limiter.acquire()]);
    expect(Date.now() - started).toBeGreaterThanOrEqual(100);
    await limiter.penalize(1000);
    await expect(limiter.acquire()).rejects.toMatchObject({ code: "busy" });
  });
});
