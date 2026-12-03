// Rewind: past years from the user's ListenBrainz Year in Music reports, and
// one line on what changed most across them.

import { earAge } from "./ear-age.js";
import { formatGenreLabel } from "./genres.js";

const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);

/**
 * The parts of a ListenBrainz Year in Music report that Rewind and the
 * "new artist" check use. Field names vary a little between years.
 * @param {any} res API response
 * @param {number} year
 */
export function extractYearReport(res, year) {
  const d = res?.payload?.data || res?.payload || {};
  /** @type {Record<string, number>} */
  const releaseYears = {};
  for (const [y, n] of Object.entries(d.most_listened_year || {})) {
    if (/^\d{4}$/.test(y) && Number(n) > 0) releaseYears[y] = Number(n);
  }
  const artists = (Array.isArray(d.top_artists) ? d.top_artists : []).map((a) => ({
    name: String(a?.artist_name || ""),
    mbid: String(a?.artist_mbid || (Array.isArray(a?.artist_mbids) ? a.artist_mbids[0] : "") || ""),
    plays: Number(a?.listen_count || 0),
  }));
  const songs = (Array.isArray(d.top_recordings) ? d.top_recordings : []).map((r) => ({
    mbid: String(r?.recording_mbid || ""),
    title: String(r?.track_name || ""),
    artist: String(r?.artist_name || ""),
    plays: Number(r?.listen_count || 0),
  }));
  const genres = Array.isArray(d.top_genres) ? d.top_genres : [];
  const genre = genres[0]?.genre ? formatGenreLabel(genres[0].genre) : "";
  const listens = num(d.total_listen_count);
  const hasData = Boolean(listens || artists.length || songs.length || Object.keys(releaseYears).length);
  return {
    year,
    hasData,
    listens,
    artistsCount: num(d.total_artists_count),
    newArtists: num(d.total_new_artists_discovered),
    topArtist: artists[0] || null,
    topSong: songs[0] || null,
    topGenre: genre,
    releaseYears,
    ear: Object.keys(releaseYears).length ? earAge(releaseYears, year) : null,
    artists,
    topRecordings: songs.slice(0, 100),
  };
}

/** A report trimmed to what the cache keeps. @param {ReturnType<typeof extractYearReport>} r */
export function slimReport(r) {
  const { artists, topRecordings, ...rest } = r;
  return { ...rest, topArtists: artists.slice(0, 5) };
}

function timesText(r) {
  if (r >= 1.9 && r < 2.15) return "twice as much";
  if (r >= 2.85 && r < 3.15) return "three times as much";
  return `${r.toFixed(1)} times as much`;
}

/**
 * One line on what changed most across the years, with a score so the
 * strongest change wins.
 * @param {{year: number, listens: number | null, ear: {age: number} | null, topArtist: {name: string} | null, topGenre: string}[]} years oldest first, this year last
 */
export function rewindChange(years) {
  const list = (years || []).filter(Boolean);
  if (list.length < 2) return null;
  const now = list[list.length - 1];
  /** @type {{score: number, line: string, kind: string}[]} */
  const options = [];

  const firstEar = list.find((y) => y.ear && y !== now);
  if (firstEar?.ear && now.ear) {
    const diff = now.ear.age - firstEar.ear.age;
    if (Math.abs(diff) >= 4) {
      options.push({
        kind: "ear",
        score: Math.min(1, Math.abs(diff) / 12),
        line: `Your Ear Age went from ${firstEar.ear.age} in ${firstEar.year} to ${now.ear.age} in ${now.year}.`,
      });
    }
  }

  const firstListens = list.find((y) => y.listens && y.listens >= 100 && y !== now);
  if (firstListens && now.listens && now.listens >= 100) {
    const r = now.listens / firstListens.listens;
    if (r >= 1.5) {
      options.push({
        kind: "listens",
        score: Math.min(1, Math.log2(r) / 2),
        line: `You played ${timesText(r)} music as in ${firstListens.year}.`,
      });
    } else if (r <= 0.67) {
      options.push({
        kind: "listens",
        score: Math.min(1, Math.log2(1 / r) / 2),
        line: `You played ${Math.round((1 - r) * 100)}% less music than in ${firstListens.year}.`,
      });
    }
  }

  const tops = list.filter((y) => y.topArtist?.name).map((y) => y.topArtist.name.toLowerCase());
  if (tops.length >= 3) {
    const counts = new Map();
    for (const t of tops) counts.set(t, (counts.get(t) || 0) + 1);
    const [leader, times] = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0];
    if (times >= 3) {
      const name = list.find((y) => y.topArtist?.name.toLowerCase() === leader)?.topArtist?.name || leader;
      options.push({ kind: "artist", score: 0.55 + 0.05 * times, line: `${name} was your number 1 in ${times} of ${tops.length} years.` });
    } else if (counts.size === tops.length) {
      options.push({ kind: "artist", score: 0.5, line: `A different number 1 artist every year: ${tops.length} years, ${tops.length} names.` });
    }
  }

  const firstGenre = list.find((y) => y.topGenre && y !== now);
  if (firstGenre && now.topGenre && firstGenre.topGenre.toLowerCase() !== now.topGenre.toLowerCase()) {
    options.push({
      kind: "genre",
      score: 0.45,
      line: `Your top genre went from ${firstGenre.topGenre} in ${firstGenre.year} to ${now.topGenre} in ${now.year}.`,
    });
  }

  if (!options.length) {
    return { kind: "steady", score: 0, line: `${list.length} years of listening on ListenBrainz, and still going.` };
  }
  return options.sort((a, b) => b.score - a.score)[0];
}
