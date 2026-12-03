// Loading a year of listens and keeping the Year in Music store: the model,
// the kids'-music-free model, background lookups and covers. The store is
// cached in localStorage for a day; listens themselves are not.

import { fetchListensViaServer, listenbrainz } from "../shared/api.js";
import { listenToTuple, F } from "../shared/listen-format.js";
import { periodWindow } from "../shared/stats/time.js";
import { buildYearModel, YEAR_MODEL_VERSION } from "../shared/stats/year.js";
import { CACHE_TTL_WRAPPED, getCache, setCache } from "../shared/storage.js";
import { formatNumber } from "./util.js";

export const STORE_VERSION = 3;
export const LISTENS_PAGE_SIZE = 1000;
export const MAX_DIRECT_PAGES = 50;
export const LISTEN_CAP = LISTENS_PAGE_SIZE * MAX_DIRECT_PAGES;
const HIDE_KIDS_KEY = "ld_yim_hide_kids";

export function localTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function getYearWindow(now = new Date()) {
  const tz = localTimeZone();
  const year = now.getFullYear();
  const w = periodWindow("year", String(year), tz);
  const startTs = w ? w.startTs : Math.floor(new Date(year, 0, 1).getTime() / 1000);
  const endTs = Math.floor(now.getTime() / 1000);
  return {
    year,
    tz,
    startTs,
    endTs,
    elapsedDays: Math.max(1, Math.ceil((endTs - startTs) / 86400)),
    storyHeading: `${year} IN MUSIC`,
  };
}

export function storeCacheKey(username, year) {
  return `wrapped:v3:${username.toLowerCase()}:this_year:${year}`;
}

export function getHideKids() {
  try {
    return localStorage.getItem(HIDE_KIDS_KEY) === "1";
  } catch {
    return false;
  }
}

export function setHideKids(value) {
  try {
    localStorage.setItem(HIDE_KIDS_KEY, value ? "1" : "0");
  } catch {
  }
}

async function estimateYearPages(username) {
  try {
    const activityRes = await listenbrainz.getUserListeningActivity(username, { range: "this_year" });
    const buckets = activityRes?.payload?.listening_activity || [];
    const total = buckets.reduce((sum, bucket) => sum + Number(bucket?.listen_count || 0), 0);
    if (total > 0) return Math.max(1, Math.min(MAX_DIRECT_PAGES, Math.ceil(total / LISTENS_PAGE_SIZE)));
  } catch {
  }
  return MAX_DIRECT_PAGES;
}

/** Page through ListenBrainz directly, up to the 50,000-listen cap. */
async function fetchDirect(username, startTs, endTs, onProgress) {
  const tuples = [];
  const seen = new Set();
  let cursorMaxTs = endTs;
  let totalPages = await estimateYearPages(username);
  let capHit = false;

  for (let page = 1; page <= MAX_DIRECT_PAGES; page++) {
    if (page > totalPages) totalPages = page;
    onProgress?.(page / totalPages);

    const response = await listenbrainz.getUserListens(username, { maxTs: cursorMaxTs, count: LISTENS_PAGE_SIZE });
    const batch = response?.payload?.listens || [];
    if (!batch.length) break;

    for (const listen of batch) {
      const t = listenToTuple(listen);
      if (!t || t[F.TS] >= endTs || t[F.TS] < startTs) continue;
      const dedupeKey = `${t[F.TS]}:${t[F.TRACK]}:${t[F.ARTIST]}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      tuples.push(t);
    }

    const oldestTs = Number(batch[batch.length - 1]?.listened_at);
    if (!Number.isFinite(oldestTs) || oldestTs <= startTs || batch.length < LISTENS_PAGE_SIZE || oldestTs >= cursorMaxTs) {
      onProgress?.(1);
      break;
    }
    cursorMaxTs = oldestTs;
    if (page === MAX_DIRECT_PAGES) capHit = true;
  }
  return { tuples, capHit };
}

/**
 * A year of listens as tuples, from the listendeck cache when it can help and
 * straight from ListenBrainz otherwise.
 * @returns {Promise<{tuples: any[][], source: "server" | "direct", capHit: boolean}>}
 */
export async function loadYearListens(username, windowInfo, onProgress) {
  onProgress?.({ label: "Syncing listens", fraction: 0 });
  try {
    const tuples = await fetchListensViaServer(username, {
      startTs: windowInfo.startTs,
      endTs: windowInfo.endTs,
      tuples: true,
      onProgress: (fraction) => onProgress?.({ label: "Syncing listens", fraction }),
    });
    return { tuples, source: "server", capHit: false };
  } catch (err) {
    if (err?.status === 404 && err.code === "not_found") throw err;
  }
  onProgress?.({ label: "Fetching listens", fraction: 0 });
  const { tuples, capHit } = await fetchDirect(username, windowInfo.startTs, windowInfo.endTs, (fraction) =>
    onProgress?.({ label: "Fetching listens", fraction })
  );
  return { tuples, source: "direct", capHit };
}

export function modelOptions(windowInfo) {
  return { tz: windowInfo.tz, startTs: windowInfo.startTs, endTs: windowInfo.endTs, year: windowInfo.year, topN: 50 };
}

export function createStore({ username, windowInfo, tuples, source, capHit }) {
  return {
    v: STORE_VERSION,
    modelVersion: YEAR_MODEL_VERSION,
    username,
    windowInfo,
    source,
    capHit,
    fetchedAt: Date.now(),
    model: buildYearModel(tuples, modelOptions(windowInfo)),
    modelNoKids: null,
    enrich: null,
    covers: {},
    vibe: "",
    customArtistImage: "",
  };
}

export function readCachedStore(username, year) {
  const store = getCache(storeCacheKey(username, year));
  if (!store || store.v !== STORE_VERSION || store.modelVersion !== YEAR_MODEL_VERSION || !store.model) return null;
  return store;
}

export function saveStore(store) {
  const { customArtistImage, ...rest } = store;
  setCache(storeCacheKey(store.username, store.windowInfo.year), rest, CACHE_TTL_WRAPPED);
}

/** Predicate that drops listens flagged as kids' or family music. */
export function kidsExclude(kids) {
  const recs = new Set(kids?.recordings || []);
  const artists = new Set(kids?.artists || []);
  if (!recs.size && !artists.size) return null;
  return (t) => {
    if (t[F.RECORDING_MBID] && recs.has(t[F.RECORDING_MBID])) return true;
    const first = Array.isArray(t[F.ARTISTS]) ? t[F.ARTISTS][0] : null;
    return Boolean(first && first[1] && artists.has(first[1]));
  };
}

/** The model the page shows: without kids' music when that's switched on and ready. */
export function activeModel(store, hideKids) {
  return hideKids && store.modelNoKids ? store.modelNoKids : store.model;
}

/**
 * The older Wrapped data shape, which the export cards and video read.
 * Covers come from the store's cover book.
 */
export function legacyView(store, model, covers) {
  const artists = model.artists.map((a) => ({
    key: a.key,
    title: a.name,
    subtitle: "",
    plays: a.plays,
    mbid: a.mbid,
    cover: covers.get("artist", a),
  }));
  const tracks = model.tracks.map((t) => ({
    key: t.key,
    title: t.title,
    subtitle: t.artist,
    plays: t.plays,
    releaseName: t.release,
    recordingMbid: t.recordingMbid,
    caaReleaseMbid: t.caaReleaseMbid,
    caaId: t.caaId,
    cover: covers.get("track", t),
  }));
  const albums = model.albums.map((al) => ({
    key: al.key,
    title: al.title,
    subtitle: al.artist,
    plays: al.plays,
    caaReleaseMbid: al.caaReleaseMbid,
    caaId: al.caaId,
    cover: covers.get("album", al),
  }));
  const o = model.obsession;
  const obsessionTrack = o ? model.tracks.find((t) => t.key === o.key) : null;
  const totals = model.totals;
  return {
    year: model.year,
    storyHeading: store.windowInfo.storyHeading,
    stats: {
      totalListens: totals.listens,
      totalMinutes: totals.minutes,
      totalHours: Math.round(totals.minutes / 60),
      listens: formatNumber(totals.listens),
      minutes: formatNumber(totals.minutes),
      club: model.club?.name || "Listener Club",
      obsession: o ? o.title : "—",
      obsessionTrack: o ? o.title : "",
      obsessionArtist: o ? o.artist : "",
      obsessionDays: o ? o.days : 0,
      obsessionPlays: o ? o.plays : 0,
      obsessionReleaseName: o ? o.release : "",
      obsessionCaaReleaseMbid: o ? o.caaReleaseMbid : "",
      obsessionCaaId: o ? o.caaId : "",
      obsessionCover: obsessionTrack ? covers.get("track", obsessionTrack) : "",
      dailyAvg: formatNumber(totals.dailyAvg),
      vibe: store.vibe || "Eclectic",
    },
    heroCover: store.customArtistImage || artists[0]?.cover || albums[0]?.cover || tracks[0]?.cover || "",
    artists,
    tracks,
    albums,
    topRecordingMbids: model.recordings.slice(0, 25).map((r) => ({ mbid: r.mbid, plays: r.plays })),
    genres: null,
  };
}
