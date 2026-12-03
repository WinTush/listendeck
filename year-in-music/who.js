// Derived views for the story and the long page: each combines the year's
// model with the background lookups and says whether it is ready, still
// waiting on a lookup ("pending") or has nothing to show ("skip").

import { earAge, releaseYearCounts, compareEars } from "../shared/stats/ear-age.js";
import { newArtistStats, topDiscoveries, matchKey, songKey } from "../shared/stats/discovery.js";
import { countryStats } from "../shared/stats/countries.js";
import { scoreListenerTypes, pickListenerType, DEEP_CUT_LISTENERS } from "../shared/stats/listener-type.js";
import { scoreScenes, pickScene, weightedMedian } from "../shared/stats/scene.js";
import { rewindChange } from "../shared/stats/rewind.js";
import { whereYouListened } from "../shared/stats/where.js";
import { yearTitle } from "../shared/stats/title.js";
import { withoutKids } from "./enrich.js";

const waiting = (status) => !status || status === "pending";

/** Which cached genre view to read. */
export function variant(ctx) {
  return ctx.hideKids ? "noKids" : "all";
}

/** The recording pool on show, with kids' music left out when asked. */
/**
 * Recordings as songs: one row per title and artist, with the same play count
 * as the top songs list (which merges every recording of a song).
 */
export function asSongs(ctx, recs, limit) {
  const byKey = new Map((ctx.model.tracks || []).map((t) => [t.key, t]));
  const seen = new Set();
  const out = [];
  for (const r of recs) {
    const key = `${String(r.title || "").toLowerCase()}::${String(r.artist || "").toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const track = byKey.get(key);
    out.push(track ? { ...r, plays: track.plays } : r);
    if (out.length >= limit) break;
  }
  return out;
}

export function poolFor(ctx) {
  const recs = ctx.model.recordings || [];
  return ctx.hideKids ? withoutKids(recs, ctx.store.enrich?.kids) : recs;
}

export function earAgeInfo(ctx) {
  const { model, store } = ctx;
  const enrich = store.enrich;
  if (!enrich) return { status: "pending" };
  const recs = poolFor(ctx);
  const { counts, covered } = releaseYearCounts(recs, enrich.years || {});
  const now = covered >= 10 ? earAge(counts, model.year) : null;
  const prevCounts = enrich.prev?.releaseYears || null;
  const prev = prevCounts && Object.keys(prevCounts).length ? earAge(prevCounts, model.year - 1) : null;
  let status = "ready";
  if (!now) status = enrich.metaStatus === "pending" ? "pending" : enrich.metaStatus === "partial" ? "pending" : "skip";
  return {
    status,
    now,
    prev,
    prevPending: enrich.prevStatus === "pending",
    compare: compareEars(now, prev),
    counts,
    covered,
    coverage: model.totals.listens ? covered / model.totals.listens : 0,
    songs: recs.filter((r) => enrich.years?.[r.mbid]).length,
  };
}

export function genresFor(ctx, { officialOnly = true } = {}) {
  const g = ctx.store.enrich?.genres;
  if (!g) return [];
  const pick = (name) => g[ctx.hideKids ? `${name}NoKids` : name] || [];
  const official = pick("official");
  if (officialOnly && official.length) return official;
  return pick("all");
}

/** New artists this year and the most played songs by them. */
export function newArtistsInfo(ctx) {
  const enrich = ctx.store.enrich;
  const status = enrich?.historyStatus;
  if (waiting(status)) return { status: "pending" };
  if (status !== "done" && status !== "partial") return { status: "skip" };
  const stats = newArtistStats(ctx.model, enrich.history);
  return {
    status: "ready",
    stats,
    discoveries: topDiscoveries(ctx.model, stats, 10),
    history: enrich.history,
  };
}

/** Artist countries for the Music Map. */
export function countriesInfo(ctx) {
  const enrich = ctx.store.enrich;
  if (!enrich || waiting(enrich.metaStatus) || enrich.metaStatus === "partial") return { status: "pending" };
  const stats = countryStats(poolFor(ctx), enrich.areas || {});
  if (!stats.countries.length || stats.placedArtists < 3) return { status: "skip", stats };
  return { status: "ready", stats };
}

/** Loved songs that back each Listener Type, for near ties. */
function lovedSupport(ctx, newNames) {
  const enrich = ctx.store.enrich;
  const loved = new Set(enrich.loved?.mbids || []);
  if (!loved.size) return {};
  const top5 = new Set(ctx.model.artists.slice(0, 5).map((a) => matchKey(a.name)));
  const top2 = new Set(ctx.model.artists.slice(0, 2).map((a) => matchKey(a.name)));
  const out = { loyalist: 0, explorer: 0, double: 0, crate: 0 };
  for (const r of poolFor(ctx)) {
    if (!loved.has(r.mbid)) continue;
    const artist = matchKey(r.artist);
    if (top5.has(artist)) out.loyalist += 1;
    if (top2.has(artist)) out.double += 1;
    if (newNames?.has(artist)) out.explorer += 1;
    const users = enrich.popularity?.[r.mbid];
    if (users != null && users < DEEP_CUT_LISTENERS) out.crate += 1;
  }
  return out;
}

/** Listener Type: every score, the winner and what went in. */
export function listenerTypeInfo(ctx) {
  const enrich = ctx.store.enrich;
  if (!enrich) return { status: "pending" };
  const steps = [enrich.metaStatus, enrich.historyStatus, enrich.popStatus, enrich.lovedStatus];
  if (steps.some(waiting) || enrich.metaStatus === "partial") return { status: "pending" };
  const model = ctx.model;
  const listens = model.totals.listens || 0;
  const fresh = newArtistsInfo(ctx);
  const places = countriesInfo(ctx);
  const rated = poolFor(ctx)
    .slice(0, 50)
    .filter((r) => enrich.popularity?.[r.mbid] != null);
  const inputs = {
    top5Share: listens ? model.artists.slice(0, 5).reduce((sum, a) => sum + a.plays, 0) / listens : 0,
    topArtists: model.artists.slice(0, 2).map((a) => ({ name: a.name, share: a.share })),
    newListenShare: fresh.status === "ready" ? fresh.stats.listenShare : null,
    countries: places.stats ? places.stats.countries.length : null,
    placedArtists: places.stats ? places.stats.placedArtists : 0,
    genreSpread: enrich.spread?.[variant(ctx)] || null,
    popularity: rated.length ? { deep: rated.filter((r) => enrich.popularity[r.mbid] < DEEP_CUT_LISTENERS).length, rated: rated.length } : null,
    loved: lovedSupport(ctx, fresh.status === "ready" ? fresh.stats.names : null),
  };
  const scored = scoreListenerTypes(inputs);
  const pick = pickListenerType(scored);
  return { status: pick ? "ready" : "skip", scored, pick, inputs, lovedTotal: enrich.loved?.total || 0 };
}

/** Your Scene: every score, the winner if one clearly wins, and songs that fit it. */
export function sceneInfo(ctx) {
  const enrich = ctx.store.enrich;
  if (!enrich || waiting(enrich.metaStatus) || enrich.metaStatus === "partial" || waiting(enrich.bpmStatus)) return { status: "pending" };
  const model = ctx.model;
  const recs = poolFor(ctx);
  const medianYear = weightedMedian(recs.map((r) => ({ value: enrich.years?.[r.mbid], plays: r.plays })));
  const tempos = model.tracks
    .slice(0, 30)
    .map((t) => ({ value: enrich.bpm?.[songKey(t.title, t.artist)] || 0, plays: t.plays }))
    .filter((t) => t.value > 0);
  const medianBpm = tempos.length >= 5 ? weightedMedian(tempos) : null;
  const inputs = { families: enrich.families?.[variant(ctx)] || {}, hours: model.hours, medianYear, medianBpm, tempoSongs: tempos.length };
  const scored = scoreScenes(inputs);
  const pick = pickScene(scored);
  if (!pick) return { status: "skip", scored, inputs };
  const fits = new Set(Object.entries(pick.families).filter(([, w]) => w >= 0.5).map(([f]) => f));
  return { status: "ready", scored, pick, inputs, songs: asSongs(ctx, recs.filter((r) => fits.has(enrich.recFamily?.[r.mbid])), 3) };
}

/** Top genres for each 6-hour block of the day. */
export function genreClockInfo(ctx) {
  const enrich = ctx.store.enrich;
  const blocks = enrich?.clock?.[variant(ctx)] || [];
  const filled = blocks.filter((b) => b.genres.length);
  if (filled.length >= 2) return { status: "ready", blocks };
  if (!enrich || waiting(enrich.metaStatus) || enrich.metaStatus === "partial") return { status: "pending" };
  return { status: "skip", blocks };
}

/** Top 15 genres for the long page's genre chart. */
export function genreChartInfo(ctx) {
  const chart = ctx.store.enrich?.chart?.[variant(ctx)] || [];
  return { status: chart.length ? "ready" : "pending", chart };
}

/** Past years from ListenBrainz's reports, this year, and what changed most. */
export function rewindInfo(ctx) {
  const enrich = ctx.store.enrich;
  if (!enrich || waiting(enrich.prevStatus) || waiting(enrich.reportsStatus)) return { status: "pending" };
  const past = Object.values(enrich.reports || {})
    .filter(Boolean)
    .sort((a, b) => a.year - b.year);
  if (!past.length) return { status: "skip", past: [] };
  const ear = earAgeInfo(ctx).now;
  const now = {
    year: ctx.model.year,
    listens: ctx.model.totals.listens,
    ear,
    topArtist: ctx.model.artists[0] ? { name: ctx.model.artists[0].name } : null,
    topSong: ctx.model.tracks[0] ? { title: ctx.model.tracks[0].title, artist: ctx.model.tracks[0].artist } : null,
    topGenre: genresFor(ctx)[0]?.name || "",
  };
  return { status: "ready", past, now, change: rewindChange([...past, now]) };
}

/** Taste Twin, music buddies and missed songs. */
export function socialInfo(ctx) {
  const enrich = ctx.store.enrich;
  if (!enrich || waiting(enrich.socialStatus)) return { status: "pending" };
  const s = enrich.social;
  if (!s?.similar?.length || !s.twin) return { status: "skip" };
  return { status: "ready", ...s };
}

/** New releases this year from the top 20 artists. */
export function releasesInfo(ctx) {
  const enrich = ctx.store.enrich;
  if (!enrich || waiting(enrich.releasesStatus)) return { status: "pending" };
  const r = enrich.releases;
  if (!r?.items?.length) return { status: "skip", checked: r?.checked || 0 };
  return { status: "ready", ...r };
}

/** Month-by-month plays for the top artists. */
export function evolutionInfo(ctx, count = 5) {
  const artists = ctx.model.artists.slice(0, count).filter((a) => a.plays > 0);
  if (artists.length < 3) return { status: "skip", artists };
  // Days of data in each month, so that a month that has only just started
  // is compared by plays per day and doesn't show as a sudden drop.
  const days = new Array(12).fill(0);
  const [y, mo, d] = String(ctx.model.dayStart || `${ctx.model.year}-01-01`).split("-").map(Number);
  const length = (ctx.model.daily || []).length || 1;
  for (let i = 0; i < length; i++) {
    const date = new Date(Date.UTC(y, mo - 1, d + i));
    if (date.getUTCFullYear() === ctx.model.year) days[date.getUTCMonth()] += 1;
  }
  let months = 0;
  days.forEach((n, m) => {
    if (n > 0) months = m + 1;
  });
  if (!months) months = new Date(ctx.model.endTs * 1000 - 1).getUTCMonth() + 1;
  const perDay = artists.map((a) => a.months.map((n, m) => (days[m] ? n / days[m] : 0)));
  return { status: "ready", artists, months, days, perDay };
}

/** Music services and players named in the listens. */
export function whereInfo(ctx) {
  const where = whereYouListened(ctx.model);
  return { status: where.lead ? "ready" : "skip", ...where };
}

/** A made-up title for the year from its top genre, busiest time of day and era. */
export function titleInfo(ctx) {
  const enrich = ctx.store.enrich;
  if (!enrich || waiting(enrich.metaStatus) || enrich.metaStatus === "partial") return { status: "pending" };
  const genre = genresFor(ctx)[0]?.name || "";
  const club = ctx.model.club?.id || "";
  const medianYear = weightedMedian(poolFor(ctx).map((r) => ({ value: enrich.years?.[r.mbid], plays: r.plays })));
  const result = yearTitle({ genre, club, medianYear, year: ctx.model.year, seed: ctx.username || "" });
  if (!result) return { status: "skip" };
  return { status: "ready", ...result, facts: { genre, club, medianYear, clubShare: ctx.model.club?.share || 0 } };
}
