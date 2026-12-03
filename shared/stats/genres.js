// Genres and the kids' music filter, scored from ListenBrainz recording
// metadata (tags on the recording, its release group and its artists).

const SOURCE_WEIGHTS = [
  ["recording", 1.5],
  ["release_group", 1.2],
  ["artist", 1.0],
];

/** Tags read per source for each recording, most-voted first. */
const TAGS_PER_SOURCE = 6;

export function normalizeTagKey(tag) {
  return String(tag || "")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const UPPER_WORDS = new Set(["r&b", "edm", "mpb", "uk", "k", "j", "idm", "ebm", "dnb", "us"]);

export function formatGenreLabel(tag) {
  return String(tag || "")
    .trim()
    .split(/(\s+|-)/)
    .map((part) => {
      if (!part || /^[\s-]+$/.test(part)) return part;
      const lower = part.toLowerCase();
      if (UPPER_WORDS.has(lower)) return lower.toUpperCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join("");
}

function usableTag(key) {
  return key && key.length >= 2 && key.length <= 26 && !/^\d+$/.test(key);
}

const KIDS_TAGS = new Set([
  "childrens music",
  "childrens",
  "children",
  "childrens songs",
  "kids",
  "kids music",
  "family music",
  "lullaby",
  "lullabies",
  "nursery rhyme",
  "nursery rhymes",
]);

/** True for tags that mark children's or family music, such as "children's music" or "lullaby". */
export function isKidsTag(tag) {
  return KIDS_TAGS.has(normalizeTagKey(tag).replace(/'/g, ""));
}

function sortedTags(list) {
  return (Array.isArray(list) ? list : [])
    .filter((entry) => entry && entry.tag)
    .slice()
    .sort((a, b) => Number(b.count || 0) - Number(a.count || 0));
}

/**
 * Weighted genres for a set of recordings.
 * @param {{mbid: string, plays: number, title?: string, artist?: string}[]} recordings most played first
 * @param {Record<string, any>} metadata ListenBrainz recording metadata by MBID
 * @param {{officialOnly?: boolean, limit?: number}} [opts]
 */
export function scoreGenres(recordings, metadata, { officialOnly = true, limit = 5 } = {}) {
  /** @type {Map<string, {key: string, name: string, weight: number, plays: number, topRecording: any}>} */
  const genres = new Map();
  for (const rec of recordings || []) {
    const tagBlock = metadata?.[rec.mbid]?.tag;
    if (!tagBlock) continue;
    const seen = new Set();
    for (const [source, mult] of SOURCE_WEIGHTS) {
      const list = sortedTags(tagBlock[source]).filter((entry) => !officialOnly || entry.genre_mbid);
      for (const entry of list.slice(0, TAGS_PER_SOURCE)) {
        const key = normalizeTagKey(entry.tag);
        if (!usableTag(key)) continue;
        const votes = Math.max(1, Number(entry.count || 1));
        let g = genres.get(key);
        if (!g) {
          g = { key, name: formatGenreLabel(entry.tag), weight: 0, plays: 0, topRecording: null };
          genres.set(key, g);
        }
        g.weight += Number(rec.plays) * Number(mult) * Math.log1p(votes);
        if (!seen.has(key)) {
          seen.add(key);
          g.plays += rec.plays;
          if (!g.topRecording || rec.plays > g.topRecording.plays) {
            g.topRecording = { mbid: rec.mbid, plays: rec.plays, title: rec.title || "", artist: rec.artist || "" };
          }
        }
      }
    }
  }
  const sorted = Array.from(genres.values())
    .sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name))
    .slice(0, limit);
  return withPercents(sorted);
}

/**
 * Whole-number percentages that add up to 100, largest remainders first.
 * @template {{weight: number}} T
 * @param {T[]} items
 * @returns {(T & {pct: number})[]}
 */
export function withPercents(items) {
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  if (!total) return items.map((item) => ({ ...item, pct: 0 }));
  const raw = items.map((item) => {
    const exact = (item.weight / total) * 100;
    return { item, exact, pct: Math.floor(exact) };
  });
  let remainder = 100 - raw.reduce((sum, r) => sum + r.pct, 0);
  raw
    .slice()
    .sort((a, b) => b.exact - b.pct - (a.exact - a.pct))
    .forEach((r) => {
      if (remainder > 0) {
        r.pct += 1;
        remainder -= 1;
      }
    });
  return raw.map((r) => ({ ...r.item, pct: Math.max(1, r.pct) }));
}

/**
 * Recordings and artists tagged as children's or family music.
 * A recording counts when its own or its release group's tags say so. An
 * artist counts when a kids tag is among its 3 most-voted tags, so one stray
 * vote doesn't hide a whole artist.
 * @param {Record<string, any>} metadata ListenBrainz recording metadata by MBID
 */
export function kidsFlags(metadata) {
  const recordings = new Set();
  const artists = new Set();
  for (const [mbid, meta] of Object.entries(metadata || {})) {
    const tagBlock = meta?.tag || {};
    if ([...sortedTags(tagBlock.recording), ...sortedTags(tagBlock.release_group)].some((e) => isKidsTag(e.tag))) {
      recordings.add(mbid);
    }
    const artistTags = new Map();
    const firstArtist = meta?.artist?.artists?.[0]?.artist_mbid || "";
    for (const entry of sortedTags(tagBlock.artist)) {
      const owner = entry.artist_mbid || firstArtist;
      if (!owner) continue;
      if (!artistTags.has(owner)) artistTags.set(owner, []);
      artistTags.get(owner).push(entry);
    }
    for (const [owner, list] of artistTags) {
      if (list.slice(0, 3).some((e) => isKidsTag(e.tag))) {
        artists.add(owner);
        recordings.add(mbid);
      }
    }
  }
  return { recordings, artists };
}

/**
 * How spread out listening is across genres: the top genre's share of all
 * genre weight, and how many genres hold at least 2% of it.
 * @param {{key: string, name: string, weight: number}[]} genres every scored genre (scoreGenres with a high limit)
 */
export function genreSpread(genres) {
  const list = genres || [];
  const total = list.reduce((sum, g) => sum + g.weight, 0);
  if (!total || !list.length) return null;
  return {
    topShare: list[0].weight / total,
    topName: list[0].name,
    count: list.filter((g) => g.weight / total >= 0.02).length,
  };
}

/**
 * Top genres in each 6-hour block of the day.
 * @param {{mbid: string, plays: number, blocks?: number[], title?: string, artist?: string}[]} recordings
 * @param {Record<string, any>} metadata
 * @param {{officialOnly?: boolean, limit?: number}} [opts]
 */
export function scoreGenreClock(recordings, metadata, { officialOnly = true, limit = 3 } = {}) {
  return [0, 1, 2, 3].map((block) => {
    const recs = (recordings || [])
      .map((r) => ({ ...r, plays: r.blocks?.[block] || 0 }))
      .filter((r) => r.plays > 0);
    return {
      block,
      listens: recs.reduce((sum, r) => sum + r.plays, 0),
      genres: scoreGenres(recs, metadata, { officialOnly, limit }),
    };
  });
}
