// ListenBrainz client for the server. Every call takes a slot from the shared
// rate limiter, identifies listendeck in the User-Agent, and backs off on 429.

import { BusyError, NotFoundError, UpstreamError } from "./errors.js";

/**
 * @typedef {{ acquire: () => Promise<void>, penalize: (ms: number) => Promise<void> }} RateLimiter
 * @typedef {{ listens: any[], userId: string | null, oldestListenTs: number | null, latestListenTs: number | null }} ListensPage
 */

/**
 * @param {{
 *   fetch?: typeof fetch,
 *   limiter: RateLimiter,
 *   baseUrl: string,
 *   userAgent: string,
 *   token?: string,
 *   timeoutMs?: number,
 * }} opts
 */
export function createLbClient({ fetch: fetchImpl = fetch, limiter, baseUrl, userAgent, token = "", timeoutMs = 15000 }) {
  async function request(path) {
    const url = `${baseUrl}${path}`;
    for (let attempt = 0; attempt < 3; attempt++) {
      await limiter.acquire();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let res;
      try {
        res = await fetchImpl(url, {
          signal: controller.signal,
          headers: {
            "User-Agent": userAgent,
            Accept: "application/json",
            ...(token ? { Authorization: `Token ${token}` } : {}),
          },
        });
      } catch (err) {
        clearTimeout(timer);
        if (attempt < 2) continue;
        throw new UpstreamError(`ListenBrainz request failed: ${err?.message || err}`);
      }
      clearTimeout(timer);

      const remaining = Number(res.headers.get("X-RateLimit-Remaining"));
      const resetIn = Number(res.headers.get("X-RateLimit-Reset-In"));
      if (Number.isFinite(remaining) && remaining <= 1 && Number.isFinite(resetIn) && resetIn > 0) {
        await limiter.penalize(Math.min(resetIn * 1000 + 500, 30000));
      }

      if (res.status === 404) throw new NotFoundError();
      if (res.status === 429) {
        const retryAfter = Number(res.headers.get("Retry-After"));
        const waitMs = Math.min(
          Number.isFinite(retryAfter) && retryAfter > 0
            ? retryAfter * 1000
            : Number.isFinite(resetIn) && resetIn > 0
              ? resetIn * 1000 + 500
              : 5000,
          30000
        );
        await limiter.penalize(waitMs);
        if (attempt < 2) continue;
        throw new BusyError(waitMs);
      }
      if (res.status >= 500) {
        if (attempt < 2) continue;
        throw new UpstreamError(`ListenBrainz answered ${res.status}`);
      }
      if (!res.ok) throw new UpstreamError(`ListenBrainz answered ${res.status}`);
      return res.json();
    }
    throw new UpstreamError();
  }

  return {
    /**
     * One page of listens, newest first, all strictly older than maxTs.
     * @param {string} user
     * @param {{ maxTs?: number | null, count?: number }} opts
     * @returns {Promise<ListensPage>}
     */
    async getListens(user, { maxTs = null, count = 1000 } = {}) {
      const query = new URLSearchParams({ count: String(count) });
      if (maxTs !== null && maxTs !== undefined) query.set("max_ts", String(Math.floor(maxTs)));
      const body = await request(`/user/${encodeURIComponent(user)}/listens?${query}`);
      const payload = body?.payload || {};
      const listens = Array.isArray(payload.listens) ? payload.listens : [];
      const oldest = Number(payload.oldest_listen_ts);
      const latest = Number(payload.latest_listen_ts);
      return {
        listens,
        userId: typeof payload.user_id === "string" ? payload.user_id : null,
        oldestListenTs: Number.isFinite(oldest) && oldest > 0 ? oldest : null,
        latestListenTs: Number.isFinite(latest) && latest > 0 ? latest : null,
      };
    },
    /** @param {string} user */
    async getListenCount(user) {
      const body = await request(`/user/${encodeURIComponent(user)}/listen-count`);
      const count = Number(body?.payload?.count);
      return Number.isFinite(count) ? count : 0;
    },
  };
}
