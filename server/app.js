// HTTP API for the caching server, mounted at /api/v1.

import { Hono } from "hono";
import { gunzipSync } from "node:zlib";
import { HttpError } from "./errors.js";
import { syncStep, getStatus, deleteUser, normalizeName, runCron, loadUser, effectiveFinalThrough } from "./sync.js";
import { readChunk } from "./chunks.js";
import { getRollup } from "./rollups.js";
import { isMonth, monthOf, monthStart } from "../shared/stats/time.js";
import { LISTEN_FORMAT_VERSION } from "../shared/listen-format.js";
import { proxyPreview } from "./preview.js";

const IMMUTABLE = "private, max-age=31536000, immutable";
const REVALIDATE = "private, no-cache";

function parseFrom(value) {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new HttpError(400, "bad_from", "from must be a Unix time in seconds");
  return Math.floor(n);
}

/**
 * Vercel sends /api/v1/<path> to the single function through a rewrite that
 * carries the path in ?__path=. Put it back so routing sees the real path.
 * @param {Request} request
 */
export async function restoreRewrittenPath(request) {
  const url = new URL(request.url);
  const rest = url.searchParams.get("__path");
  if (rest === null) return request;
  url.searchParams.delete("__path");
  if (url.pathname === "/api/v1" || url.pathname === "/api/v1/") {
    url.pathname = `/api/v1/${rest.replace(/^\/+/, "")}`;
  }
  const method = request.method.toUpperCase();
  const body = method === "GET" || method === "HEAD" ? undefined : await request.arrayBuffer();
  return new Request(url, { method, headers: request.headers, body });
}

/**
 * @param {() => Promise<import("./sync.js").Ctx>} getCtx
 * @param {{ fetch?: typeof fetch }} [opts] fetch for outside calls, replaceable in tests
 */
export function createApp(getCtx, { fetch: fetchImpl = globalThis.fetch } = {}) {
  const app = new Hono().basePath("/api/v1");

  app.onError((err, c) => {
    c.header("Cache-Control", "no-store");
    if (err instanceof HttpError) {
      if (err.extra?.retryAfterMs) c.header("Retry-After", String(Math.max(1, Math.ceil(err.extra.retryAfterMs / 1000))));
      return c.json({ error: err.code, message: err.message, ...err.extra }, /** @type {any} */ (err.status));
    }
    console.error("[api]", err);
    return c.json({ error: "internal", message: "Something went wrong" }, 500);
  });

  app.notFound((c) => c.json({ error: "no_route", message: "No such endpoint" }, 404));

  app.use("*", async (c, next) => {
    await next();
    if (!c.res.headers.get("Cache-Control")) c.res.headers.set("Cache-Control", "no-store");
  });

  app.get("/health", async (c) => {
    try {
      const ctx = await getCtx();
      await ctx.db.query("SELECT 1");
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ ok: false, error: err?.code || "db" }, 503);
    }
  });

  app.post("/users/:name/sync", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const from = parseFrom(body?.from ?? c.req.query("from"));
    const ctx = await getCtx();
    const status = await syncStep(ctx, c.req.param("name"), { from, mode: "client" });
    return c.json(status);
  });

  app.get("/users/:name/sync", async (c) => {
    const from = parseFrom(c.req.query("from"));
    const ctx = await getCtx();
    const status = await getStatus(ctx, c.req.param("name"), from);
    if (!status) throw new HttpError(404, "not_synced", "Nothing is cached for this user");
    return c.json(status);
  });

  app.get("/users/:name/listens/:month", async (c) => {
    const month = c.req.param("month");
    if (!isMonth(month)) throw new HttpError(400, "bad_month", "month must look like 2026-03");
    const { key } = normalizeName(c.req.param("name"));
    const ctx = await getCtx();
    const user = await loadUser(ctx.db, key);
    if (!user || user.coveredFrom === null) throw new HttpError(404, "not_synced", "Nothing is cached for this user");
    if (month < monthOf(user.coveredFrom) || monthStart(month) > user.syncedTo) {
      throw new HttpError(409, "not_covered", "That month is not cached yet");
    }
    const chunk = await readChunk(ctx.db, key, month);
    const ft = effectiveFinalThrough(user);
    const final = Boolean(ft && month <= ft);
    const hash = chunk ? chunk.hash : "empty";
    const headers = {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": final && c.req.query("v") === hash ? IMMUTABLE : REVALIDATE,
      "X-Listen-Format": String(LISTEN_FORMAT_VERSION),
      "X-Listen-Count": String(chunk ? chunk.count : 0),
      "X-Month-Final": final ? "1" : "0",
      "X-Month-Hash": hash,
      Vary: "Accept-Encoding",
    };
    if (!chunk) return new Response("[]", { headers });
    if (/\bgzip\b/.test(c.req.header("Accept-Encoding") || "")) {
      return new Response(new Uint8Array(chunk.data), { headers: { ...headers, "Content-Encoding": "gzip" } });
    }
    return new Response(gunzipSync(chunk.data), { headers });
  });

  app.get("/users/:name/rollups", async (c) => {
    const ctx = await getCtx();
    const result = await getRollup(ctx, c.req.param("name"), {
      period: c.req.query("period") || "",
      start: c.req.query("start") || "",
      tz: c.req.query("tz") || "UTC",
    });
    c.header("Cache-Control", result.final ? "private, max-age=86400" : REVALIDATE);
    return c.json(result);
  });

  app.delete("/users/:name", async (c) => {
    const { key } = normalizeName(c.req.param("name"));
    const ctx = await getCtx();
    const deleted = await deleteUser(ctx.db, key);
    return c.json({ deleted });
  });

  // Deezer song previews, same-origin so the story can react to the audio.
  app.get("/preview", (c) => proxyPreview(c.req.raw, c.req.query("url"), fetchImpl));

  app.get("/cron/daily", async (c) => {
    const ctx = await getCtx();
    const secret = ctx.config.cronSecret;
    if (!secret || c.req.header("Authorization") !== `Bearer ${secret}`) {
      throw new HttpError(401, "unauthorized", "Missing or wrong cron secret");
    }
    const summary = await runCron(ctx);
    return c.json(summary);
  });

  return app;
}
