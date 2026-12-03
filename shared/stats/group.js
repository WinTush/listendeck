// Group Recap: 2 to 6 ListenBrainz users side by side. Everything here is
// built from ListenBrainz's own stats for each person (top artists, top
// songs, listening activity, hours of the day and release years), not from
// their listens, so a group loads in seconds. ListenBrainz refreshes those
// stats on its own schedule, so each member carries the date of theirs.

import { earAge } from "./ear-age.js";

export const GROUP_MIN = 2;
export const GROUP_MAX = 6;
/** Hours (UTC, as ListenBrainz counts them) that make a night owl or an early bird. */
export const NIGHT_HOURS = [0, 1, 2, 3, 4, 5];
export const MORNING_HOURS = [5, 6, 7, 8];

const NAME_RE = /^[A-Za-z0-9_.\-]{1,64}$/;

/**
 * "a, b c" → ["a", "b", "c"]: trimmed, valid, without duplicates (any case), at most GROUP_MAX.
 * @param {string} text
 */
export function parseGroupNames(text) {
  const seen = new Set();
  /** @type {string[]} */
  const names = [];
  /** @type {string[]} */
  const invalid = [];
  for (const raw of String(text || "").split(/[\s,;]+/)) {
    const name = raw.replace(/^@/, "").trim();
    if (!name) continue;
    if (!NAME_RE.test(name)) {
      invalid.push(name);
      continue;
    }
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  return { names: names.slice(0, GROUP_MAX), extra: Math.max(0, names.length - GROUP_MAX), invalid };
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/**
 * One member's numbers from the five ListenBrainz responses (any may be null).
 * @param {string} name
 * @param {{artists?: any, recordings?: any, activity?: any, daily?: any, era?: any}} res
 * @param {number} year
 */
export function extractMember(name, res, year) {
  const a = res.artists?.payload;
  const artists = Array.isArray(a?.artists)
    ? a.artists
        .map((x) => ({ name: String(x?.artist_name || "").trim(), mbid: x?.artist_mbid || "", plays: num(x?.listen_count) }))
        .filter((x) => x.name && x.plays > 0)
    : [];
  const r = res.recordings?.payload;
  const songs = Array.isArray(r?.recordings)
    ? r.recordings
        .map((x) => ({ title: String(x?.track_name || "").trim(), artist: String(x?.artist_name || "").trim(), plays: num(x?.listen_count) }))
        .filter((x) => x.title && x.plays > 0)
    : [];

  // Listening activity for this_year also carries last year's periods.
  const from = Date.UTC(year, 0, 1) / 1000;
  const to = Date.UTC(year + 1, 0, 1) / 1000;
  const periods = Array.isArray(res.activity?.payload?.listening_activity) ? res.activity.payload.listening_activity : [];
  const inYear = periods.filter((p) => num(p?.from_ts) >= from && num(p?.from_ts) < to);
  const listens = inYear.length ? inYear.reduce((s, p) => s + num(p?.listen_count), 0) : null;

  const hours = new Array(24).fill(0);
  const days = res.daily?.payload?.daily_activity;
  if (days && typeof days === "object") {
    for (const list of Object.values(days)) {
      if (!Array.isArray(list)) continue;
      for (const h of list) {
        const hour = num(h?.hour);
        if (hour >= 0 && hour < 24) hours[hour] += num(h?.listen_count);
      }
    }
  }
  const hourTotal = hours.reduce((s, n) => s + n, 0);
  const shareOf = (list) => (hourTotal ? list.reduce((s, h) => s + hours[h], 0) / hourTotal : null);

  /** @type {Record<number, number>} */
  const eraCounts = {};
  const era = res.era?.payload?.era_activity;
  if (Array.isArray(era)) for (const e of era) if (num(e?.year) > 1800) eraCounts[num(e.year)] = (eraCounts[num(e.year)] || 0) + num(e?.listen_count);
  const ear = earAge(eraCounts, year);

  const top5 = artists.slice(0, 5).reduce((s, x) => s + x.plays, 0);
  const updated = [a, r, res.activity?.payload, res.daily?.payload, res.era?.payload]
    .map((p) => num(p?.last_updated))
    .filter((t) => t > 0);
  const hasAny = artists.length > 0 || listens !== null || hourTotal > 0;
  return {
    name,
    status: hasAny ? "ok" : "no_stats",
    listens,
    artists: artists.slice(0, 100),
    totalArtists: a?.total_artist_count != null ? num(a.total_artist_count) : null,
    topSong: songs[0] || null,
    songs: songs.slice(0, 10),
    nightShare: shareOf(NIGHT_HOURS),
    morningShare: shareOf(MORNING_HOURS),
    top5Share: listens && top5 ? Math.min(1, top5 / listens) : null,
    earAge: ear ? ear.age : null,
    earFrom: ear ? ear.from : null,
    earTo: ear ? ear.to : null,
    lastUpdated: updated.length ? Math.min(...updated) : 0,
  };
}

/** @typedef {ReturnType<typeof extractMember>} Member */

const BADGES = [
  { id: "listens", name: "Most listens", get: (m) => m.listens, blurb: (v) => `${fmt(v)} listens`, min: 1 },
  { id: "night", name: "Night owl", get: (m) => m.nightShare, blurb: (v) => `${pct(v)} of listens between midnight and 6 am (UTC)`, min: 0.03 },
  { id: "morning", name: "Early bird", get: (m) => m.morningShare, blurb: (v) => `${pct(v)} of listens between 5 and 9 am (UTC)`, min: 0.03 },
  { id: "loyal", name: "Most loyal", get: (m) => m.top5Share, blurb: (v) => `${pct(v)} of listens from their top 5 artists`, min: 0.05 },
  { id: "wide", name: "Widest taste", get: (m) => m.totalArtists, blurb: (v) => `${fmt(v)} different artists`, min: 1 },
  { id: "oldest", name: "Oldest ears", get: (m) => m.earAge, blurb: (v) => `Ear Age ${v}`, min: 1 },
  { id: "youngest", name: "Youngest ears", get: (m) => (m.earAge == null ? null : -m.earAge), blurb: (v) => `Ear Age ${-v}`, min: -Infinity },
];

function fmt(n) {
  return Number(n || 0).toLocaleString("en-US");
}

function pct(x) {
  return `${Math.round((x || 0) * 100)}%`;
}

/**
 * Superlatives: each badge goes to whoever leads it, or to everyone tied for
 * the lead. A badge needs at least two people with a number, and isn't
 * handed out when everyone has the same number.
 * @param {Member[]} members
 */
export function groupBadges(members) {
  const out = [];
  for (const b of BADGES) {
    const rows = members
      .filter((m) => m.status === "ok")
      .map((m) => ({ m, v: b.get(m) }))
      .filter((x) => x.v !== null && x.v !== undefined && Number.isFinite(x.v));
    if (rows.length < 2) continue;
    const best = Math.max(...rows.map((x) => x.v));
    if (best < b.min) continue;
    const winners = rows.filter((x) => x.v === best).map((x) => x.m.name);
    if (winners.length === rows.length) continue;
    out.push({ id: b.id, name: b.name, winners, value: best, detail: b.blurb(best) });
  }
  // Oldest and youngest ears can't both go to the same person.
  const oldest = out.find((b) => b.id === "oldest");
  const youngest = out.find((b) => b.id === "youngest");
  if (oldest && youngest && oldest.winners.join() === youngest.winners.join()) out.splice(out.indexOf(youngest), 1);
  return out;
}

const key = (name) => name.toLowerCase();

/**
 * Artists in at least two people's top artists, most shared first.
 * @param {Member[]} members
 */
export function sharedArtists(members, limit = 10) {
  /** @type {Map<string, {name: string, fans: {name: string, plays: number, rank: number}[]}>} */
  const byArtist = new Map();
  for (const m of members) {
    m.artists.forEach((a, rank) => {
      const k = key(a.name);
      const item = byArtist.get(k) || { name: a.name, fans: [] };
      item.fans.push({ name: m.name, plays: a.plays, rank: rank + 1 });
      byArtist.set(k, item);
    });
  }
  return Array.from(byArtist.values())
    .filter((x) => x.fans.length >= 2)
    .map((x) => ({ ...x, plays: x.fans.reduce((s, f) => s + f.plays, 0), fans: x.fans.sort((p, q) => q.plays - p.plays) }))
    .sort((p, q) => q.fans.length - p.fans.length || q.plays - p.plays || p.name.localeCompare(q.name))
    .slice(0, limit);
}

/** A small seeded random, so a group link always asks the same questions. */
function seeded(seedText) {
  let h = 2166136261;
  for (const ch of String(seedText)) {
    h ^= ch.codePointAt(0) || 0;
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Up to six multiple-choice questions whose answers are in the group's data.
 * Every question has exactly one right answer: ties are never asked.
 * @param {Member[]} members
 * @param {string} seed
 */
export function groupQuiz(members, seed = "") {
  const ok = members.filter((m) => m.status === "ok");
  if (ok.length < 2) return [];
  const names = ok.map((m) => m.name);
  /** @type {{id: string, question: string, answer: string, reveal: string}[]} */
  const pool = [];

  const leader = (get) => {
    const rows = ok.map((m) => ({ m, v: get(m) })).filter((x) => x.v !== null && x.v !== undefined && Number.isFinite(x.v));
    if (rows.length < 2) return null;
    rows.sort((p, q) => q.v - p.v);
    return rows[0].v > rows[1].v ? rows[0] : null;
  };

  // Whose number one artist is X? Only when nobody else shares that number one.
  const firsts = ok.filter((m) => m.artists[0]);
  for (const m of firsts) {
    const top = m.artists[0].name;
    if (firsts.filter((o) => key(o.artists[0].name) === key(top)).length > 1) continue;
    pool.push({ id: `first:${m.name}`, question: `Whose number one artist is ${top}?`, answer: m.name, reveal: `${top}, with ${fmt(m.artists[0].plays)} listens.` });
  }
  // Whose top song is X?
  const tops = ok.filter((m) => m.topSong);
  for (const m of tops) {
    const s = m.topSong;
    if (tops.filter((o) => key(o.topSong.title) === key(s.title) && key(o.topSong.artist) === key(s.artist)).length > 1) continue;
    pool.push({ id: `song:${m.name}`, question: `Whose most played song is "${s.title}" by ${s.artist}?`, answer: m.name, reveal: `${fmt(s.plays)} plays.` });
  }
  const night = leader((m) => m.nightShare);
  if (night && night.v > 0) pool.push({ id: "night", question: "Who listened most after midnight?", answer: night.m.name, reveal: `${pct(night.v)} of their listens were between midnight and 6 am (UTC).` });
  const ears = leader((m) => m.earAge);
  if (ears) pool.push({ id: "ears", question: "Who has the oldest ears?", answer: ears.m.name, reveal: `Ear Age ${ears.v}: mostly music from ${ears.m.earFrom} to ${ears.m.earTo}.` });
  const wide = leader((m) => m.totalArtists);
  if (wide) pool.push({ id: "wide", question: "Who listened to the most different artists?", answer: wide.m.name, reveal: `${fmt(wide.v)} artists.` });
  const most = leader((m) => m.listens);
  if (most) pool.push({ id: "listens", question: "Who listened the most this year?", answer: most.m.name, reveal: `${fmt(most.v)} listens.` });
  const shared = sharedArtists(ok, 1)[0];
  if (shared && shared.fans[0].plays > shared.fans[1].plays) {
    pool.push({ id: "shared", question: `Who played ${shared.name} the most?`, answer: shared.fans[0].name, reveal: `${fmt(shared.fans[0].plays)} listens.` });
  }

  const rand = seeded(`${seed}:${names.map(key).sort().join(",")}`);
  // One "whose number one" and one "whose song" at most, so it's not all the same question.
  const firstQ = pool.filter((q) => q.id.startsWith("first:"));
  const songQ = pool.filter((q) => q.id.startsWith("song:"));
  const rest = pool.filter((q) => !q.id.startsWith("first:") && !q.id.startsWith("song:"));
  const pickOne = (list) => (list.length ? [list[Math.floor(rand() * list.length)]] : []);
  const chosen = [...pickOne(firstQ), ...pickOne(songQ), ...rest];
  for (let i = chosen.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [chosen[i], chosen[j]] = [chosen[j], chosen[i]];
  }
  return chosen.slice(0, 6).map((q) => ({ ...q, options: names.slice() }));
}
