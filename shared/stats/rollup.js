// Period rollups built from cached listen tuples. Shared so the server can
// store finished periods and the browser can build the same numbers itself.

import { F } from "../listen-format.js";
import { localParts, dayIndexToDate } from "./time.js";

/** Bump when the rollup shape or maths changes; old stored rollups are ignored. */
export const ROLLUP_VERSION = 1;

/** Listens without a known length count as 3.5 minutes, as on the Year in Music page. */
export const FALLBACK_DURATION_MS = 3.5 * 60 * 1000;

function bump(map, key, init) {
  let entry = map.get(key);
  if (!entry) {
    entry = init();
    map.set(key, entry);
  }
  return entry;
}

function top(map, limit) {
  return Array.from(map.values())
    .sort((a, b) => b.plays - a.plays || b.ms - a.ms || (a.name || a.title).localeCompare(b.name || b.title))
    .slice(0, limit);
}

function longestRun(sortedDays) {
  let best = { days: 0, from: null, to: null };
  let runStart = null;
  let prev = null;
  for (const day of sortedDays) {
    if (prev === null || day !== prev + 1) runStart = day;
    const len = day - runStart + 1;
    if (len > best.days) best = { days: len, from: runStart, to: day };
    prev = day;
  }
  return {
    days: best.days,
    from: best.from === null ? null : dayIndexToDate(best.from),
    to: best.to === null ? null : dayIndexToDate(best.to),
  };
}

/**
 * Build a rollup for listens in [startTs, endTs) read in time zone `tz`.
 * @param {any[][]} tuples listen tuples, any order
 * @param {{tz: string, startTs: number, endTs: number, period?: string, start?: string, topN?: number}} opts
 */
export function buildRollup(tuples, { tz, startTs, endTs, period = "custom", start = "", topN = 100 }) {
  const artists = new Map();
  const tracks = new Map();
  const releases = new Map();
  const services = new Map();
  const days = new Map();
  const trackDays = new Map();
  const hours = new Array(24).fill(0);
  const weekdays = new Array(7).fill(0);
  let listens = 0;
  let knownMs = 0;
  let knownCount = 0;
  let first = null;
  let last = null;

  for (const t of tuples) {
    const ts = t[F.TS];
    if (ts < startTs || ts >= endTs) continue;
    listens += 1;
    const ms = t[F.DURATION_MS] || 0;
    if (ms > 0) {
      knownMs += ms;
      knownCount += 1;
    }
    const playMs = ms > 0 ? ms : FALLBACK_DURATION_MS;
    const lp = localParts(ts, tz);
    hours[lp.hour] += 1;
    weekdays[lp.weekday] += 1;
    days.set(lp.dayIndex, (days.get(lp.dayIndex) || 0) + 1);
    if (!first || ts < first[F.TS]) first = t;
    if (!last || ts > last[F.TS]) last = t;

    const artistName = (t[F.ARTIST] || "Unknown Artist").trim();
    const artistKey = artistName.toLowerCase();
    const artistMbid = Array.isArray(t[F.ARTISTS]) && t[F.ARTISTS][0] ? t[F.ARTISTS][0][1] : "";
    const a = bump(artists, artistKey, () => ({ name: artistName, mbid: artistMbid, plays: 0, ms: 0, firstTs: ts }));
    a.plays += 1;
    a.ms += playMs;
    if (!a.mbid && artistMbid) a.mbid = artistMbid;
    if (ts < a.firstTs) a.firstTs = ts;

    const trackName = (t[F.TRACK] || "").trim();
    if (trackName) {
      const key = `${trackName.toLowerCase()}::${artistKey}`;
      const tr = bump(tracks, key, () => ({
        title: trackName,
        artist: artistName,
        plays: 0,
        ms: 0,
        recordingMbid: "",
        release: "",
        caaReleaseMbid: "",
        caaId: 0,
        firstTs: ts,
        lastTs: ts,
        _releases: new Map(),
      }));
      tr.plays += 1;
      tr.ms += playMs;
      if (ts < tr.firstTs) tr.firstTs = ts;
      if (ts > tr.lastTs) tr.lastTs = ts;
      if (!tr.recordingMbid && t[F.RECORDING_MBID]) tr.recordingMbid = t[F.RECORDING_MBID];
      if (!tr.caaReleaseMbid && t[F.CAA_RELEASE_MBID]) {
        tr.caaReleaseMbid = t[F.CAA_RELEASE_MBID];
        tr.caaId = t[F.CAA_ID] || 0;
      }
      if (t[F.RELEASE]) tr._releases.set(t[F.RELEASE], (tr._releases.get(t[F.RELEASE]) || 0) + 1);
      bump(trackDays, key, () => new Set()).add(lp.dayIndex);
    }

    const releaseName = (t[F.RELEASE] || "").trim();
    if (releaseName) {
      const key = `${releaseName.toLowerCase()}::${artistKey}`;
      const r = bump(releases, key, () => ({
        title: releaseName,
        artist: artistName,
        plays: 0,
        ms: 0,
        releaseMbid: "",
        caaReleaseMbid: "",
        caaId: 0,
      }));
      r.plays += 1;
      r.ms += playMs;
      if (!r.releaseMbid && t[F.RELEASE_MBID]) r.releaseMbid = t[F.RELEASE_MBID];
      if (!r.caaReleaseMbid && t[F.CAA_RELEASE_MBID]) {
        r.caaReleaseMbid = t[F.CAA_RELEASE_MBID];
        r.caaId = t[F.CAA_ID] || 0;
      }
    }

    const service = t[F.SERVICE] || t[F.CLIENT] || "";
    if (service) services.set(service, (services.get(service) || 0) + 1);
  }

  let obsession = null;
  for (const [key, set] of trackDays) {
    const run = longestRun(Array.from(set).sort((x, y) => x - y));
    const tr = tracks.get(key);
    if (
      run.days > 0 &&
      (!obsession || run.days > obsession.days || (run.days === obsession.days && tr.plays > obsession.plays))
    ) {
      obsession = { title: tr.title, artist: tr.artist, plays: tr.plays, days: run.days, from: run.from, to: run.to };
    }
  }

  const topTracks = top(tracks, topN).map((tr) => {
    let release = "";
    let best = 0;
    for (const [name, count] of tr._releases) {
      if (count > best) {
        best = count;
        release = name;
      }
    }
    const { _releases, ...rest } = tr;
    return { ...rest, release };
  });

  const sortedDays = Array.from(days.keys()).sort((x, y) => x - y);
  const estimatedMs = knownMs + (listens - knownCount) * FALLBACK_DURATION_MS;

  return {
    v: ROLLUP_VERSION,
    period,
    start,
    tz,
    startTs,
    endTs,
    listens,
    minutes: Math.round(estimatedMs / 60000),
    knownDurationListens: knownCount,
    activeDays: sortedDays.length,
    longestStreak: longestRun(sortedDays),
    days: Object.fromEntries(sortedDays.map((d) => [dayIndexToDate(d), days.get(d)])),
    hours,
    weekdays,
    uniques: { artists: artists.size, tracks: tracks.size, releases: releases.size },
    artists: top(artists, topN),
    tracks: topTracks,
    releases: top(releases, topN),
    obsession,
    services: Object.fromEntries(Array.from(services.entries()).sort((a, b) => b[1] - a[1]).slice(0, 20)),
    first: first ? { ts: first[F.TS], title: first[F.TRACK], artist: first[F.ARTIST] } : null,
    last: last ? { ts: last[F.TS], title: last[F.TRACK], artist: last[F.ARTIST] } : null,
  };
}
