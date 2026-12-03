// The long page's "who you are" sections, in ListenBrainz's report order:
// listening activity, Listener Type and Your Scene, countries, artist
// evolution, genres and genres by hour, discoveries, missed songs, new
// releases, music buddies and Rewind. Each card's receipt opens the same
// Show the math sheet as its story.

import { MONTH_SHORT, HOUR_BLOCKS } from "../shared/stats/year.js";
import {
  listenerTypeInfo,
  sceneInfo,
  countriesInfo,
  evolutionInfo,
  whereInfo,
  titleInfo,
  genreClockInfo,
  genreChartInfo,
  newArtistsInfo,
  socialInfo,
  releasesInfo,
  rewindInfo,
} from "./who.js";
import { listenerTypeArt, sceneArt } from "./art.js";
import { activityCalendarSvg, genreClockSvg } from "./who-charts.js";
import { listJoin } from "./slide-kit.js";
import { titleBecause } from "./slides-polish.js";
import { previewPlayer, previewKey } from "./preview.js";
import { STORY_ICONS } from "./story.js";
import { cleanTitle, escapeHtml as e, formatDay, formatNumber, formatPercent, plural, truncate } from "./util.js";

const PLAY_ICON = `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>`;
const RECEIPT_ICON = STORY_ICONS.receipt.replace(/width="20" height="20"/, 'width="16" height="16"');

function playButton(track, label) {
  return `<button type="button" class="yim-play" data-play-title="${e(track.title)}" data-play-artist="${e(track.artist)}" data-play-key="${e(
    previewKey(track)
  )}" aria-label="${e(`Play a preview of ${label}`)}" aria-pressed="false">${PLAY_ICON}</button>`;
}

function receipt(slideId, label) {
  return `<button type="button" class="yim-receipt" data-math-kind="slide:${e(slideId)}" data-math-index="-1" aria-label="${e(
    `Show the math for ${label}`
  )}" title="Show the math">${RECEIPT_ICON}</button>`;
}

const loading = (what) => `<p class="yim-insight-empty"><span class="yim-mini-spinner" aria-hidden="true"></span>${e(what)}</p>`;
const empty = (what) => `<p class="yim-insight-empty">${e(what)}</p>`;

function card(id, title, body, { wide = false, math = "", mathLabel = "" } = {}) {
  return `<section class="chart-card yim-insight yim-who${wide ? " is-wide" : ""}" id="${id}">
    <div class="yim-card-head"><h2>${e(title)}<span class="logo-dot">.</span></h2>${math ? receipt(math, mathLabel || title) : ""}</div>
    <div class="yim-insight-body">${body}</div>
  </section>`;
}

function songList(songs, meta) {
  return `<ol class="yim-who-songs">${songs
    .map(
      (s, i) => `<li>
        <span class="yim-who-rank">${i + 1}</span>
        <span class="yim-who-main"><strong>${e(truncate(cleanTitle(s.title), 44))}</strong><span>${e(truncate(s.artist, 36))} · ${e(meta(s))}</span></span>
        ${playButton(s, `${s.title} by ${s.artist}`)}
      </li>`
    )
    .join("")}</ol>`;
}

function activityCard(ctx) {
  const m = ctx.model;
  const best = m.busiestDay;
  return card(
    "cardActivity",
    "Listening activity",
    `${activityCalendarSvg(m.daily || [], m.dayStart || `${m.year}-01-01`)}
     <p class="yim-insight-foot">${formatNumber(m.totals.activeDays)} days with music${
       best ? `. Busiest: ${e(formatDay(best.date))}, ${plural(best.plays, "listen")}` : ""
     }${m.longestStreak?.days ? `. Longest run: ${plural(m.longestStreak.days, "day")} in a row` : ""}.</p>`,
    { wide: true }
  );
}

function typeCard(ctx) {
  const info = listenerTypeInfo(ctx);
  const t = info.pick;
  const body =
    info.status === "pending"
      ? loading("Weighing your year…")
      : !t
        ? empty("Not enough data for a Listener Type yet.")
        : `<div class="yim-who-art">${listenerTypeArt(t.id, ctx.username)}</div>
           <p class="yim-who-name">${e(t.name)}</p>
           <p class="yim-who-line">${e(t.line)}</p>
           <p class="yim-insight-foot">${e(t.blurb)}${info.pick.runnerUp ? ` Runner-up: ${e(info.pick.runnerUp.name)}.` : ""}</p>`;
  return card("cardListenerType", "Listener Type", body, { math: t ? "listener-type" : "" });
}

function sceneCard(ctx) {
  const info = sceneInfo(ctx);
  const s = info.pick;
  let body;
  if (info.status === "pending") body = loading("Finding your scene…");
  else if (!s) {
    const [a, b] = info.scored || [];
    body = empty(a && b ? `No clear scene: ${a.name} and ${b.name} came out too close to call.` : "Not enough tags to pick a scene.");
  } else {
    body = `<div class="yim-who-art is-wide">${sceneArt(s.id, ctx.username, s.name)}</div>
      <p class="yim-who-name">${e(s.name)}</p>
      <p class="yim-who-line">${e(s.line)}</p>
      ${info.songs.length ? songList(info.songs, (x) => plural(x.plays, "play")) : ""}`;
  }
  return card("cardScene", "Your Scene", body, { math: s ? "scene" : "" });
}

function countriesCard(ctx) {
  const info = countriesInfo(ctx);
  let body;
  if (info.status === "pending") body = loading("Placing your artists…");
  else if (info.status !== "ready") body = empty("Too few of your artists have a country in MusicBrainz.");
  else {
    const list = info.stats.countries.slice(0, 15);
    const max = Math.max(1, ...list.map((c) => c.plays));
    body = `<p class="yim-who-line">Artists from ${plural(info.stats.countries.length, "country", "countries")}</p>
      <ol class="yim-countries">${list
        .map(
          (c) => `<li>
          <span class="yim-flag" aria-hidden="true">${c.flag}</span>
          <span class="yim-who-main"><strong>${e(c.name)}</strong><span>${e(truncate(c.top.join(", "), 48))}</span></span>
          <span class="yim-genre-meter"><span style="width:${Math.round((c.plays / max) * 100)}%"></span></span>
          <span class="yim-genre-pct">${e(formatPercent(c.share))}</span>
        </li>`
        )
        .join("")}</ol>`;
  }
  return card("cardCountries", "Music Map", body, { math: info.status === "ready" ? "music-map" : "" });
}

function whereCard(ctx) {
  const info = whereInfo(ctx);
  if (info.status !== "ready") {
    return card(
      "cardWhere",
      "Where you listened",
      empty(`Only ${formatPercent(Math.max(info.serviceCoverage, info.clientCoverage))} of your listens say which service or player they came from, so there's nothing to show.`)
    );
  }
  const block = (title, list) => {
    if (!list.length) return "";
    const max = Math.max(1, ...list.map((x) => x.plays));
    return `<p class="yim-who-line">${e(title)}</p>
      <ol class="yim-countries">${list
        .slice(0, 6)
        .map(
          (x) => `<li>
          <span class="yim-where-badge" aria-hidden="true">${e(x.name.slice(0, 1).toUpperCase())}</span>
          <span class="yim-who-main"><strong>${e(truncate(x.name, 36))}</strong><span>${e(plural(x.plays, "listen"))}</span></span>
          <span class="yim-genre-meter"><span style="width:${Math.round((x.plays / max) * 100)}%"></span></span>
          <span class="yim-genre-pct">${e(formatPercent(x.share))}</span>
        </li>`
        )
        .join("")}</ol>`;
  };
  return card(
    "cardWhere",
    "Where you listened",
    `${block("Music services", info.services)}${block("Players and scrobblers", info.clients)}
     <p class="yim-insight-foot">${e(
       `${formatPercent(info.serviceCoverage)} of your listens name a service and ${formatPercent(info.clientCoverage)} name a player. The rest don't say.`
     )}</p>`,
    { math: "where" }
  );
}

function titleCard(ctx) {
  const info = titleInfo(ctx);
  let body;
  if (info.status === "pending") body = loading("Writing your title…");
  else if (info.status !== "ready") body = empty("Your title needs a top genre, which comes from tags on your songs.");
  else
    body = `<p class="yim-yeartitle">${e(info.title)}</p>
      <p class="yim-insight-foot">${e(titleBecause(info.facts))}</p>`;
  return card("cardYearTitle", "Your year in a title", body, { math: info.status === "ready" ? "year-title" : "" });
}

function evolutionCard(ctx) {
  const info = evolutionInfo(ctx, 10);
  if (info.status !== "ready") return card("cardEvolution", "Artist evolution", empty("Not enough artists yet."), { wide: true });
  const max = Math.max(1e-9, ...info.perDay.flatMap((row) => row.slice(0, info.months)));
  const head = MONTH_SHORT.slice(0, info.months)
    .map((m) => `<th scope="col">${m}</th>`)
    .join("");
  const rows = info.artists
    .map(
      (a, i) => `<tr><th scope="row">${e(truncate(a.name, 28))}</th>${a.months
        .slice(0, info.months)
        .map((n, m) => `<td style="--v:${(info.perDay[i][m] / max).toFixed(3)}" title="${e(`${a.name}: ${n} plays in ${MONTH_SHORT[m]}`)}">${n || ""}</td>`)
        .join("")}</tr>`
    )
    .join("");
  return card(
    "cardEvolution",
    "Artist evolution",
    `<div class="yim-heat-wrap"><table class="yim-heat"><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
     <p class="yim-insight-foot">Plays per month for your top 10 artists. Shading is by plays per day, so a month that has just started isn't pale.</p>`,
    { wide: true, math: "artist-evolution" }
  );
}

function genreCards(ctx) {
  const chart = genreChartInfo(ctx).chart;
  const clock = genreClockInfo(ctx);
  const meta = ctx.store.enrich?.metaStatus;
  const busy = !meta || meta === "pending" || meta === "partial";
  let chartHtml;
  if (chart.length) {
    const max = Math.max(1, ...chart.map((g) => g.pct));
    chartHtml = `<ol class="yim-genre-list is-compact">${chart
      .map(
        (g, i) => `<li><span class="yim-genre-rank">${i + 1}</span><span class="yim-genre-main"><span class="yim-genre-name">${e(
          g.name
        )}</span><span class="yim-genre-meter"><span style="width:${Math.round((g.pct / max) * 100)}%"></span></span></span><span class="yim-genre-pct">${g.pct}%</span></li>`
      )
      .join("")}</ol>`;
  } else chartHtml = busy ? loading("Reading tags…") : empty("No genre tags found.");
  let clockHtml;
  if (clock.status === "ready") {
    clockHtml = `${genreClockSvg(clock.blocks, { className: "is-page" })}
      <ul class="yim-clock-list">${clock.blocks
        .map((b, i) => `<li><strong>${e(HOUR_BLOCKS[i].label)}</strong><span>${e(b.genres.map((g) => g.name).join(", ") || "—")}</span></li>`)
        .join("")}</ul>`;
  } else clockHtml = clock.status === "pending" ? loading("Reading tags…") : empty("Not enough tagged songs at different times of day.");
  return (
    card("cardGenreChart", "Your genres", chartHtml, { math: chart.length ? "genres" : "", mathLabel: "your genres" }) +
    card("cardGenreClock", "Genres by time of day", clockHtml, { math: clock.status === "ready" ? "genre-clock" : "" })
  );
}

function discoveriesCard(ctx) {
  const info = newArtistsInfo(ctx);
  let body;
  if (info.status === "pending") body = loading("Checking your history…");
  else if (info.status !== "ready") body = empty("No past ListenBrainz data to check new artists against.");
  else if (!info.discoveries.length) body = empty("Every artist you played this year was one you knew already.");
  else
    body = `<p class="yim-who-line">${plural(info.stats.count, "artist")} new to you, ${e(formatPercent(info.stats.listenShare))} of your listens</p>${songList(
      info.discoveries,
      (s) => plural(s.plays, "play")
    )}`;
  return card("cardDiscoveries", "Top discoveries", body, { math: info.status === "ready" && info.discoveries.length ? "discoveries" : "" });
}

function missedCard(ctx) {
  const info = socialInfo(ctx);
  let body;
  if (info.status === "pending") body = loading("Asking your music buddies…");
  else if (info.status !== "ready" || !info.missed?.length) body = empty("ListenBrainz hasn't found music buddies for you yet.");
  else
    body = `${songList(info.missed, (m) => `played by ${m.buddies.map((b) => `@${b}`).join(", ")}`)}${
      info.lastUpdated ? `<p class="yim-insight-foot">Buddies' stats from ${e(formatDay(info.lastUpdated))}.</p>` : ""
    }`;
  return card("cardMissed", "Missed songs", body, { math: info.status === "ready" && info.missed?.length ? "missed-songs" : "" });
}

function releasesCard(ctx) {
  const info = releasesInfo(ctx);
  let body;
  if (info.status === "pending") body = loading("Checking your artists' releases…");
  else if (info.status !== "ready") body = empty("No releases this year from your top artists on Deezer.");
  else
    body = `<ul class="yim-releases">${info.items
      .slice(0, 12)
      .map(
        (r) => `<li><a href="${e(r.link)}" target="_blank" rel="noopener">
          ${r.cover ? `<img src="${e(r.cover)}" alt="" loading="lazy" crossorigin="anonymous" />` : `<span class="ys-img-empty"></span>`}
          <strong>${e(truncate(r.title, 32))}</strong>
          <span>${e(truncate(r.artist, 28))} · ${e(formatDay(r.date).replace(/ \d{4}$/, ""))}${r.played ? " · played" : ""}</span>
        </a></li>`
      )
      .join("")}</ul>`;
  return card("cardReleases", "New from your top artists", body, { wide: true, math: info.status === "ready" ? "new-releases" : "" });
}

function buddiesCard(ctx) {
  const info = socialInfo(ctx);
  let body;
  if (info.status === "pending") body = loading("Looking for listeners like you…");
  else if (info.status !== "ready") body = empty("ListenBrainz hasn't found similar listeners for you yet.");
  else {
    const t = info.twin;
    body = `<p class="yim-who-name">@${e(t.name)} <span class="yim-who-chip">${e(formatPercent(t.similarity))} similar</span></p>
      <p class="yim-who-line">${t.shared.length ? `You both love ${e(listJoin(t.shared.map((a) => a.name)))}.` : "Different artists, the same kind of ears."}</p>
      ${t.song ? `<p class="yim-insight-foot">One of their favorites you haven't played:</p>${songList([t.song], (s) => `${plural(s.plays, "play")} by them`)}` : ""}
      <ol class="yim-buddies">${info.similar
        .map(
          (u) =>
            `<li><a href="https://listenbrainz.org/user/${encodeURIComponent(u.name)}/" target="_blank" rel="noopener">@${e(u.name)}</a><span>${e(
              formatPercent(u.similarity)
            )}</span></li>`
        )
        .join("")}</ol>`;
  }
  return card("cardBuddies", "Taste Twin and music buddies", body, { math: info.status === "ready" ? "taste-twin" : "" });
}

function rewindCard(ctx) {
  const info = rewindInfo(ctx);
  let body;
  if (info.status === "pending") body = loading("Opening past years…");
  else if (info.status !== "ready") body = empty("No past Year in Music reports on ListenBrainz.");
  else {
    const rows = [...info.past, { ...info.now, current: true }]
      .map(
        (r) => `<tr${r.current ? ` class="is-current"` : ""}>
        <th scope="row">${
          r.current
            ? r.year
            : `<a href="https://listenbrainz.org/user/${encodeURIComponent(ctx.username)}/year-in-music/${r.year}/" target="_blank" rel="noopener">${r.year}</a>`
        }</th>
        <td>${r.listens ? formatNumber(r.listens) : "—"}</td>
        <td>${e(r.topArtist?.name || "—")}</td>
        <td>${e(r.topSong ? truncate(cleanTitle(r.topSong.title), 30) : "—")}</td>
        <td>${e(r.topGenre || "—")}</td>
        <td>${r.ear ? r.ear.age : "—"}</td>
      </tr>`
      )
      .join("");
    body = `<div class="yim-heat-wrap"><table class="yim-rewind"><thead><tr><th scope="col">Year</th><th scope="col">Listens</th><th scope="col">Top artist</th><th scope="col">Top song</th><th scope="col">Top genre</th><th scope="col">Ear Age</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${info.change ? `<p class="yim-who-line">${e(info.change.line)}</p>` : ""}`;
  }
  const lastId = info.status === "ready" ? `rewind-${info.past[info.past.length - 1].year}` : "";
  return card("cardRewind", "Rewind", body, { wide: true, math: lastId });
}

/**
 * Render every "who you are" card.
 * @param {HTMLElement | null} root
 * @param {any} ctx slide context
 */
export function renderWhoSections(root, ctx) {
  if (!root || !ctx.model?.totals?.listens) {
    if (root) root.innerHTML = "";
    return;
  }
  const playing = previewPlayer.state();
  root.innerHTML = [
    activityCard(ctx),
    typeCard(ctx),
    sceneCard(ctx),
    titleCard(ctx),
    countriesCard(ctx),
    whereCard(ctx),
    evolutionCard(ctx),
    genreCards(ctx),
    discoveriesCard(ctx),
    missedCard(ctx),
    buddiesCard(ctx),
    releasesCard(ctx),
    rewindCard(ctx),
  ].join("");
  if (playing.playing) {
    root.querySelectorAll(".yim-play").forEach((btn) => btn.classList.toggle("is-playing", btn.getAttribute("data-play-key") === playing.key));
  }
}
