// Background lookups that add to a year's listens: release years and tags
// from ListenBrainz recording metadata, last year's ListenBrainz Year in Music
// report, and fan rank among an artist's top listeners. Every step is
// optional: stories that need one are skipped if it never arrives.

import { listenbrainz } from "../shared/api.js";
import { releaseYearOf } from "../shared/stats/ear-age.js";
import { scoreGenres, kidsFlags } from "../shared/stats/genres.js";
import { normalizeMatch } from "./util.js";

export const ENRICH_VERSION = 1;
const METADATA_BATCH = 50;
const FAN_RANK_ARTISTS = 5;

/** Metadata blocks kept in memory only; the cache keeps derived results. */
const memoryMetadata = new Map();

export function emptyEnrichment() {
  return {
    v: ENRICH_VERSION,
    years: {},
    lookedUp: 0,
    genres: { official: [], all: [], officialNoKids: [], allNoKids: [] },
    kids: { recordings: [], artists: [] },
    metaStatus: "pending",
    prev: null,
    prevStatus: "pending",
    fanRanks: {},
    fanStatus: "pending",
  };
}

function metadataFor(username) {
  const key = username.toLowerCase();
  if (!memoryMetadata.has(key)) memoryMetadata.set(key, {});
  return memoryMetadata.get(key);
}

/** Recordings left after the kids' music filter. */
export function withoutKids(recordings, kids) {
  const recs = new Set(kids?.recordings || []);
  const artists = new Set(kids?.artists || []);
  return (recordings || []).filter((r) => !recs.has(r.mbid) && !(r.artistMbid && artists.has(r.artistMbid)));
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
  }
  enrich.lookedUp += batch.length;
  return enrich.lookedUp < recordings.length;
}

/** The parts of a past ListenBrainz Year in Music report that we use. */
export function extractPreviousYear(res, year) {
  const d = res?.payload?.data || res?.payload || {};
  const counts = {};
  for (const [y, n] of Object.entries(d.most_listened_year || {})) {
    if (/^\d{4}$/.test(y) && Number(n) > 0) counts[y] = Number(n);
  }
  const top = (d.top_recordings || []).slice(0, 100).map((r) => ({
    mbid: r.recording_mbid || "",
    title: r.track_name || "",
    artist: r.artist_name || "",
    plays: Number(r.listen_count || 0),
  }));
  return { year, releaseYears: counts, topRecordings: top };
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

/**
 * Run the lookups in story order, calling onUpdate after each step so slides
 * can fill in. Safe to call again: finished steps are skipped.
 * @param {{model: any, enrich?: any}} store
 * @param {{username: string, onUpdate?: (step: string) => void}} opts
 */
export async function enrichYear(store, { username, onUpdate }) {
  const enrich = store.enrich && store.enrich.v === ENRICH_VERSION ? store.enrich : emptyEnrichment();
  store.enrich = enrich;
  const recordings = store.model?.recordings || [];
  const metadata = metadataFor(username);
  const notify = (step) => {
    try {
      onUpdate?.(step);
    } catch (err) {
      console.error(err);
    }
  };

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

  // 2. Last year's ListenBrainz report: the Ear Age guess and "carried over" tags.
  if (enrich.prevStatus === "pending" || enrich.prevStatus === "failed") {
    try {
      const res = await listenbrainz.getYearInMusic(username, store.model.year - 1);
      const prev = extractPreviousYear(res, store.model.year - 1);
      enrich.prev = prev;
      enrich.prevStatus = Object.keys(prev.releaseYears).length || prev.topRecordings.length ? "ok" : "none";
    } catch (err) {
      enrich.prevStatus = err?.status === 404 ? "none" : "failed";
    }
    notify("previous");
  }

  // 3. The rest of the metadata, 50 songs at a time.
  if (enrich.metaStatus === "partial" || (enrich.metaStatus === "failed" && enrich.lookedUp < recordings.length)) {
    try {
      // Tags for songs looked up on an earlier visit aren't kept, so genres
      // are rebuilt from what this visit has fetched.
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

  // 4. Fan rank for the top 5 artists, from ListenBrainz's own stats. Those
  //    stats are computed on ListenBrainz's schedule, so the date is shown.
  if (enrich.fanStatus !== "done") {
    const artists = (store.model.artists || []).slice(0, FAN_RANK_ARTISTS).filter((a) => a.mbid);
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

  return enrich;
}
