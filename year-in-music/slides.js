// The Year in Music story, slide by slide. Each builder returns a slide for
// the story player (see story.js): its HTML, the preview it plays, its alt
// text and, where a number needs explaining, its Show the math sheet.

import { artistLeads, formatLocalStamp, MONTH_SHORT } from "../shared/stats/year.js";
import { EAR_AGE_OFFSET, EAR_AGE_WINDOW } from "../shared/stats/ear-age.js";
import { carriedOver } from "./enrich.js";
import { earAgeInfo, genresFor, newArtistsInfo, listenerTypeInfo } from "./who.js";
import {
  genreClockSlide,
  listenerTypeSlide,
  sceneSlide,
  evolutionSlide,
  discoveriesSlide,
  musicMapSlide,
  twinSlide,
  missedSlide,
  releasesSlide,
  rewindSlides,
} from "./slides-who.js";
import { dataNotes, itemMath } from "./math.js";
import { whereSlide, titleSlide } from "./slides-polish.js";
import {
  cleanTitle,
  escapeHtml,
  formatDate,
  formatDay,
  formatLongDate,
  formatNumber,
  formatPercent,
  hoursText,
  monthName,
  plural,
  sparklineSvg,
  truncate,
} from "./util.js";

export { earAgeInfo, genresFor };

const e = escapeHtml;

/**
 * @typedef {object} SlideContext
 * @property {any} store
 * @property {any} model the model on show (kids' music hidden or not)
 * @property {boolean} hideKids
 * @property {string} username
 * @property {ReturnType<import("./covers.js").createCoverBook>} covers
 * @property {{earGuess: string | null, flipped: Set<string>, genre: string | null}} ui
 * @property {() => void} onChange call when slide state changes
 * @property {() => void} showPage
 */

function img(url, cls = "", alt = "") {
  return url
    ? `<img class="${cls}" src="${e(url)}" alt="${e(alt)}" crossorigin="anonymous" draggable="false" />`
    : `<span class="${cls} ys-img-empty" aria-hidden="true"></span>`;
}

function initials(name) {
  return String(name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

function stat(label, value, extra = "") {
  return `<div class="ys-stat ${extra}"><span class="ys-stat-value">${e(value)}</span><span class="ys-stat-label">${e(label)}</span></div>`;
}

/** A slide-sized pseudo item for the first spin, so it gets a cover too. */
function firstSpinItem(model) {
  const f = model.firstSpin;
  if (!f) return null;
  return {
    key: `first:${String(f.title).toLowerCase()}::${String(f.artist).toLowerCase()}`,
    title: f.title,
    artist: f.artist,
    release: f.release,
    caaReleaseMbid: f.caaReleaseMbid,
    caaId: f.caaId,
  };
}

/**
 * Bars for listens per release year, with the Ear Age window highlighted.
 * @param {Record<string, number>} counts
 * @param {any} ear result of earAge
 */
export function releaseYearChart(counts, ear, refYear, { maxBars = 50, className = "" } = {}) {
  const years = Object.keys(counts)
    .map(Number)
    .filter((y) => Number.isFinite(y) && y <= refYear && counts[y] > 0);
  if (!years.length) return "";
  // At least 20 years so a young library still reads as a timeline; at most a century,
  // with anything older folded into the first bar. The Ear Age window is always in range.
  let first = Math.max(Math.min(...years), refYear - 99);
  first = Math.min(first, refYear - 19);
  if (ear) first = Math.min(first, ear.from);
  const span = refYear - first + 1;
  const size = Math.max(1, Math.ceil(span / maxBars));
  const count = Math.ceil(span / size);
  const bars = [];
  for (let i = count - 1; i >= 0; i--) {
    const to = refYear - i * size;
    const from = to - size + 1;
    let n = 0;
    for (let y = from; y <= to; y++) n += counts[y] || 0;
    bars.push({ from, to, n, older: 0 });
  }
  const start = bars[0].from;
  for (const y of years) if (y < start) bars[0].older += counts[y];
  bars[0].n += bars[0].older;
  const max = Math.max(1, ...bars.map((b) => b.n));
  const total = refYear - start + 1;
  const step = total <= 30 ? 5 : total <= 80 ? 10 : 20;
  const labels = [];
  for (let y = Math.ceil(start / step) * step; y <= refYear; y += step) {
    const x = ((y - start + 0.5) / total) * 100;
    if (x > 4 && x < 96) labels.push(`<span style="left:${x.toFixed(2)}%">${y}</span>`);
  }
  const inWindow = (b) => ear && b.to >= ear.from && b.from <= ear.to;
  const barTitle = (b) => `${b.from === b.to ? b.from : `${b.from}–${b.to}`}${b.older ? " and earlier" : ""}: ${formatNumber(b.n)}`;
  return `<div class="ys-years ${className}" role="img" aria-label="${e(
    `Listens by release year, ${start} to ${refYear}${ear ? `. Most listens came from ${ear.from} to ${ear.to}.` : ""}`
  )}">
    <div class="ys-years-bars">
      ${bars
        .map(
          (b) =>
            `<span class="ys-years-bar${inWindow(b) ? " is-window" : ""}" style="height:${Math.max(
              b.n ? 4 : 0,
              Math.round((b.n / max) * 100)
            )}%" title="${e(barTitle(b))}"></span>`
        )
        .join("")}
    </div>
    <div class="ys-years-axis" aria-hidden="true">${labels.join("")}</div>
  </div>`;
}

function earMath(ctx, info) {
  const { now, prev } = info;
  return {
    title: "Ear Age",
    subtitle: now ? `${now.age}, from music released ${now.from}–${now.to}` : "",
    rule: `listendeck's own formula: find the ${EAR_AGE_WINDOW}-year window of release years with the most listens, then take ${ctx.model.year} minus the window's middle year, plus ${EAR_AGE_OFFSET}. People tend to bond hardest with the music of their late teens. The result is kept between 13 and 80.`,
    rows: [
      ["Window", now ? `${now.from}–${now.to} (middle ${now.middle})` : "—"],
      ["Listens in the window", now ? `${formatNumber(now.windowPlays)} (${formatPercent(now.windowShare)} of dated listens)` : "—"],
      ["Most played release year", now ? String(now.peakYear) : "—"],
      ["Songs with a release year", formatNumber(info.songs)],
      ["Listens with a release year", `${formatNumber(info.covered)} (${formatPercent(info.coverage)})`],
      ["Last year's Ear Age", prev ? `${prev.age} (${prev.from}–${prev.to})` : "No 2025 report on ListenBrainz"],
    ],
    notes: [
      "Release years are each song's first release date in MusicBrainz, read through ListenBrainz's metadata for your 500 most played songs. Songs without a MusicBrainz match are left out.",
      `Last year's number uses the release-year counts in your ListenBrainz Year in Music report for ${ctx.model.year - 1}.`,
      ...dataNotes(ctx.store, ctx.model, { hideKids: ctx.hideKids }),
    ],
  };
}

/* ------------------------------------------------------------------ */
/* Slides                                                              */
/* ------------------------------------------------------------------ */

function introSlide(ctx) {
  const { model, username, covers } = ctx;
  const album = model.albums[0];
  const cover = covers.get("album", album);
  const w = ctx.store.windowInfo;
  return {
    id: "intro",
    label: "intro",
    duration: 6000,
    status: "ready",
    version: cover ? "c" : "",
    track: model.tracks[0] ? { title: model.tracks[0].title, artist: model.tracks[0].artist } : null,
    render: () => `
      <div class="ys ys-intro">
        <div class="ys-vinyl" aria-hidden="true">
          <div class="ys-vinyl-grooves"></div>
          <div class="ys-vinyl-label">${cover ? img(cover, "ys-vinyl-img") : `<span>${e(model.year)}</span>`}</div>
        </div>
        <p class="ys-kicker">Year in Music</p>
        <h2 class="ys-mega">${e(model.year)}</h2>
        <p class="ys-handle">@${e(username)}</p>
        <p class="ys-lede">${formatNumber(model.totals.listens)} listens from 1 January to ${e(formatLongDate(w.endTs, w.tz))}. Let's look back.</p>
      </div>`,
    alt: () =>
      `Year in Music ${model.year} for @${username}: ${formatNumber(model.totals.listens)} listens from 1 January to ${formatLongDate(w.endTs, w.tz)}. Made with listendeck.`,
  };
}

function firstSpinSlide(ctx) {
  const { model, covers } = ctx;
  const f = model.firstSpin;
  const item = firstSpinItem(model);
  const cover = covers.get("track", item);
  return {
    id: "first-spin",
    label: "first-spin",
    duration: 8000,
    status: f ? "ready" : "skip",
    version: cover ? "c" : "",
    track: f ? { title: f.title, artist: f.artist } : null,
    render: () => `
      <div class="ys ys-first">
        <p class="ys-kicker">Your first spin of ${e(model.year)}</p>
        <div class="ys-first-stamp">${e(formatLocalStamp(f.local))}</div>
        <div class="ys-cover-wrap">${img(cover, "ys-cover", "")}</div>
        <h2 class="ys-title">${e(truncate(cleanTitle(f.title), 40))}</h2>
        <p class="ys-sub">${e(truncate(f.artist, 48))}</p>
        <p class="ys-lede">The year started here.</p>
      </div>`,
    alt: () => `My first song of ${model.year} was ${f.title} by ${f.artist}, played ${formatLocalStamp(f.local)}.`,
  };
}

function statsSlide(ctx) {
  const { model } = ctx;
  const t = model.totals;
  const busiest = model.busiestWeekday;
  const fresh = newArtistsInfo(ctx);
  return {
    id: "stats",
    label: "stats",
    duration: 8000,
    status: t.listens ? "ready" : "skip",
    version: fresh.status === "ready" ? `new:${fresh.stats.count}` : fresh.status,
    math: () => ({
      title: "Your year in numbers",
      rule: "Counted from every listen between 1 January and today. Albums are release names as your player sent them, per artist.",
      rows: [
        ["Listens", formatNumber(t.listens)],
        ["Minutes", formatNumber(t.minutes)],
        ["Different songs", formatNumber(t.tracks)],
        ["Different albums", formatNumber(t.albums)],
        ["Different artists", formatNumber(t.artists)],
        ["Days with music", `${formatNumber(t.activeDays)} of ${formatNumber(t.elapsedDays)}`],
        ["Busiest weekday", busiest ? `${busiest.name} (${formatNumber(busiest.plays)} listens)` : "—"],
        ["Busiest day", model.busiestDay ? `${formatDay(model.busiestDay.date)} (${formatNumber(model.busiestDay.plays)} listens)` : "—"],
        ["New artists", fresh.status === "ready" ? `${formatNumber(fresh.stats.count)} (${formatPercent(fresh.stats.share)} of artists; see Top discoveries for the rule)` : fresh.status === "pending" ? "Still checking" : "No past ListenBrainz data to check against"],
      ],
      notes: dataNotes(ctx.store, model, { hideKids: ctx.hideKids }),
    }),
    render: () => `
      <div class="ys ys-stats">
        <p class="ys-kicker">Your year in numbers</p>
        <div class="ys-stat-grid">
          ${stat("listens", formatNumber(t.listens), "is-wide")}
          ${stat("hours of music", formatNumber(Math.round(t.minutes / 60)))}
          ${stat("albums", formatNumber(t.albums))}
          ${stat("artists", formatNumber(t.artists))}
          ${
            fresh.status === "ready"
              ? stat("new to you", formatNumber(fresh.stats.count))
              : fresh.status === "pending"
                ? `<div class="ys-stat is-loading"><span class="ys-stat-value">…</span><span class="ys-stat-label">new artists</span></div>`
                : stat("different songs", formatNumber(t.tracks))
          }
          ${stat("busiest weekday", busiest ? busiest.name : "—", "is-wide")}
        </div>
        <p class="ys-lede">Music on ${formatNumber(t.activeDays)} of ${formatNumber(t.elapsedDays)} days so far${
          fresh.status === "ready" ? `, across ${formatNumber(t.tracks)} different songs` : ""
        }.</p>
      </div>`,
    alt: () =>
      `My ${model.year} in numbers: ${formatNumber(t.listens)} listens, ${hoursText(t.minutes)} of music, ${formatNumber(
        t.albums
      )} albums, ${formatNumber(t.artists)} artists, ${formatNumber(t.tracks)} different songs. Busiest weekday: ${busiest ? busiest.name : "none"}.`,
  };
}

function minutesSlide(ctx) {
  const { model } = ctx;
  const t = model.totals;
  const club = model.club;
  const days = Math.round((t.minutes / 1440) * 10) / 10;
  return {
    id: "minutes",
    label: "minutes",
    duration: 8000,
    status: t.listens ? "ready" : "skip",
    math: () => ({
      title: "Minutes and your Listening Club",
      rule: "Minutes add up the length of every listen. Your club is the part of the day with the most listens: Early Bird 5 am to noon, Daytime noon to 6 pm, Sunset 6 pm to 10 pm, Night Owl 10 pm to 5 am, in your time zone.",
      rows: [
        ["Minutes", formatNumber(t.minutes)],
        ["Estimated minutes", formatNumber(t.estimatedMinutes)],
        ["Early Bird listens", formatNumber(model.clubCounts.morning)],
        ["Daytime listens", formatNumber(model.clubCounts.afternoon)],
        ["Sunset listens", formatNumber(model.clubCounts.evening)],
        ["Night Owl listens", formatNumber(model.clubCounts.night)],
      ],
      notes: dataNotes(ctx.store, model, { hideKids: ctx.hideKids }),
    }),
    render: () => `
      <div class="ys ys-minutes">
        <p class="ys-kicker">Time listened</p>
        <div class="ys-ring" aria-hidden="true"><span></span><span></span><span></span></div>
        <h2 class="ys-big">${formatNumber(t.minutes)}</h2>
        <p class="ys-big-unit">minutes of music</p>
        <p class="ys-lede">That's ${hoursText(t.minutes)}, or ${e(days)} days end to end.</p>
        ${
          club
            ? `<div class="ys-club"><span class="ys-club-kicker">Your Listening Club</span><strong>${e(club.name)}</strong><span>${formatPercent(
                club.share
              )} of your listens came between ${e(club.hours)}.</span></div>`
            : ""
        }
      </div>`,
    alt: () =>
      `I listened to ${formatNumber(t.minutes)} minutes of music in ${model.year}${club ? ` and I'm in the ${club.name}: ${formatPercent(club.share)} of my listens came between ${club.hours}` : ""}.`,
  };
}

function earAgeSlide(ctx) {
  const info = earAgeInfo(ctx);
  const { model } = ctx;
  const guessable = info.status === "ready" && info.prev && info.compare;
  const guessed = ctx.ui.earGuess;
  const reveal = !guessable || guessed;
  const now = info.now;
  return {
    id: "ear-age",
    label: "ear-age",
    duration: reveal ? 10000 : 20000,
    status: info.status === "ready" && info.prevPending ? "pending" : info.status,
    version: `${now?.age ?? ""}:${info.prev?.age ?? ""}:${guessed || ""}:${info.songs}`,
    math: now ? () => earMath(ctx, info) : null,
    render: () => {
      if (info.status !== "ready" || info.prevPending) {
        return `<div class="ys ys-pending"><p class="ys-kicker">Your Ear Age</p><div class="ys-spinner" aria-hidden="true"></div><p class="ys-lede">Looking up release years…</p></div>`;
      }
      if (!reveal) {
        return `
          <div class="ys ys-ear ys-ear-guess">
            <p class="ys-kicker">Your Ear Age</p>
            <h2 class="ys-title">Older or younger ears than last year?</h2>
            <p class="ys-lede">Last year your ears were ${e(info.prev.age)}. Make a guess.</p>
            <div class="ys-choice" data-interactive data-no-export>
              <button type="button" class="ys-choice-btn" data-guess="older">Older</button>
              <button type="button" class="ys-choice-btn" data-guess="younger">Younger</button>
            </div>
          </div>`;
      }
      let verdict = "";
      if (guessable && guessed) {
        verdict =
          info.compare === "same"
            ? `Neither: your ears are ${now.age}, same as last year.`
            : guessed === info.compare
              ? `You guessed right: ${info.compare} than last year's ${info.prev.age}.`
              : `Not quite: they're ${info.compare} than last year's ${info.prev.age}.`;
      } else if (info.prev) {
        verdict = `Last year: ${info.prev.age}.`;
      }
      return `
        <div class="ys ys-ear">
          <p class="ys-kicker">Your Ear Age</p>
          <h2 class="ys-mega">${e(now.age)}</h2>
          <p class="ys-lede">Most of your listening came out between <strong>${e(now.from)}</strong> and <strong>${e(now.to)}</strong>.</p>
          ${verdict ? `<p class="ys-verdict">${e(verdict)}</p>` : ""}
          ${releaseYearChart(info.counts, now, model.year, { maxBars: 40 })}
          <p class="ys-foot">From release years of ${formatPercent(info.coverage)} of your listens.</p>
        </div>`;
    },
    mount: (el, api) => {
      el.querySelectorAll("[data-guess]").forEach((btn) =>
        btn.addEventListener("click", () => {
          ctx.ui.earGuess = btn.dataset.guess;
          api.restartTimer();
          ctx.onChange();
        })
      );
    },
    alt: () =>
      now
        ? `My Ear Age for ${model.year} is ${now.age}: most of my listening came from music released between ${now.from} and ${now.to}.${
            info.prev ? ` Last year it was ${info.prev.age}.` : ""
          } A bar chart shows listens by release year.`
        : "",
  };
}

function genreSlide(ctx) {
  const genres = genresFor(ctx);
  const meta = ctx.store.enrich?.metaStatus;
  const status = genres.length ? "ready" : !meta || meta === "pending" || meta === "partial" ? "pending" : "skip";
  const active = ctx.ui.genre;
  return {
    id: "genres",
    label: "genres",
    duration: 14000,
    status,
    version: `${genres.map((g) => `${g.key}${g.pct}`).join(",")}:${active || ""}`,
    math: genres.length
      ? () => ({
          title: "Top genres",
          rule: "Each of your top songs adds its plays to the genres tagged on it in MusicBrainz, read through ListenBrainz. Tags on the song count 1.5×, on its album 1.2× and on its artist 1×, and more votes count a little more. Only tags MusicBrainz lists as genres are used.",
          rows: genres.map((g) => [g.name, `${g.pct}% · most played: ${g.topRecording ? `${g.topRecording.title} (${g.topRecording.plays})` : "—"}`]),
          notes: [
            `Based on ${formatNumber(ctx.store.enrich.lookedUp)} of your most played songs.`,
            ...dataNotes(ctx.store, ctx.model, { hideKids: ctx.hideKids }),
          ],
        })
      : null,
    render: () => {
      if (status !== "ready") {
        return `<div class="ys ys-pending"><p class="ys-kicker">Your top genres</p><div class="ys-spinner" aria-hidden="true"></div><p class="ys-lede">Reading tags…</p></div>`;
      }
      const max = Math.max(...genres.map((g) => g.pct), 1);
      const playing = genres.find((g) => g.key === active);
      return `
        <div class="ys ys-genres">
          <p class="ys-kicker">Your top genres</p>
          <h2 class="ys-title">${e(genres[0].name)} led your year</h2>
          <p class="ys-lede" data-no-export>Tap a genre to hear your most played song in it.</p>
          <div class="ys-genre-list" data-interactive>
            ${genres
              .map(
                (g, i) => `
              <button type="button" class="ys-genre${g.key === active ? " is-playing" : ""}" data-genre="${e(g.key)}" aria-pressed="${g.key === active}">
                <span class="ys-genre-bar" style="width:${Math.round((g.pct / max) * 100)}%"></span>
                <span class="ys-genre-rank">${i + 1}</span>
                <span class="ys-genre-name">${e(g.name)}</span>
                <span class="ys-genre-pct">${g.pct}%</span>
              </button>`
              )
              .join("")}
          </div>
          <p class="ys-now" data-no-export>${
            playing?.topRecording ? `Now playing: ${e(truncate(playing.topRecording.title, 34))} · ${e(truncate(playing.topRecording.artist, 26))}` : ""
          }</p>
        </div>`;
    },
    mount: (el, api) => {
      el.querySelectorAll("[data-genre]").forEach((btn) =>
        btn.addEventListener("click", async () => {
          const g = genres.find((x) => x.key === btn.dataset.genre);
          api.restartTimer();
          if (!g?.topRecording) return;
          if (ctx.ui.genre === g.key && api.player.isPlaying(g.topRecording)) {
            api.player.pause();
            ctx.ui.genre = null;
          } else {
            ctx.ui.genre = g.key;
            if (api.player.state().muted) api.player.setMuted(false);
            api.player.play({ title: g.topRecording.title, artist: g.topRecording.artist });
          }
          ctx.onChange();
        })
      );
    },
    alt: () =>
      `My top genres of ${ctx.model.year}: ${genres.map((g, i) => `${i + 1}. ${g.name} (${g.pct}%)`).join(", ")}.`,
  };
}

function songStorySlide(ctx, i) {
  const { model, covers } = ctx;
  const t = model.tracks[i];
  if (!t) return { id: `song-${i + 1}`, status: "skip", render: () => "" };
  const cover = covers.get("track", t);
  const prev = ctx.store.enrich?.prev;
  const carried = carriedOver(prev, t);
  const tz = ctx.store.windowInfo.tz;
  return {
    id: `song-${i + 1}`,
    label: `song-${i + 1}`,
    duration: 9000,
    status: "ready",
    version: `${cover ? "c" : ""}${carried ? "k" : ""}`,
    track: { title: t.title, artist: t.artist },
    math: () => itemMath("track", t, i + 1, ctx.store, model, { hideKids: ctx.hideKids }),
    render: () => `
      <div class="ys ys-song">
        <p class="ys-kicker">Your #${i + 1} song</p>
        <div class="ys-cover-wrap ys-cover-wrap--song">${img(cover, "ys-cover")}${carried ? `<span class="ys-tag">Carried over from ${model.year - 1}</span>` : ""}</div>
        <h2 class="ys-title">${e(truncate(cleanTitle(t.title), 40))}</h2>
        <p class="ys-sub">${e(truncate(t.artist, 48))}</p>
        <div class="ys-row3">
          ${stat("plays", formatNumber(t.plays))}
          ${stat("minutes", formatNumber(t.minutes))}
          ${stat("first play", formatDate(t.firstTs, tz))}
        </div>
        <div class="ys-spark">
          ${sparklineSvg(t.months, { highlight: t.peakMonth, label: `Plays per month, peaking in ${monthName(t.peakMonth)}` })}
          <div class="ys-spark-axis">${MONTH_SHORT.map((m) => `<span>${m[0]}</span>`).join("")}</div>
        </div>
        <p class="ys-lede">Peaked in ${e(monthName(t.peakMonth))} with ${plural(t.months[t.peakMonth] || 0, "play")}.</p>
      </div>`,
    alt: () =>
      `My number ${i + 1} song of ${model.year}: ${t.title} by ${t.artist}. ${formatNumber(t.plays)} plays, ${formatNumber(
        t.minutes
      )} minutes, first played ${formatDate(t.firstTs, tz)}, peaking in ${monthName(t.peakMonth)}.${carried ? ` Carried over from ${model.year - 1}.` : ""}`,
  };
}

function topListSlide(ctx, kind) {
  const { model, covers } = ctx;
  const list = (kind === "track" ? model.tracks : model.artists).slice(0, 5);
  const coverKind = kind === "track" ? "track" : "artist";
  const coversNow = list.map((it) => covers.get(coverKind, it));
  const name = kind === "track" ? "songs" : "artists";
  return {
    id: `top-${name}`,
    label: `top-${name}`,
    duration: 8000,
    status: list.length ? "ready" : "skip",
    version: coversNow.map((c) => (c ? 1 : 0)).join(""),
    render: () => `
      <div class="ys ys-toplist">
        <p class="ys-kicker">Your top ${name}</p>
        <ol class="ys-toplist-rows ${kind === "track" ? "is-square" : ""}">
          ${list
            .map(
              (it, i) => `
            <li class="ys-toprow${i === 0 ? " is-first" : ""}">
              <span class="ys-toprow-rank">${i + 1}</span>
              ${coversNow[i] ? img(coversNow[i], "ys-toprow-img") : `<span class="ys-toprow-img ys-img-empty">${e(initials(it.name || it.title))}</span>`}
              <span class="ys-toprow-meta">
                <strong>${e(truncate(kind === "track" ? cleanTitle(it.title) : it.name, 30))}</strong>
                <span>${kind === "track" ? `${e(truncate(it.artist, 22))} · ` : ""}${plural(it.plays, "play")}</span>
              </span>
            </li>`
            )
            .join("")}
        </ol>
      </div>`,
    alt: () =>
      `My top ${name} of ${model.year}: ${list
        .map((it, i) => `${i + 1}. ${kind === "track" ? `${it.title} by ${it.artist}` : it.name} (${formatNumber(it.plays)} plays)`)
        .join(", ")}.`,
  };
}

function mosaicSlide(ctx) {
  const { model, covers } = ctx;
  const albums = model.albums.slice(0, 9);
  const urls = albums.map((a) => covers.get("album", a));
  return {
    id: "albums",
    label: "albums",
    duration: 7000,
    status: albums.length ? "ready" : "skip",
    version: urls.map((u) => (u ? 1 : 0)).join(""),
    render: () => `
      <div class="ys ys-mosaic">
        <p class="ys-kicker">Your top albums</p>
        <div class="ys-mosaic-grid">
          ${Array.from({ length: 9 }, (_, i) => {
            const a = albums[i];
            if (!a) return `<span class="ys-mosaic-tile ys-img-empty" aria-hidden="true"></span>`;
            return urls[i]
              ? `<span class="ys-mosaic-tile">${img(urls[i], "")}</span>`
              : `<span class="ys-mosaic-tile ys-img-empty"><span>${e(initials(a.title))}</span></span>`;
          }).join("")}
        </div>
        <h2 class="ys-title">${e(truncate(cleanTitle(albums[0]?.title), 36))}</h2>
        <p class="ys-sub">${e(truncate(albums[0]?.artist, 40))} · your #1 album, ${plural(albums[0]?.plays || 0, "play")}</p>
      </div>`,
    alt: () =>
      `A mosaic of my top albums of ${model.year}. Number one: ${albums[0]?.title} by ${albums[0]?.artist}. Then ${albums
        .slice(1, 5)
        .map((a) => a.title)
        .join(", ")}.`,
  };
}

function shelfSlide(ctx) {
  const { model, covers } = ctx;
  const albums = model.albums.slice(0, 10);
  const urls = albums.map((a) => covers.get("album", a));
  return {
    id: "record-shelf",
    label: "record-shelf",
    duration: 16000,
    status: albums.length >= 2 ? "ready" : "skip",
    version: urls.map((u) => (u ? 1 : 0)).join(""),
    math: () => ({
      title: "Record Shelf",
      rule: "Your top 10 albums by plays. An album is the release name your player sent, together with its artist.",
      rows: albums.map((a, i) => [`#${i + 1} ${a.title}`, `${formatNumber(a.plays)} plays · ${formatNumber(a.minutes)} min`]),
      notes: dataNotes(ctx.store, model, { hideKids: ctx.hideKids }),
    }),
    render: () => `
      <div class="ys ys-shelf">
        <p class="ys-kicker">Record Shelf</p>
        <h2 class="ys-title">Your top 10 albums</h2>
        <p class="ys-lede" data-no-export>Flip through. Tap a record for its numbers.</p>
        <div class="ys-shelf-row" data-interactive>
          ${albums
            .map(
              (a, i) => `
            <button type="button" class="ys-record${ctx.ui.flipped.has(a.key) ? " is-flipped" : ""}" data-record="${e(a.key)}" aria-label="${e(
              `#${i + 1} ${a.title} by ${a.artist}: ${a.plays} plays, ${a.minutes} minutes`
            )}">
              <span class="ys-record-disc" aria-hidden="true"></span>
              <span class="ys-record-inner">
                <span class="ys-record-front">${urls[i] ? img(urls[i], "") : `<span class="ys-img-empty"><span>${e(initials(a.title))}</span></span>`}<span class="ys-record-rank">${i + 1}</span></span>
                <span class="ys-record-back">
                  <span class="ys-record-back-rank">#${i + 1}</span>
                  <strong>${e(truncate(cleanTitle(a.title), 34))}</strong>
                  <span>${e(truncate(a.artist, 30))}</span>
                  <span class="ys-record-nums"><b>${formatNumber(a.plays)}</b> plays<br><b>${formatNumber(a.minutes)}</b> minutes</span>
                </span>
              </span>
            </button>`
            )
            .join("")}
        </div>
      </div>`,
    mount: (el, api) => {
      el.querySelectorAll("[data-record]").forEach((btn) =>
        btn.addEventListener("click", () => {
          const key = btn.dataset.record;
          if (ctx.ui.flipped.has(key)) ctx.ui.flipped.delete(key);
          else ctx.ui.flipped.add(key);
          btn.classList.toggle("is-flipped");
          api.restartTimer();
        })
      );
    },
    alt: () =>
      `My record shelf for ${model.year}, top 10 albums: ${albums.map((a, i) => `${i + 1}. ${a.title} by ${a.artist} (${formatNumber(a.plays)} plays)`).join(", ")}.`,
  };
}

function leadLine(stat, a, rank, tz) {
  switch (stat) {
    case "plays":
      return ["Most plays of your top 5", plural(a.plays, "play")];
    case "minutes":
      return ["Most time of your top 5", hoursText(a.minutes)];
    case "days":
      return ["On more days than any other", plural(a.days, "day")];
    case "streak":
      return ["Longest run of your top 5", `${plural(a.streak.days, "day")} in a row`];
    case "firstPlay":
      return ["First of your top 5 this year", formatDate(a.firstTs, tz)];
    case "topTrackPlays":
      return ["Biggest single song of your top 5", `${truncate(cleanTitle(a.topTrack?.title), 28)}, ${plural(a.topTrack?.plays || 0, "play")}`];
    case "peakMonthPlays":
      return ["Biggest month of your top 5", `${monthName(a.peakMonth)}, ${plural(a.months[a.peakMonth] || 0, "play")}`];
    default:
      return [`Your #${rank} artist`, `${formatPercent(a.share)} of your listens`];
  }
}

function fanLine(fan) {
  if (!fan?.rank) return "";
  const when = fan.lastUpdated ? `, as of ${formatDay(fan.lastUpdated)}` : "";
  return `You're #${fan.rank}${fan.of ? ` of ${fan.of}` : ""} among this artist's top listeners on ListenBrainz${when}.`;
}

function artistSlide(ctx, i, leads) {
  const { model, covers } = ctx;
  const a = model.artists[i];
  if (!a) return { id: `artist-${i + 1}`, status: "skip", render: () => "" };
  const photo = covers.get("artist", a);
  const tz = ctx.store.windowInfo.tz;
  const fan = a.mbid ? ctx.store.enrich?.fanRanks?.[a.mbid] : null;
  const [leadLabel, leadValue] = leadLine(leads[i], a, i + 1, tz);
  const fanText = fanLine(fan);
  return {
    id: `artist-${i + 1}`,
    label: `artist-${i + 1}`,
    duration: 9000,
    status: "ready",
    version: `${photo ? "p" : ""}${fan ? `f${fan.rank}` : ""}`,
    track: a.topTrack ? { title: a.topTrack.title, artist: a.name } : null,
    math: () => {
      const spec = itemMath("artist", a, i + 1, ctx.store, model, { hideKids: ctx.hideKids });
      spec.rows.push(["Top song", a.topTrack ? `${a.topTrack.title} (${a.topTrack.plays} plays)` : "—"]);
      spec.rows.push([
        "Fan rank",
        fan?.rank ? `#${fan.rank} of ${fan.of} top listeners` : a.mbid ? "Not in the top listeners list" : "No MusicBrainz match",
      ]);
      spec.notes.unshift(
        `The card leads with the stat where this artist beats your other top 5.${
          fan?.lastUpdated ? ` Fan rank comes from ListenBrainz's own ${ctx.model.year} stats, last updated ${formatDay(fan.lastUpdated)}.` : ""
        }`
      );
      return spec;
    },
    render: () => `
      <div class="ys ys-artist">
        <p class="ys-kicker">Your #${i + 1} artist</p>
        <div class="ys-artist-photo">${photo ? img(photo, "") : `<span class="ys-img-empty"><span>${e(initials(a.name))}</span></span>`}</div>
        <h2 class="ys-title">${e(truncate(a.name, 32))}</h2>
        <div class="ys-lead"><span>${e(leadLabel)}</span><strong>${e(leadValue)}</strong></div>
        <dl class="ys-facts">
          <div><dt>Minutes</dt><dd>${formatNumber(a.minutes)}</dd></div>
          <div><dt>Plays</dt><dd>${formatNumber(a.plays)}</dd></div>
          <div><dt>Share of year</dt><dd>${formatPercent(a.share, 1)}</dd></div>
          <div><dt>Days listened</dt><dd>${formatNumber(a.days)}</dd></div>
          <div><dt>First play</dt><dd>${e(formatDate(a.firstTs, tz))}</dd></div>
          <div><dt>Longest streak</dt><dd>${plural(a.streak?.days || 0, "day")}</dd></div>
          <div><dt>Peak month</dt><dd>${e(monthName(a.peakMonth, true))}</dd></div>
          <div><dt>Top song plays</dt><dd>${formatNumber(a.topTrack?.plays || 0)}</dd></div>
          <div class="is-wide"><dt>Top song</dt><dd>${e(truncate(cleanTitle(a.topTrack?.title || "—"), 40))}</dd></div>
        </dl>
        ${fanText ? `<p class="ys-fan">${e(fanText)}</p>` : ""}
      </div>`,
    alt: () =>
      `My number ${i + 1} artist of ${model.year}: ${a.name}. ${leadLabel}: ${leadValue}. ${formatNumber(a.minutes)} minutes, ${formatNumber(
        a.plays
      )} plays, ${formatPercent(a.share, 1)} of my year, ${formatNumber(a.days)} days listened, first played ${formatDate(a.firstTs, tz)}, top song ${
        a.topTrack?.title || "none"
      }, longest streak ${a.streak?.days || 0} days, peak month ${monthName(a.peakMonth)}.${fanText ? ` ${fanText}` : ""}`,
  };
}

function obsessionSlide(ctx) {
  const { model, covers } = ctx;
  const o = model.obsession;
  const track = o ? model.tracks.find((t) => t.key === o.key) || { key: o.key, title: o.title, artist: o.artist, release: o.release, caaReleaseMbid: o.caaReleaseMbid, caaId: o.caaId } : null;
  const cover = covers.get("track", track);
  return {
    id: "obsession",
    label: "obsession",
    duration: 8000,
    status: o && o.days >= 2 ? "ready" : "skip",
    version: cover ? "c" : "",
    track: o ? { title: o.title, artist: o.artist } : null,
    math: () => ({
      title: "Obsession",
      subtitle: o ? `${o.title} · ${o.artist}` : "",
      rule: "The song you played on the most days in a row. Ties go to the song with more plays.",
      rows: [
        ["Days in a row", formatNumber(o.days)],
        ["From", formatDay(o.from)],
        ["To", formatDay(o.to)],
        ["Plays this year", formatNumber(o.plays)],
      ],
      notes: dataNotes(ctx.store, model, { hideKids: ctx.hideKids }),
    }),
    render: () => `
      <div class="ys ys-obsession">
        <p class="ys-kicker">Obsession</p>
        <div class="ys-cover-wrap ys-cover-wrap--round">${img(cover, "ys-cover")}</div>
        <h2 class="ys-big">${e(o.days)}</h2>
        <p class="ys-big-unit">days in a row</p>
        <h3 class="ys-title ys-title--sm">${e(truncate(cleanTitle(o.title), 40))}</h3>
        <p class="ys-sub">${e(truncate(o.artist, 44))}</p>
        <p class="ys-lede">From ${e(formatDay(o.from))} to ${e(formatDay(o.to))}, ${plural(o.plays, "play")} in all.</p>
      </div>`,
    alt: () => `My obsession of ${model.year}: ${o.title} by ${o.artist}, played ${o.days} days in a row from ${formatDay(o.from)} to ${formatDay(o.to)}.`,
  };
}

function summarySlide(ctx) {
  const { model, username } = ctx;
  const ear = earAgeInfo(ctx);
  const genre = genresFor(ctx)[0];
  const type = listenerTypeInfo(ctx).pick;
  const t = model.totals;
  return {
    id: "summary",
    label: "summary",
    duration: 15000,
    status: t.listens ? "ready" : "skip",
    version: `${ear.now?.age ?? ""}:${genre?.key ?? ""}:${type?.id ?? ""}`,
    render: () => `
      <div class="ys ys-summary">
        <p class="ys-kicker">@${e(username)} · ${e(model.year)}</p>
        <div class="ys-summary-grid">
          <div class="ys-summary-block">
            <h3>Top artists</h3>
            <ol>${model.artists.slice(0, 5).map((a) => `<li>${e(truncate(a.name, 24))}</li>`).join("")}</ol>
          </div>
          <div class="ys-summary-block">
            <h3>Top songs</h3>
            <ol>${model.tracks.slice(0, 5).map((s) => `<li>${e(truncate(cleanTitle(s.title), 24))}</li>`).join("")}</ol>
          </div>
        </div>
        <div class="ys-summary-stats">
          ${stat("minutes", formatNumber(t.minutes))}
          ${stat("top genre", genre ? genre.name : "—")}
          ${stat("Ear Age", ear.now ? String(ear.now.age) : "—")}
          ${type ? stat("Listener Type", type.name.replace(/^The /, "")) : stat("club", model.club ? model.club.name.replace(" Club", "") : "—")}
        </div>
        <div class="ys-summary-actions" data-interactive data-no-export>
          <button type="button" class="ys-action is-primary" data-act-page>See your full year</button>
          <button type="button" class="ys-action" data-act-replay>Watch again</button>
        </div>
      </div>`,
    mount: (el, api) => {
      el.querySelector("[data-act-page]")?.addEventListener("click", () => ctx.showPage());
      el.querySelector("[data-act-replay]")?.addEventListener("click", () => api.goToId("intro"));
    },
    alt: () =>
      `My Year in Music ${model.year} summary. Top artists: ${model.artists
        .slice(0, 5)
        .map((a) => a.name)
        .join(", ")}. Top songs: ${model.tracks
        .slice(0, 5)
        .map((s) => s.title)
        .join(", ")}. ${formatNumber(t.minutes)} minutes${genre ? `, top genre ${genre.name}` : ""}${ear.now ? `, Ear Age ${ear.now.age}` : ""}${type ? `, Listener Type ${type.name}` : ""}.`,
  };
}

/**
 * Every slide in story order. Covers are requested here so they fill in.
 * @param {SlideContext} ctx
 */
export function buildSlides(ctx) {
  const { model, covers } = ctx;
  covers.ensure("album", model.albums[0]);
  const fs = firstSpinItem(model);
  if (fs) covers.ensure("track", fs);
  model.tracks.slice(0, 5).forEach((t) => covers.ensure("track", t));
  model.artists.slice(0, 5).forEach((a) => covers.ensure("artist", a));
  model.albums.slice(0, 10).forEach((a) => covers.ensure("album", a));
  const o = model.obsession;
  if (o) covers.ensure("track", model.tracks.find((t) => t.key === o.key) || { key: o.key, title: o.title, artist: o.artist, release: o.release, caaReleaseMbid: o.caaReleaseMbid, caaId: o.caaId });

  const leads = artistLeads(model.artists.slice(0, 5));
  return [
    introSlide(ctx),
    firstSpinSlide(ctx),
    statsSlide(ctx),
    minutesSlide(ctx),
    earAgeSlide(ctx),
    genreSlide(ctx),
    genreClockSlide(ctx),
    listenerTypeSlide(ctx),
    sceneSlide(ctx),
    songStorySlide(ctx, 0),
    songStorySlide(ctx, 1),
    songStorySlide(ctx, 2),
    topListSlide(ctx, "track"),
    mosaicSlide(ctx),
    shelfSlide(ctx),
    artistSlide(ctx, 0, leads),
    artistSlide(ctx, 1, leads),
    artistSlide(ctx, 2, leads),
    artistSlide(ctx, 3, leads),
    artistSlide(ctx, 4, leads),
    evolutionSlide(ctx),
    obsessionSlide(ctx),
    discoveriesSlide(ctx),
    musicMapSlide(ctx),
    whereSlide(ctx),
    twinSlide(ctx),
    missedSlide(ctx),
    releasesSlide(ctx),
    ...rewindSlides(ctx),
    titleSlide(ctx),
    summarySlide(ctx),
  ];
}

/**
 * Alt text for the export menu's cards.
 * @param {string} type export type, such as "top_artists"
 */
export function exportAltText(type, view, username, genres) {
  const year = view.year;
  const s = view.stats;
  const list = (items, withArtist) =>
    items
      .slice(0, 5)
      .map((it, i) => `${i + 1}. ${it.title}${withArtist && it.subtitle ? ` by ${it.subtitle}` : ""} (${formatNumber(it.plays)} plays)`)
      .join(", ");
  switch (type) {
    case "top_artists":
      return `My top artists of ${year} on listendeck: ${list(view.artists, false)}.`;
    case "top_songs":
      return `My top songs of ${year} on listendeck: ${list(view.tracks, true)}.`;
    case "top_albums":
      return `My top albums of ${year} on listendeck: ${list(view.albums, true)}.`;
    case "minutes_club":
      return `I listened to ${s.minutes} minutes of music in ${year}: ${formatNumber(s.totalHours)} hours, ${s.listens} listens, about ${s.dailyAvg} a day. My Listening Club: ${s.club}.`;
    case "obsession":
      return `My obsession of ${year}: ${s.obsessionTrack || "—"}${s.obsessionArtist ? ` by ${s.obsessionArtist}` : ""}, played ${s.obsessionDays} days in a row.`;
    case "top_genres":
      return `My top genres of ${year}: ${(genres || []).map((g, i) => `${i + 1}. ${g.name} (${g.pct}%)`).join(", ")}.`;
    default:
      return `Year in Music ${year} for @${username}: ${s.minutes} minutes. Top artists: ${view.artists
        .slice(0, 3)
        .map((a) => a.title)
        .join(", ")}. Top songs: ${view.tracks
        .slice(0, 3)
        .map((t) => t.title)
        .join(", ")}. Top albums: ${view.albums
        .slice(0, 3)
        .map((a) => a.title)
        .join(", ")}${genres?.length ? `. Top genres: ${genres.slice(0, 3).map((g) => g.name).join(", ")}` : ""}.`;
  }
}
