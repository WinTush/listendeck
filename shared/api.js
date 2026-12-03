import { tupleToListen } from "./listen-format.js";

const LB_BASE = "https://api.listenbrainz.org/1";
const LRCLIB_BASE = "https://lrclib.net/api";
const DEEZER_PROXY_BASE = "/api/deezer";
const DEEZER_DIRECT_BASE = "https://api.deezer.com";
const DEFAULT_TIMEOUT = 10000;
const LB_MIN_INTERVAL_MS = 1100;

let lbNextAllowedAt = 0;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRateLimitResetMs(headers) {
  const resetIn = Number(headers.get("X-RateLimit-Reset-In"));
  if (Number.isFinite(resetIn) && resetIn > 0) {
    return Math.min(Math.max((resetIn + 0.5) * 1000, 1000), 15000);
  }
  return null;
}

function parseRetryAfter(headerValue, attempt, headers) {
  if (headerValue) {
    const seconds = Number(headerValue);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(Math.max(seconds * 1000, 1000), 15000);
    }
    const targetMs = Date.parse(headerValue);
    if (Number.isFinite(targetMs)) {
      const diff = targetMs - Date.now();
      if (diff > 0) return Math.min(diff, 15000);
    }
  }
  if (headers) {
    const resetMs = parseRateLimitResetMs(headers);
    if (resetMs) return resetMs;
  }
  return Math.min(2000 * (attempt + 1), 12000);
}

async function requestJson(url, { timeout = DEFAULT_TIMEOUT, retries = 0, paceListenBrainz = false, method = "GET", body = undefined } = {}) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (paceListenBrainz) {
      const wait = lbNextAllowedAt - Date.now();
      if (wait > 0) {
        await sleep(wait);
      }
      lbNextAllowedAt = Date.now() + LB_MIN_INTERVAL_MS;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const res = await fetch(
        url,
        body === undefined
          ? { signal: controller.signal }
          : { method, signal: controller.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      );
      if (paceListenBrainz) {
        const remaining = Number(res.headers.get("X-RateLimit-Remaining"));
        const resetMs = parseRateLimitResetMs(res.headers);
        if (Number.isFinite(remaining) && remaining <= 2 && resetMs) {
          lbNextAllowedAt = Math.max(lbNextAllowedAt, Date.now() + resetMs);
        }
      }
      if (res.status === 204) {
        return null;
      }
      if (res.status === 429 && attempt < retries) {
        const waitMs = parseRetryAfter(res.headers.get("Retry-After"), attempt, res.headers);
        if (paceListenBrainz) {
          lbNextAllowedAt = Math.max(lbNextAllowedAt, Date.now() + waitMs);
        }
        clearTimeout(timer);
        await sleep(waitMs);
        continue;
      }
      if (!res.ok) {
        const error = new Error(`HTTP ${res.status}`);
        error.status = res.status;
        throw error;
      }
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }
}

function requestDeezerJsonp(path, params = {}, timeout = 4000) {
  return new Promise((resolve, reject) => {
    const callbackName = `ld_dz_${Math.random().toString(36).slice(2)}`;
    const script = document.createElement("script");
    const query = new URLSearchParams({
      ...params,
      output: "jsonp",
      callback: callbackName,
    });

    const cleanup = () => {
      clearTimeout(timer);
      delete window[callbackName];
      if (script.parentNode) script.parentNode.removeChild(script);
    };

    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Deezer JSONP timeout"));
    }, timeout);

    window[callbackName] = (data) => {
      cleanup();
      if (data?.error) {
        reject(new Error(data.error.message || "Deezer error"));
        return;
      }
      resolve(data);
    };

    script.src = `${DEEZER_DIRECT_BASE}${path}?${query.toString()}`;
    script.onerror = () => {
      cleanup();
      reject(new Error("Deezer JSONP failed"));
    };

    document.body.appendChild(script);
  });
}

async function requestDeezer(path, params = {}) {
  const query = new URLSearchParams(params);
  const qs = query.toString();
  const proxyUrl = `${DEEZER_PROXY_BASE}${path}${qs ? `?${qs}` : ""}`;
  try {
    const data = await requestJson(proxyUrl, { timeout: 5000 });
    if (data?.error) throw new Error(data.error.message || "Deezer error");
    return data;
  } catch {
    return requestDeezerJsonp(path, params);
  }
}

export const listenbrainz = {
  getUserCount(username) {
    const user = encodeURIComponent(username.trim());
    return requestJson(`${LB_BASE}/user/${user}/listen-count`, { retries: 3, paceListenBrainz: true });
  },
  getUserListens(username, { maxTs, count = 1000, retries = 4 } = {}) {
    const user = encodeURIComponent(username.trim());
    const query = new URLSearchParams({ count: String(count) });
    if (Number.isFinite(maxTs)) {
      query.set("max_ts", String(Math.floor(maxTs)));
    }
    return requestJson(`${LB_BASE}/user/${user}/listens?${query.toString()}`, {
      timeout: 15000,
      retries,
      paceListenBrainz: true,
    });
  },
  getUserStatsArtists(username, { range = "this_year", count = 10, offset = 0 } = {}) {
    const user = encodeURIComponent(username.trim());
    const query = new URLSearchParams({ range, count: String(count), offset: String(offset) });
    return requestJson(`${LB_BASE}/stats/user/${user}/artists?${query.toString()}`, {
      timeout: 12000,
      retries: 3,
      paceListenBrainz: true,
    });
  },
  getUserStatsRecordings(username, { range = "this_year", count = 10, offset = 0 } = {}) {
    const user = encodeURIComponent(username.trim());
    const query = new URLSearchParams({ range, count: String(count), offset: String(offset) });
    return requestJson(`${LB_BASE}/stats/user/${user}/recordings?${query.toString()}`, {
      timeout: 12000,
      retries: 3,
      paceListenBrainz: true,
    });
  },
  getUserStatsReleases(username, { range = "this_year", count = 10, offset = 0 } = {}) {
    const user = encodeURIComponent(username.trim());
    const query = new URLSearchParams({ range, count: String(count), offset: String(offset) });
    return requestJson(`${LB_BASE}/stats/user/${user}/releases?${query.toString()}`, {
      timeout: 12000,
      retries: 3,
      paceListenBrainz: true,
    });
  },
  getUserListeningActivity(username, { range = "this_year" } = {}) {
    const user = encodeURIComponent(username.trim());
    const query = new URLSearchParams({ range });
    return requestJson(`${LB_BASE}/stats/user/${user}/listening-activity?${query.toString()}`, {
      timeout: 12000,
      retries: 3,
      paceListenBrainz: true,
    });
  },
  /** Listens per hour of the day for each weekday, in UTC. */
  getUserDailyActivity(username, { range = "this_year" } = {}) {
    const user = encodeURIComponent(username.trim());
    const query = new URLSearchParams({ range });
    return requestJson(`${LB_BASE}/stats/user/${user}/daily-activity?${query.toString()}`, {
      timeout: 12000,
      retries: 3,
      paceListenBrainz: true,
    });
  },
  /** Listens by the original release year of the recording. */
  getUserEraActivity(username, { range = "this_year" } = {}) {
    const user = encodeURIComponent(username.trim());
    const query = new URLSearchParams({ range });
    return requestJson(`${LB_BASE}/stats/user/${user}/era-activity?${query.toString()}`, {
      timeout: 12000,
      retries: 3,
      paceListenBrainz: true,
    });
  },
  /** A finished year's ListenBrainz Year in Music report (past years only). */
  getYearInMusic(username, year) {
    const user = encodeURIComponent(username.trim());
    return requestJson(`${LB_BASE}/stats/user/${user}/year-in-music/${encodeURIComponent(year)}`, {
      timeout: 20000,
      retries: 2,
      paceListenBrainz: true,
    });
  },
  /** An artist's top listeners on ListenBrainz for a stats range. */
  getArtistListeners(artistMbid, { range = "this_year" } = {}) {
    const query = new URLSearchParams({ range });
    return requestJson(`${LB_BASE}/stats/artist/${encodeURIComponent(artistMbid)}/listeners?${query.toString()}`, {
      timeout: 12000,
      retries: 2,
      paceListenBrainz: true,
    });
  },
  /** Users whose listening ListenBrainz finds most like this user's. */
  getSimilarUsers(username) {
    const user = encodeURIComponent(username.trim());
    return requestJson(`${LB_BASE}/user/${user}/similar-users`, { timeout: 12000, retries: 2, paceListenBrainz: true });
  },
  /** Songs a user loved (score 1) or hated (score -1), newest first. */
  getUserFeedback(username, { score = 1, count = 1000, offset = 0 } = {}) {
    const user = encodeURIComponent(username.trim());
    const query = new URLSearchParams({ score: String(score), count: String(count), offset: String(offset) });
    return requestJson(`${LB_BASE}/feedback/user/${user}/get-feedback?${query.toString()}`, {
      timeout: 12000,
      retries: 2,
      paceListenBrainz: true,
    });
  },
  /** Listen and listener counts across ListenBrainz for up to 100 recordings. */
  getRecordingPopularity(recordingMbids) {
    const list = (recordingMbids || []).filter(Boolean).slice(0, 100);
    if (!list.length) return Promise.resolve([]);
    return requestJson(`${LB_BASE}/popularity/recording`, {
      method: "POST",
      body: { recording_mbids: list },
      timeout: 12000,
      retries: 2,
      paceListenBrainz: true,
    });
  },
  getRecordingMetadata(recordingMbids, inc = "tag") {
    const list = (recordingMbids || []).filter(Boolean).slice(0, 50);
    if (!list.length) return Promise.resolve({});
    const query = new URLSearchParams({
      recording_mbids: list.join(","),
      inc,
    });
    return requestJson(`${LB_BASE}/metadata/recording/?${query.toString()}`, {
      timeout: 12000,
      retries: 3,
      paceListenBrainz: true,
    });
  },
};

export const lrclib = {
  get(trackName, artistName) {
    const query = new URLSearchParams({
      track_name: trackName.trim(),
      artist_name: artistName.trim(),
    });
    return requestJson(`${LRCLIB_BASE}/get?${query.toString()}`);
  },
  search(queryText) {
    const query = new URLSearchParams({ q: queryText.trim() });
    return requestJson(`${LRCLIB_BASE}/search?${query.toString()}`);
  },
};

export const deezer = {
  search(type, queryText, limit = 10) {
    const clean = queryText.replace(/["']/g, "").trim();
    return requestDeezer(`/search/${type}`, { q: clean, limit: String(limit) });
  },
  getTrack(id) {
    return requestDeezer(`/track/${encodeURIComponent(id)}`);
  },
  getAlbum(id) {
    return requestDeezer(`/album/${encodeURIComponent(id)}`);
  },
  getArtist(id) {
    return requestDeezer(`/artist/${encodeURIComponent(id)}`);
  },
  getArtistAlbums(id, limit = 100) {
    return requestDeezer(`/artist/${encodeURIComponent(id)}/albums`, { limit: String(limit) });
  },
};

// ---------------------------------------------------------------------------
// listendeck caching server (/api/v1). It keeps a copy of a user's public
// ListenBrainz listens so repeat visits do not page through ListenBrainz again.
// Every caller must be ready to fall back to ListenBrainz directly.

const LD_API_BASE = "/api/v1";
let ldServerDown = false;

async function ldRequest(path, { method = "GET", body, timeout = 60000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(`${LD_API_BASE}${path}`, {
      method,
      signal: controller.signal,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
    }
    if (!res.ok) {
      const error = new Error(data?.message || `HTTP ${res.status}`);
      error.status = res.status;
      error.code = data?.error || "";
      error.retryAfterMs = Number(data?.retryAfterMs) || 0;
      throw error;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export const listendeckServer = {
  get available() {
    return !ldServerDown;
  },
  markDown() {
    ldServerDown = true;
  },
  /** Run one sync step; resolves with the user's cache status. */
  sync(username, { from } = {}) {
    const user = encodeURIComponent(username.trim());
    return ldRequest(`/users/${user}/sync`, { method: "POST", body: { from } });
  },
  /** Listens for one UTC month as compact tuples (see shared/listen-format.js). */
  getMonth(username, month, hash) {
    const user = encodeURIComponent(username.trim());
    const query = hash ? `?v=${encodeURIComponent(hash)}` : "";
    return ldRequest(`/users/${user}/listens/${month}${query}`, { timeout: 30000 });
  },
  getRollup(username, { period, start, tz }) {
    const user = encodeURIComponent(username.trim());
    const query = new URLSearchParams({ period, start, tz });
    return ldRequest(`/users/${user}/rollups?${query.toString()}`, { timeout: 30000 });
  },
  /** Delete everything the server keeps for a username. */
  forget(username) {
    const user = encodeURIComponent(username.trim());
    return ldRequest(`/users/${user}`, { method: "DELETE", timeout: 15000 });
  },
};

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Listens in [startTs, endTs) from the caching server, shaped like
 * ListenBrainz listens and sorted newest first. Throws if the server cannot
 * help; a ListenBrainz "user not found" comes back as status 404 with
 * code "not_found".
 */
export async function fetchListensViaServer(username, { startTs, endTs, onProgress, maxWaitMs = 5 * 60 * 1000, tuples: asTuples = false } = {}) {
  if (ldServerDown) throw new Error("Caching server unavailable");
  const started = Date.now();
  let status = null;
  try {
    while (Date.now() - started < maxWaitMs) {
      status = await listendeckServer.sync(username, { from: startTs });
      onProgress?.(status.ready ? 1 : status.progress || 0);
      if (status.ready) break;
      // ListenBrainz is busy for the server: fetch directly now; the server's
      // daily run finishes this user's cache for next time.
      if (status.retryAfterMs) throw Object.assign(new Error("Caching server is busy"), { status: 503, code: "busy" });
      // Another tab is syncing this user: wait for it.
      if (status.busy) await waitMs(1500);
    }
  } catch (err) {
    if (!(err?.status === 404 && err.code === "not_found")) ldServerDown = true;
    throw err;
  }
  if (!status?.ready) throw new Error("Caching server is still syncing");

  const months = (status.months || []).filter((m) => {
    const [y, mo] = m.month.split("-").map(Number);
    const monthStartTs = Date.UTC(y, mo - 1, 1) / 1000;
    const monthEndTs = Date.UTC(y, mo, 1) / 1000;
    return monthEndTs > startTs && monthStartTs < endTs;
  });

  const tuples = [];
  const queue = [...months];
  const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
    while (queue.length) {
      const m = queue.shift();
      const rows = await listendeckServer.getMonth(username, m.month, m.final ? m.hash : "");
      for (const t of rows) tuples.push(t);
    }
  });
  await Promise.all(workers);

  const inWindow = tuples.filter((t) => t[0] >= startTs && t[0] < endTs).sort((a, b) => b[0] - a[0]);
  return asTuples ? inWindow : inWindow.map(tupleToListen);
}
