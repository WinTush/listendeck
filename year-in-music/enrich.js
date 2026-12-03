// Background lookups that add to a year's listens, run in story order:
// recording metadata (release years, tags, artist areas), past ListenBrainz
// Year in Music reports, last year's top artists, song popularity, loved
// songs, fan rank, similar users, and from Deezer, tempo and new releases.
// Every step is optional: stories that need one are skipped if it never
// arrives. Raw metadata stays in memory; the cache keeps derived results.

import { listenbrainz, deezer } from "../shared/api.js";
import { releaseYearOf } from "../shared/stats/ear-age.js";
import { scoreGenres, kidsFlags, genreSpread, scoreGenreClock } from "../shared/stats/genres.js";
import { familyOfTag, familyShares } from "../shared/stats/scene.js";
import { knownArtists, matchKey, songKey } from "../shared/stats/discovery.js";
import { extractYearReport, slimReport } from "../shared/stats/rewind.js";
import { extractSimilarUsers, extractStatsArtists, extractStatsRecordings, tasteTwin, missedSongs } from "../shared/stats/social.js";
import { findPreview } from "./preview.js";
import { normalizeMatch } from "./util.js";

export const ENRICH_VERSION = 2;
const METADATA_BATCH = 50;
const FAN_RANK_ARTISTS = 5;
/** ListenBrainz returns at most 100 stats rows per call. */
const STATS_PAGE = 100;
const LAST_YEAR_ARTIST_PAGES = 10;
/** ListenBrainz's first Year in Music report covers 2021. */
export const FIRST_REPORT_YEAR = 2021;
const POPULARITY_SONGS = 50;
const BUDDIES = 3;
const TEMPO_SONGS = 30;
const RELEASE_ARTISTS = 20;
const DEEZER_GAP_MS = 120;

/** Metadata blocks kept in memory only; the cache keeps derived results. */
const memoryMetadata = new Map();

export function emptyEnrichment() {
  return {
    v: ENRICH_VERSION,
    years: {},
    lookedUp: 0,
    genres: { official: [], all: [], officialNoKids: [], allNoKids: [] },
    kids: { recordings: [], artists: [] },
    areas: {},
    recFamily: {},
    families: { all: {}, noKids: {} },
    spread: { all: null, noKids: null },
    chart: { all: [], noKids: [] },
    clock: { all: [], noKids: [] },
    metaStatus: "pending",
    prev: null,
    prevStatus: "pending",
    reports: {},
    reportsStatus: "pending",
    history: null,
    historyStatus: "pending",
    popularity: {},
    popStatus: "pending",
    loved: null,
    lovedStatus: "pending",
    fanRanks: {},
    fanStatus: "pending",
    social: null,
    socialStatus: "pending",
    bpm: {},
    bpmStatus: "pending",
    releases: null,
    releasesStatus: "pending",
  };
}

function metadataFor(username) {
  const key = username.toLowerCase();
  if (!memoryMetadata.has(key)) memoryMetadata.set(key, {});
  return memoryMetadata.get(key);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Recordings left after the kids' music filter. */
export function withoutKids(recordings, kids) {
  const recs = new Set(kids?.recordings || []);
  const artists = new Set(kids?.artists || []);
  return (recordings || []).filter((r) => !recs.has(r.mbid) && !(r.artistMbid && artists.has(r.artistMbid)));
}

/** Genre-based results for one set of recordings. */
function genreViews(recordings, metadata) {
  const officialAll = scoreGenres(recordings, metadata, { officialOnly: true, limit: 300 });
  const anyAll = scoreGenres(recordings, metadata, { officialOnly: false, limit: 300 });
  const officialOnly = officialAll.length > 0;
  const base = officialOnly ? officialAll : anyAll;
  return {
    families: familyShares(anyAll),
    spread: genreSpread(base),
    chart: scoreGenres(recordings, metadata, { officialOnly, limit: 15 }),
    clock: scoreGenreClock(recordings, metadata, { officialOnly, limit: 3 }),
  };
}

function refreshDerived(enrich, recordings, metadata) {
  const flags = kidsFlags(metadata);
  enrich.kids = { recordings: Array.from(flags.recordings), artists: Array.from(flags.artists) };
  const clean = withoutKids(recordings, enrich.kids);
  enrich.genres = {
    official: scoreGenres(recordings, metadata, { officialOnly: true }),
    all: scoreGenres(recordings, metadata, { officialOnly: false }),
    officialNoKids: scoreGenres(clean, metadata, { officialOnly: true }),
    allNoKids: scoreGenres(clean, metadata, { officialOnly: false }),
  };
  const all = genreViews(recordings, metadata);
  const noKids = genreViews(clean, metadata);
  enrich.families = { all: all.families, noKids: noKids.families };
  enrich.spread = { all: all.spread, noKids: noKids.spread };
  enrich.chart = { all: all.chart, noKids: noKids.chart };
  enrich.clock = { all: all.clock, noKids: noKids.clock };
  for (const rec of recordings) {
    if (!metadata[rec.mbid] || enrich.recFamily[rec.mbid] !== undefined) continue;
    const tags = scoreGenres([rec], metadata, { officialOnly: false, limit: 12 });
    enrich.recFamily[rec.mbid] = tags.map((g) => familyOfTag(g.key)).find((f) => f && f !== "kids") || "";
  }
}

async function lookUpMetadataBatch(enrich, recordings, metadata) {
  const batch = recordings.slice(enrich.lookedUp, enrich.lookedUp + METADATA_BATCH);
  if (!batch.length) return false;
  const res = await listenbrainz.getRecordingMetadata(
    batch.map((r) => r.mbid),
    "artist tag release"
  );
  for (const rec of batch) {
    const meta = res?.[rec.mbid];
    if (!meta) continue;
    metadata[rec.mbid] = { tag: meta.tag || {}, artist: meta.artist || {} };
    const year = releaseYearOf(meta.recording?.first_release_date) || releaseYearOf(meta.release?.year);
    if (year) enrich.years[rec.mbid] = year;
    for (const a of meta.artist?.artists || []) {
      if (a?.artist_mbid && !(a.artist_mbid in enrich.areas)) enrich.areas[a.artist_mbid] = String(a.area || "");
    }
  }
  enrich.lookedUp += batch.length;
  return enrich.lookedUp < recordings.length;
}

/** The parts of last year's ListenBrainz report the Ear Age guess and "carried over" tags use. */
export function extractPreviousYear(res, year) {
  const r = extractYearReport(res, year);
  return { year, releaseYears: r.releaseYears, topRecordings: r.topRecordings };
}

/** True when a song was in last year's ListenBrainz top songs. */
export function carriedOver(prev, track) {
  if (!prev?.topRecordings?.length || !track) return false;
  const title = normalizeMatch(track.title);
  const artist = normalizeMatch(track.artist);
  return prev.topRecordings.some(
    (r) =>
      (track.recordingMbid && r.mbid === track.recordingMbid) ||
      (normalizeMatch(r.title) === title && normalizeMatch(r.artist) === artist)
  );
}

/** Fan rank from an artist's top listeners list. */
export function extractFanRank(res, username) {
  const p = res?.payload || {};
  const listeners = Array.isArray(p.listeners) ? p.listeners : [];
  const target = username.toLowerCase();
  const index = listeners.findIndex((l) => String(l?.user_name || "").toLowerCase() === target);
  return {
    rank: index >= 0 ? index + 1 : null,
    of: listeners.length,
    plays: index >= 0 ? Number(listeners[index].listen_count || 0) : 0,
    lastUpdated: Number(p.last_updated) || null,
  };
}

/** Listener counts by recording MBID from the popularity endpoint. */
export function extractPopularity(res) {
  /** @type {Record<string, number>} */
  const out = {};
  const list = Array.isArray(res) ? res : Array.isArray(res?.payload) ? res.payload : [];
  for (const row of list) {
    if (row?.recording_mbid && row.total_user_count != null) out[row.recording_mbid] = Number(row.total_user_count) || 0;
  }
  return out;
}

/** A Deezer release for the "new releases from your top artists" story. */
function releaseItem(album, artist, year) {
  return {
    deezerId: album.id,
    title: String(album.title || ""),
    artist: artist.name,
    date: String(album.release_date || ""),
    type: String(album.record_type || "album"),
    cover: album.cover_xl || album.cover_big || album.cover_medium || "",
    link: album.link || `https://www.deezer.com/album/${album.id}`,
    year,
  };
}

/**
 * Tempo for the top songs and new releases from the top artists, from Deezer.
 * Runs beside the ListenBrainz steps, since Deezer has its own limits.
 */
async function deezerSteps(store, enrich, notify) {
  const model = store.model;
  if (enrich.bpmStatus !== "done") {
    for (const t of model.tracks.slice(0, TEMPO_SONGS)) {
      const key = songKey(t.title, t.artist);
      if (key in enrich.bpm) continue;
      try {
        const hit = await findPreview(t);
        if (hit?.deezerId) {
          await sleep(DEEZER_GAP_MS);
          const track = await deezer.getTrack(hit.deezerId);
          enrich.bpm[key] = Math.round(Number(track?.bpm) || 0);
        } else {
          enrich.bpm[key] = 0;
        }
      } catch {
        enrich.bpm[key] = 0;
      }
      await sleep(DEEZER_GAP_MS);
    }
    enrich.bpmStatus = "done";
    notify("tempo");
  }

  if (enrich.releasesStatus !== "done") {
    const year = String(model.year);
    const today = new Date(store.windowInfo.endTs * 1000).toISOString().slice(0, 10);
    const played = new Set(model.albums.map((a) => `${matchKey(a.title)}::${matchKey(a.artist)}`));
    const items = [];
    let checked = 0;
    for (const artist of model.artists.slice(0, RELEASE_ARTISTS)) {
      try {
        const res = await deezer.search("artist", artist.name, 5);
        const match = (res?.data || []).find((a) => matchKey(a?.name) === matchKey(artist.name));
        await sleep(DEEZER_GAP_MS);
        if (!match) continue;
        const albums = await deezer.getArtistAlbums(match.id, 100);
        checked += 1;
        const seen = new Set();
        for (const al of albums?.data || []) {
          const date = String(al?.release_date || "");
          if (!date.startsWith(year) || date > today) continue;
          const key = matchKey(al.title);
          if (seen.has(key)) continue;
          seen.add(key);
          const item = releaseItem(al, artist, model.year);
          items.push({ ...item, played: played.has(`${key}::${matchKey(artist.name)}`) });
        }
      } catch {
        // One artist failing doesn't stop the rest.
      }
      await sleep(DEEZER_GAP_MS);
    }
    items.sort((a, b) => b.date.localeCompare(a.date) || a.artist.localeCompare(b.artist));
    enrich.releases = { items: items.slice(0, 40), checked, of: Math.min(RELEASE_ARTISTS, model.artists.length) };
    enrich.releasesStatus = "done";
    notify("releases");
  }
}

/** Past reports and last year's top artists: Rewind and the "new artist" check. */
async function historySteps(store, enrich, username, notify) {
  const year = store.model.year;
  const lastYearArtists = [];
  let pagesFailed = false;
  for (let page = 0; page < LAST_YEAR_ARTIST_PAGES; page++) {
    try {
      const res = await listenbrainz.getUserStatsArtists(username, { range: "year", count: STATS_PAGE, offset: page * STATS_PAGE });
      const { items } = extractStatsArtists(res);
      lastYearArtists.push(...items);
      if (items.length < STATS_PAGE) break;
    } catch (err) {
      if (err?.status !== 404) pagesFailed = true;
      break;
    }
  }

  const reportArtists = [];
  let reportsFailed = false;
  for (let y = year - 2; y >= FIRST_REPORT_YEAR; y--) {
    if (enrich.reports[y] !== undefined) continue;
    try {
      const r = extractYearReport(await listenbrainz.getYearInMusic(username, y), y);
      enrich.reports[y] = r.hasData ? slimReport(r) : null;
      reportArtists.push(...r.artists);
    } catch (err) {
      if (err?.status === 404) enrich.reports[y] = null;
      else reportsFailed = true;
    }
    notify("reports");
  }
  enrich.reportsStatus = reportsFailed ? "failed" : "done";

  // Keep what earlier visits learned: cached reports aren't fetched again.
  const before = enrich.history || { names: [], mbids: [] };
  const known = knownArtists(
    before.names.map((name) => ({ name })),
    before.mbids.map((mbid) => ({ mbid })),
    lastYearArtists,
    reportArtists,
    enrich.prevArtists || []
  );
  const yearsWithData = Object.entries(enrich.reports).filter(([, r]) => r).map(([y]) => Number(y));
  enrich.history = {
    ...known,
    lastYearArtists: Math.max(lastYearArtists.length, before.lastYearArtists || 0),
    reportYears: yearsWithData.sort((a, b) => a - b),
  };
  enrich.historyStatus = !known.names.length && !known.mbids.length ? "none" : pagesFailed ? "partial" : "done";
  delete enrich.prevArtists;
  notify("history");
}

/**
 * Run the lookups in story order, calling onUpdate after each step so slides
 * can fill in. Safe to call again: finished steps are skipped.
 * @param {{model: any, enrich?: any, windowInfo: any}} store
 * @param {{username: string, onUpdate?: (step: string) => void, getPlayed?: () => Promise<{has: (s: any) => boolean, exact: boolean} | null>}} opts
 */
export async function enrichYear(store, { username, onUpdate, getPlayed }) {
  const enrich = store.enrich && store.enrich.v === ENRICH_VERSION ? store.enrich : emptyEnrichment();
  store.enrich = enrich;
  const model = store.model;
  const recordings = model?.recordings || [];
  const metadata = metadataFor(username);
  const notify = (step) => {
    try {
      onUpdate?.(step);
    } catch (err) {
      console.error(err);
    }
  };

  // Deezer has its own limits, so its steps run beside ListenBrainz's.
  const deezerDone = deezerSteps(store, enrich, notify).catch((err) => console.error("Deezer lookups failed:", err));

  // Tags live in memory only, so an unfinished lookup from an earlier visit
  // starts again from the top rather than scoring genres on a partial set.
  if (enrich.metaStatus !== "done" && !Object.keys(metadata).length) enrich.lookedUp = 0;

  // 1. The first metadata batch covers the most played songs, enough for a
  //    first Ear Age and genre sampler.
  if (enrich.metaStatus !== "done" && enrich.lookedUp === 0 && recordings.length) {
    try {
      await lookUpMetadataBatch(enrich, recordings, metadata);
      refreshDerived(enrich, recordings, metadata);
      enrich.metaStatus = enrich.lookedUp >= recordings.length ? "done" : "partial";
    } catch {
      enrich.metaStatus = "failed";
    }
    notify("metadata");
  } else if (!recordings.length) {
    enrich.metaStatus = "done";
  }

  // 2. Last year's ListenBrainz report: the Ear Age guess, "carried over" tags,
  //    Rewind and the "new artist" check.
  if (enrich.prevStatus === "pending" || enrich.prevStatus === "failed") {
    const y = model.year - 1;
    try {
      const r = extractYearReport(await listenbrainz.getYearInMusic(username, y), y);
      enrich.prev = { year: y, releaseYears: r.releaseYears, topRecordings: r.topRecordings };
      enrich.reports[y] = r.hasData ? slimReport(r) : null;
      enrich.prevArtists = r.artists;
      enrich.prevStatus = r.hasData ? "ok" : "none";
    } catch (err) {
      enrich.prevStatus = err?.status === 404 ? "none" : "failed";
      if (err?.status === 404) enrich.reports[y] = null;
    }
    notify("previous");
  }

  // 3. Last year's top artists and the older reports: new artists and Rewind.
  if (enrich.historyStatus !== "done" && enrich.historyStatus !== "none") {
    await historySteps(store, enrich, username, notify);
  }

  // 4. Listener Type inputs: how many people play your top songs, and loved songs.
  if (enrich.popStatus !== "done") {
    try {
      const mbids = recordings.slice(0, POPULARITY_SONGS).map((r) => r.mbid);
      enrich.popularity = extractPopularity(await listenbrainz.getRecordingPopularity(mbids));
      enrich.popStatus = "done";
    } catch {
      enrich.popStatus = "failed";
    }
    notify("popularity");
  }
  if (enrich.lovedStatus !== "done") {
    try {
      const res = await listenbrainz.getUserFeedback(username, { score: 1, count: 1000 });
      const list = Array.isArray(res?.feedback) ? res.feedback : [];
      enrich.loved = {
        mbids: Array.from(new Set(list.map((f) => f?.recording_mbid).filter(Boolean))),
        total: Number(res?.total_count) || list.length,
      };
      enrich.lovedStatus = "done";
    } catch (err) {
      enrich.loved = { mbids: [], total: 0 };
      enrich.lovedStatus = err?.status === 404 ? "done" : "failed";
    }
    notify("loved");
  }

  // 5. The rest of the metadata, 50 songs at a time.
  if (enrich.metaStatus === "partial" || (enrich.metaStatus === "failed" && enrich.lookedUp < recordings.length)) {
    try {
      let more = true;
      while (more) {
        more = await lookUpMetadataBatch(enrich, recordings, metadata);
        refreshDerived(enrich, recordings, metadata);
        notify("metadata");
      }
      enrich.metaStatus = "done";
    } catch {
      enrich.metaStatus = "failed";
    }
    notify("metadata");
  }

  // 6. Fan rank for the top 5 artists, from ListenBrainz's own stats. Those
  //    stats are computed on ListenBrainz's schedule, so the date is shown.
  if (enrich.fanStatus !== "done") {
    const artists = (model.artists || []).slice(0, FAN_RANK_ARTISTS).filter((a) => a.mbid);
    let failed = false;
    for (const artist of artists) {
      if (enrich.fanRanks[artist.mbid]) continue;
      try {
        const res = await listenbrainz.getArtistListeners(artist.mbid);
        enrich.fanRanks[artist.mbid] = extractFanRank(res, username);
      } catch (err) {
        if (err?.status === 404) enrich.fanRanks[artist.mbid] = { rank: null, of: 0, plays: 0, lastUpdated: null };
        else failed = true;
      }
      notify("fans");
    }
    enrich.fanStatus = failed ? "failed" : "done";
    notify("fans");
  }

  // 7. Taste Twin, music buddies and missed songs.
  if (enrich.socialStatus !== "done" && enrich.socialStatus !== "none") {
    try {
      const similar = extractSimilarUsers(await listenbrainz.getSimilarUsers(username)).slice(0, 10);
      if (!similar.length) {
        enrich.social = { similar: [], twin: null, missed: [], lastUpdated: null, playedExact: true };
        enrich.socialStatus = "none";
      } else {
        const played = (await getPlayed?.()) || null;
        const buddies = [];
        let twinArtists = [];
        let lastUpdated = null;
        for (const [i, buddy] of similar.slice(0, BUDDIES).entries()) {
          try {
            const recs = extractStatsRecordings(await listenbrainz.getUserStatsRecordings(buddy.name, { range: "this_year", count: STATS_PAGE }));
            buddies.push({ name: buddy.name, songs: recs.items });
            lastUpdated = Math.max(lastUpdated || 0, recs.lastUpdated || 0) || null;
          } catch {
            buddies.push({ name: buddy.name, songs: [] });
          }
          if (i === 0) {
            try {
              twinArtists = extractStatsArtists(await listenbrainz.getUserStatsArtists(buddy.name, { range: "this_year", count: STATS_PAGE })).items;
            } catch {
              twinArtists = [];
            }
          }
        }
        const check = played || { has: () => false, exact: false };
        const twin = tasteTwin(similar[0], model.artists, twinArtists, buddies[0]?.songs || [], check);
        enrich.social = {
          similar,
          twin,
          missed: missedSongs(buddies, check, 10),
          lastUpdated,
          playedExact: Boolean(played?.exact),
        };
        enrich.socialStatus = "done";
      }
    } catch (err) {
      enrich.socialStatus = err?.status === 404 ? "none" : "failed";
    }
    notify("social");
  }

  await deezerDone;
  return enrich;
}
