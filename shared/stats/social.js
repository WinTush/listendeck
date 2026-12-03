// Taste Twin, music buddies and missed songs, from ListenBrainz's similar
// users and those users' own stats. Similar users are public usernames on
// ListenBrainz, and its own report shows them by name too.

import { matchKey, songKey } from "./discovery.js";

/**
 * Similar users, most similar first. Accepts the similar-users endpoint's
 * list or a Year in Music report's name -> similarity map.
 * @param {any} res
 */
export function extractSimilarUsers(res) {
  const p = res?.payload ?? res;
  /** @type {{name: string, similarity: number}[]} */
  let list = [];
  if (Array.isArray(p)) {
    list = p.map((u) => ({ name: String(u?.user_name || ""), similarity: Number(u?.similarity || 0) }));
  } else if (p && typeof p === "object") {
    list = Object.entries(p).map(([name, sim]) => ({ name, similarity: Number(Array.isArray(sim) ? sim[0] : sim) || 0 }));
  }
  return list.filter((u) => u.name && u.similarity > 0).sort((a, b) => b.similarity - a.similarity || a.name.localeCompare(b.name));
}

/** Top artists from a ListenBrainz user stats response. */
export function extractStatsArtists(res) {
  const p = res?.payload || {};
  return {
    lastUpdated: Number(p.last_updated) || null,
    items: (Array.isArray(p.artists) ? p.artists : []).map((a) => ({
      name: String(a?.artist_name || ""),
      mbid: String(a?.artist_mbid || (Array.isArray(a?.artist_mbids) ? a.artist_mbids[0] : "") || ""),
      plays: Number(a?.listen_count || 0),
    })),
  };
}

/** Top recordings from a ListenBrainz user stats response. */
export function extractStatsRecordings(res) {
  const p = res?.payload || {};
  return {
    lastUpdated: Number(p.last_updated) || null,
    items: (Array.isArray(p.recordings) ? p.recordings : []).map((r) => ({
      title: String(r?.track_name || ""),
      artist: String(r?.artist_name || ""),
      release: String(r?.release_name || ""),
      mbid: String(r?.recording_mbid || ""),
      caaReleaseMbid: String(r?.caa_release_mbid || ""),
      caaId: Number(r?.caa_id || 0),
      plays: Number(r?.listen_count || 0),
    })),
  };
}

/**
 * Your Taste Twin: shared top artists and one of their top songs you never
 * played this year.
 * @param {{name: string, similarity: number}} twin
 * @param {{name: string, mbid?: string, plays: number}[]} yourArtists your top artists this year
 * @param {{name: string, mbid?: string, plays: number}[]} theirArtists
 * @param {{title: string, artist: string, mbid?: string, plays: number}[]} theirSongs
 * @param {{has: (s: any) => boolean}} played
 */
export function tasteTwin(twin, yourArtists, theirArtists, theirSongs, played) {
  const theirs = new Map();
  for (const a of theirArtists || []) {
    if (a.mbid) theirs.set(`m:${a.mbid}`, a);
    theirs.set(`n:${matchKey(a.name)}`, a);
  }
  const shared = [];
  for (const a of yourArtists || []) {
    const match = (a.mbid && theirs.get(`m:${a.mbid}`)) || theirs.get(`n:${matchKey(a.name)}`);
    if (match) shared.push({ name: a.name, yourPlays: a.plays, theirPlays: match.plays });
    if (shared.length >= 3) break;
  }
  const song = (theirSongs || []).find((s) => s.title && !played.has(s)) || null;
  return { name: twin.name, similarity: twin.similarity, shared, song };
}

/**
 * Songs your music buddies played most this year that you never played.
 * Songs more buddies share come first, then the most plays.
 * @param {{name: string, songs: {title: string, artist: string, mbid?: string, plays: number, caaReleaseMbid?: string, caaId?: number, release?: string}[]}[]} buddies
 * @param {{has: (s: any) => boolean}} played
 * @param {number} [limit]
 */
export function missedSongs(buddies, played, limit = 10) {
  const byKey = new Map();
  for (const buddy of buddies || []) {
    for (const s of buddy.songs || []) {
      if (!s.title || played.has(s)) continue;
      const key = songKey(s.title, s.artist);
      let m = byKey.get(key);
      if (!m) {
        m = { ...s, key, plays: 0, buddies: [] };
        byKey.set(key, m);
      }
      m.plays += s.plays;
      if (!m.buddies.includes(buddy.name)) m.buddies.push(buddy.name);
    }
  }
  return Array.from(byKey.values())
    .sort((a, b) => b.buddies.length - a.buddies.length || b.plays - a.plays || a.title.localeCompare(b.title))
    .slice(0, limit);
}
