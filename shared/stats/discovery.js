// New artists and top discoveries. ListenBrainz checks every artist against a
// user's whole history; paging every older listen would take minutes, so we
// check against what ListenBrainz already summarises: last year's top artists
// (up to 1,000) and the top artists in each past Year in Music report.

/** Lowercase, drop brackets, punctuation and accents: for matching names across sources. */
export function matchKey(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s*\([^)]*\)/g, "")
    .replace(/\s*\[[^\]]*\]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** "title::artist" key for a song, for matching across sources. */
export function songKey(title, artist) {
  return `${matchKey(title)}::${matchKey(artist)}`;
}

/**
 * Artists known from before this year, as sorted lists so they cache as JSON.
 * @param {Iterable<{name?: string, mbid?: string}>[]} lists
 */
export function knownArtists(...lists) {
  const names = new Set();
  const mbids = new Set();
  for (const list of lists) {
    for (const a of list || []) {
      const key = matchKey(a?.name);
      if (key) names.add(key);
      if (a?.mbid) mbids.add(a.mbid);
    }
  }
  return { names: Array.from(names).sort(), mbids: Array.from(mbids).sort() };
}

/**
 * A checker for "was this artist played before this year?".
 * @param {{names: string[], mbids: string[]}} known
 */
export function knownChecker(known) {
  const names = new Set(known?.names || []);
  const mbids = new Set(known?.mbids || []);
  return (name, mbid) => Boolean((mbid && mbids.has(mbid)) || names.has(matchKey(name)));
}

/**
 * New artists this year, from the model's compact artist list.
 * @param {any} model Year in Music model
 * @param {{names: string[], mbids: string[]}} known
 */
export function newArtistStats(model, known) {
  const isKnown = knownChecker(known);
  const list = model?.artistList || [];
  let count = 0;
  let plays = 0;
  /** @type {{name: string, mbid: string, plays: number, firstTs: number}[]} */
  const top = [];
  const names = new Set();
  for (const [name, mbid, artistPlays, firstTs] of list) {
    if (isKnown(name, mbid)) continue;
    count += 1;
    plays += artistPlays;
    names.add(matchKey(name));
    if (top.length < 50) top.push({ name, mbid, plays: artistPlays, firstTs });
  }
  const listens = model?.totals?.listens || 0;
  return {
    count,
    checked: list.length,
    total: model?.totals?.artists || list.length,
    complete: model?.artistListComplete !== false,
    share: list.length ? count / list.length : 0,
    listenShare: listens ? plays / listens : 0,
    plays,
    top,
    names,
  };
}

/**
 * Most played songs by artists that are new this year.
 * @param {any} model
 * @param {{names: Set<string>}} stats result of newArtistStats
 * @param {number} [limit]
 */
export function topDiscoveries(model, stats, limit = 10) {
  if (!stats?.names?.size) return [];
  const seen = new Set();
  const out = [];
  const add = (item) => {
    const key = songKey(item.title, item.artist);
    if (seen.has(key) || !stats.names.has(matchKey(item.artist))) return;
    seen.add(key);
    out.push(item);
  };
  for (const t of model?.tracks || []) add(t);
  for (const r of model?.recordings || []) {
    add({ key: `${String(r.title).toLowerCase()}::${String(r.artist).toLowerCase()}`, title: r.title, artist: r.artist, plays: r.plays, recordingMbid: r.mbid });
  }
  return out.sort((a, b) => b.plays - a.plays).slice(0, limit);
}

/**
 * Songs a user played, for "never played this year" checks.
 * @param {Iterable<{title?: string, artist?: string, mbid?: string}>} songs
 */
export function playedIndex(songs) {
  const keys = new Set();
  const mbids = new Set();
  for (const s of songs || []) {
    if (s?.mbid) mbids.add(s.mbid);
    if (s?.title) keys.add(songKey(s.title, s.artist));
  }
  return {
    keys,
    mbids,
    has: (/** @type {{title?: string, artist?: string, mbid?: string}} */ s) =>
      Boolean((s?.mbid && mbids.has(s.mbid)) || keys.has(songKey(s?.title, s?.artist))),
  };
}
