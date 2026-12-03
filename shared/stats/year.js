// Year in Music model: one pass over a year of listen tuples that keeps
// everything the story and the long page read. Pure, so it runs the same in
// the browser and in tests.

import { F } from "../listen-format.js";
import { localParts, dayIndexToDate } from "./time.js";
import { FALLBACK_DURATION_MS } from "./rollup.js";

/** Bump when the model's shape or maths changes; cached models are rebuilt. */
export const YEAR_MODEL_VERSION = 3;

/** How many recordings are kept for metadata lookups (release years, tags). */
export const RECORDING_POOL_SIZE = 500;

/** How many artists are kept as a compact list for the "new artists" check. */
export const ARTIST_LIST_SIZE = 3000;

/** Hour blocks for the genre clock: night, morning, afternoon, evening. */
export const HOUR_BLOCKS = [
  { id: "night", label: "Midnight to 6 am", from: 0, to: 6 },
  { id: "morning", label: "6 am to noon", from: 6, to: 12 },
  { id: "afternoon", label: "Noon to 6 pm", from: 12, to: 18 },
  { id: "evening", label: "6 pm to midnight", from: 18, to: 24 },
];

export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
export const MONTH_SHORT = MONTH_NAMES.map((m) => m.slice(0, 3));
export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const CLUBS = [
  { id: "night", name: "Night Owl Club", hours: "10 pm to 5 am" },
  { id: "morning", name: "Early Bird Club", hours: "5 am to noon" },
  { id: "afternoon", name: "Daytime Club", hours: "noon to 6 pm" },
  { id: "evening", name: "Sunset Club", hours: "6 pm to 10 pm" },
];

function clubOfHour(hour) {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  if (hour >= 18 && hour < 22) return "evening";
  return "night";
}

function bump(map, key, init) {
  let entry = map.get(key);
  if (!entry) {
    entry = init();
    map.set(key, entry);
  }
  return entry;
}

/**
 * Longest run of consecutive days in a sorted list of day indexes.
 * @param {number[]} sortedDays
 */
export function longestStreak(sortedDays) {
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

/** Index of the largest value; the earliest one wins a tie. -1 when all are 0. */
export function peakIndex(values) {
  let best = -1;
  let bestValue = 0;
  values.forEach((v, i) => {
    if (v > bestValue) {
      best = i;
      bestValue = v;
    }
  });
  return best;
}

function newItem(extra) {
  return {
    plays: 0,
    ms: 0,
    firstTs: Infinity,
    lastTs: -Infinity,
    months: new Array(12).fill(0),
    _days: new Set(),
    ...extra,
  };
}

function touch(item, ts, playMs, lp) {
  item.plays += 1;
  item.ms += playMs;
  if (ts < item.firstTs) item.firstTs = ts;
  if (ts > item.lastTs) item.lastTs = ts;
  item.months[lp.month - 1] += 1;
  item._days.add(lp.dayIndex);
}

function byPlays(a, b) {
  return b.plays - a.plays || b.ms - a.ms || a.firstTs - b.firstTs || String(a.name || a.title).localeCompare(String(b.name || b.title));
}

function mostCommon(counts) {
  let best = "";
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

function finish(item, totals) {
  const days = Array.from(item._days).sort((x, y) => x - y);
  const { _days, _releases, _tracks, ...rest } = item;
  return {
    ...rest,
    minutes: Math.round(item.ms / 60000),
    share: totals.listens ? item.plays / totals.listens : 0,
    minuteShare: totals.ms ? item.ms / totals.ms : 0,
    days: days.length,
    streak: longestStreak(days),
    peakMonth: peakIndex(item.months),
  };
}

/**
 * Build the Year in Music model.
 * @param {any[][]} tuples listen tuples, any order
 * @param {{
 *   tz: string, startTs: number, endTs: number, year: number,
 *   topN?: number, exclude?: ((t: any[]) => boolean) | null,
 * }} opts
 */
export function buildYearModel(tuples, { tz, startTs, endTs, year, topN = 50, exclude = null }) {
  const artists = new Map();
  const tracks = new Map();
  const albums = new Map();
  const recordings = new Map();
  const dayCounts = new Map();
  const hours = new Array(24).fill(0);
  const weekdays = new Array(7).fill(0);
  const months = new Array(12).fill(0);
  const monthMs = new Array(12).fill(0);
  const clubCounts = { night: 0, morning: 0, afternoon: 0, evening: 0 };
  /** @type {Map<string, number>} */
  const serviceCounts = new Map();
  /** @type {Map<string, number>} */
  const clientCounts = new Map();
  let listens = 0;
  let ms = 0;
  let estimatedMs = 0;
  let estimatedListens = 0;
  let excluded = 0;
  let first = null;
  let firstLp = null;

  for (const t of tuples) {
    const ts = t[F.TS];
    if (!(ts >= startTs && ts < endTs)) continue;
    if (exclude && exclude(t)) {
      excluded += 1;
      continue;
    }
    const known = t[F.DURATION_MS] > 0;
    const playMs = known ? t[F.DURATION_MS] : FALLBACK_DURATION_MS;
    const lp = localParts(ts, tz);
    listens += 1;
    ms += playMs;
    if (!known) {
      estimatedMs += playMs;
      estimatedListens += 1;
    }
    hours[lp.hour] += 1;
    weekdays[lp.weekday] += 1;
    months[lp.month - 1] += 1;
    monthMs[lp.month - 1] += playMs;
    clubCounts[clubOfHour(lp.hour)] += 1;
    const service = String(t[F.SERVICE] || "").trim();
    if (service) serviceCounts.set(service, (serviceCounts.get(service) || 0) + 1);
    const client = String(t[F.CLIENT] || "").trim();
    if (client) clientCounts.set(client, (clientCounts.get(client) || 0) + 1);
    dayCounts.set(lp.dayIndex, (dayCounts.get(lp.dayIndex) || 0) + 1);
    if (!first || ts < first[F.TS]) {
      first = t;
      firstLp = lp;
    }

    const artistName = String(t[F.ARTIST] || "Unknown Artist").trim() || "Unknown Artist";
    const artistKey = artistName.toLowerCase();
    const artistMbid = Array.isArray(t[F.ARTISTS]) && t[F.ARTISTS][0] ? t[F.ARTISTS][0][1] || "" : "";
    const artist = bump(artists, artistKey, () => newItem({ key: artistKey, name: artistName, mbid: "", _tracks: new Map() }));
    touch(artist, ts, playMs, lp);
    if (!artist.mbid && artistMbid) artist.mbid = artistMbid;

    const trackName = String(t[F.TRACK] || "").trim();
    const releaseName = String(t[F.RELEASE] || "").trim();
    if (trackName) {
      const key = `${trackName.toLowerCase()}::${artistKey}`;
      const track = bump(tracks, key, () =>
        newItem({
          key,
          title: trackName,
          artist: artistName,
          artistKey,
          recordingMbid: "",
          releaseMbid: "",
          caaReleaseMbid: "",
          caaId: 0,
          _releases: new Map(),
        })
      );
      touch(track, ts, playMs, lp);
      if (!track.recordingMbid && t[F.RECORDING_MBID]) track.recordingMbid = t[F.RECORDING_MBID];
      if (!track.releaseMbid && t[F.RELEASE_MBID]) track.releaseMbid = t[F.RELEASE_MBID];
      if (!track.caaReleaseMbid && t[F.CAA_RELEASE_MBID]) {
        track.caaReleaseMbid = t[F.CAA_RELEASE_MBID];
        track.caaId = t[F.CAA_ID] || 0;
      }
      if (releaseName) track._releases.set(releaseName, (track._releases.get(releaseName) || 0) + 1);
      artist._tracks.set(key, (artist._tracks.get(key) || 0) + 1);
    }

    if (releaseName) {
      const key = `${releaseName.toLowerCase()}::${artistKey}`;
      const album = bump(albums, key, () =>
        newItem({ key, title: releaseName, artist: artistName, artistKey, releaseMbid: "", caaReleaseMbid: "", caaId: 0 })
      );
      touch(album, ts, playMs, lp);
      if (!album.releaseMbid && t[F.RELEASE_MBID]) album.releaseMbid = t[F.RELEASE_MBID];
      if (!album.caaReleaseMbid && t[F.CAA_RELEASE_MBID]) {
        album.caaReleaseMbid = t[F.CAA_RELEASE_MBID];
        album.caaId = t[F.CAA_ID] || 0;
      }
    }

    const mbid = t[F.RECORDING_MBID];
    if (mbid) {
      const rec = bump(recordings, mbid, () => ({ mbid, plays: 0, title: trackName, artist: artistName, artistMbid, blocks: [0, 0, 0, 0] }));
      rec.plays += 1;
      rec.blocks[Math.floor(lp.hour / 6)] += 1;
    }
  }

  const totals = {
    listens,
    ms,
    minutes: Math.round(ms / 60000),
    estimatedMinutes: Math.round(estimatedMs / 60000),
    estimatedListens,
    estimatedShare: ms ? estimatedMs / ms : 0,
    artists: artists.size,
    tracks: tracks.size,
    albums: albums.size,
    activeDays: dayCounts.size,
    excluded,
  };

  const elapsedDays = Math.max(1, Math.ceil((endTs - startTs) / 86400));
  totals.elapsedDays = elapsedDays;
  totals.dailyAvg = Math.round(listens / elapsedDays);

  const allArtists = Array.from(artists.values()).sort(byPlays);
  const topArtistsRaw = allArtists.slice(0, topN);

  const topTracksRaw = Array.from(tracks.values()).sort(byPlays);
  const topAlbumsRaw = Array.from(albums.values()).sort(byPlays).slice(0, topN);

  // Obsession: the song with the longest run of consecutive days.
  let obsession = null;
  for (const track of topTracksRaw) {
    if (obsession && track._days.size < obsession.days) continue;
    const run = longestStreak(Array.from(track._days).sort((x, y) => x - y));
    if (
      run.days > 0 &&
      (!obsession || run.days > obsession.days || (run.days === obsession.days && track.plays > obsession.plays))
    ) {
      obsession = {
        key: track.key,
        title: track.title,
        artist: track.artist,
        plays: track.plays,
        days: run.days,
        from: run.from,
        to: run.to,
        release: mostCommon(track._releases),
        recordingMbid: track.recordingMbid,
        caaReleaseMbid: track.caaReleaseMbid,
        caaId: track.caaId,
      };
    }
  }

  const topArtists = topArtistsRaw.map((a) => {
    const topTrackKey = mostCommon(a._tracks);
    const topTrack = topTrackKey ? tracks.get(topTrackKey) : null;
    return {
      ...finish(a, totals),
      topTrack: topTrack ? { key: topTrack.key, title: topTrack.title, plays: a._tracks.get(topTrackKey) } : null,
    };
  });
  const topTracks = topTracksRaw.slice(0, topN).map((tr) => ({ ...finish(tr, totals), release: mostCommon(tr._releases) }));
  const topAlbums = topAlbumsRaw.map((al) => finish(al, totals));

  // Listens per local day, from 1 January to the last day in the window.
  const firstDay = localParts(startTs, tz).dayIndex;
  const lastDay = localParts(Math.max(startTs, endTs - 1), tz).dayIndex;
  const daily = new Array(Math.max(1, lastDay - firstDay + 1)).fill(0);
  for (const [day, count] of dayCounts) {
    const i = day - firstDay;
    if (i >= 0 && i < daily.length) daily[i] = count;
  }

  const artistList = allArtists.slice(0, ARTIST_LIST_SIZE).map((a) => [a.name, a.mbid || "", a.plays, a.firstTs]);

  const busiest = peakIndex(weekdays);
  const clubId = Object.entries(clubCounts).sort((a, b) => b[1] - a[1])[0];
  const club = listens && clubId[1] > 0 ? CLUBS.find((c) => c.id === clubId[0]) : null;
  const busiestDay = Array.from(dayCounts.entries()).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];

  return {
    v: YEAR_MODEL_VERSION,
    year,
    tz,
    startTs,
    endTs,
    totals,
    months,
    monthMinutes: monthMs.map((m) => Math.round(m / 60000)),
    hours,
    weekdays,
    busiestWeekday: busiest >= 0 ? { index: busiest, name: WEEKDAY_NAMES[busiest], plays: weekdays[busiest] } : null,
    busiestDay: busiestDay ? { date: dayIndexToDate(busiestDay[0]), plays: busiestDay[1] } : null,
    peakMonth: peakIndex(months),
    club: club ? { ...club, plays: clubCounts[club.id], share: clubCounts[club.id] / listens } : null,
    clubCounts,
    longestStreak: longestStreak(Array.from(dayCounts.keys()).sort((x, y) => x - y)),
    dayStart: dayIndexToDate(firstDay),
    daily,
    artistList,
    artistListComplete: allArtists.length <= ARTIST_LIST_SIZE,
    // What the scrobbler said about where each listen came from, as sent.
    services: countList(serviceCounts),
    clients: countList(clientCounts),
    servicesTagged: sum(serviceCounts.values()),
    clientsTagged: sum(clientCounts.values()),
    firstSpin: first
      ? {
          ts: first[F.TS],
          title: first[F.TRACK],
          artist: first[F.ARTIST],
          release: first[F.RELEASE],
          recordingMbid: first[F.RECORDING_MBID] || "",
          caaReleaseMbid: first[F.CAA_RELEASE_MBID] || "",
          caaId: first[F.CAA_ID] || 0,
          local: { month: firstLp.month, day: firstLp.day, hour: firstLp.hour, minute: firstLp.minute },
        }
      : null,
    obsession,
    artists: topArtists,
    tracks: topTracks,
    albums: topAlbums,
    recordings: Array.from(recordings.values())
      .sort((a, b) => b.plays - a.plays || a.mbid.localeCompare(b.mbid))
      .slice(0, RECORDING_POOL_SIZE),
  };
}

/** @param {Iterable<number>} values */
function sum(values) {
  let n = 0;
  for (const v of values) n += v;
  return n;
}

/** @param {Map<string, number>} counts @returns {[string, number][]} most first, at most 20 */
function countList(counts) {
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 20);
}

/** "Jan 1, 00:14" from a model's local time parts. */
export function formatLocalStamp(local) {
  if (!local) return "";
  const hh = String(local.hour).padStart(2, "0");
  const mm = String(local.minute).padStart(2, "0");
  return `${MONTH_SHORT[local.month - 1]} ${local.day}, ${hh}:${mm}`;
}

/**
 * For each of the given artists, the stat where it beats every other one.
 * Returns one entry per artist: { stat, value } or null when it leads nothing.
 * Stats are checked in a fixed order so each card leads with the most telling one.
 * @param {any[]} artists the top 5 artists from the model
 */
export function artistLeads(artists) {
  const stats = [
    { stat: "plays", get: (a) => a.plays },
    { stat: "minutes", get: (a) => a.minutes },
    { stat: "days", get: (a) => a.days },
    { stat: "streak", get: (a) => a.streak?.days || 0 },
    { stat: "firstPlay", get: (a) => -a.firstTs },
    { stat: "topTrackPlays", get: (a) => a.topTrack?.plays || 0 },
    { stat: "peakMonthPlays", get: (a) => (a.peakMonth >= 0 ? a.months[a.peakMonth] : 0) },
  ];
  const leads = artists.map(() => /** @type {any[]} */ ([]));
  for (const { stat, get } of stats) {
    let best = -1;
    let bestValue = -Infinity;
    let tie = false;
    artists.forEach((a, i) => {
      const v = get(a);
      if (v > bestValue) {
        best = i;
        bestValue = v;
        tie = false;
      } else if (v === bestValue) {
        tie = true;
      }
    });
    if (best >= 0 && !tie) leads[best].push(stat);
  }
  // Each stat has one winner, so cards never share a lead. A card that wins
  // nothing gets null and falls back to its rank.
  return leads.map((list) => list[0] || null);
}
