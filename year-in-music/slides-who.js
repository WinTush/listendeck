// Phase 3 stories, "who you are": genre clock, Listener Type, Your Scene,
// artist evolution, top discoveries, Music Map, Taste Twin and missed songs,
// new releases from top artists, and Rewind.

import { MONTH_SHORT, HOUR_BLOCKS } from "../shared/stats/year.js";
import { DEEP_CUT_LISTENERS, TIE_MARGIN } from "../shared/stats/listener-type.js";
import { SCENE_MARGIN, SCENE_GAP, SCENE_WEIGHTS } from "../shared/stats/scene.js";
import { FIRST_REPORT_YEAR } from "./enrich.js";
import {
  genreClockInfo,
  listenerTypeInfo,
  sceneInfo,
  evolutionInfo,
  newArtistsInfo,
  countriesInfo,
  socialInfo,
  releasesInfo,
  rewindInfo,
} from "./who.js";
import { listenerTypeArt, sceneArt } from "./art.js";
import { genreClockSvg, evolutionSvg, evolutionLine, SERIES_COLORS } from "./who-charts.js";
import { dataNotes } from "./math.js";
import { e, img, initials, stat, slidePlayButton, bindSlidePlayButtons, listJoin } from "./slide-kit.js";
import { cleanTitle, formatDay, formatNumber, formatPercent, plural, truncate } from "./util.js";

const pendingSlide = (kicker, text) => () =>
  `<div class="ys ys-pending"><p class="ys-kicker">${e(kicker)}</p><div class="ys-spinner" aria-hidden="true"></div><p class="ys-lede">${e(text)}</p></div>`;

const pct = (x) => formatPercent(x);
const familyLabel = {
  electronic: "electronic",
  dance: "dance",
  rock: "rock",
  metal: "metal",
  punk: "punk",
  hiphop: "hip hop",
  rnb: "R&B and soul",
  pop: "pop",
  jazz: "jazz",
  classical: "classical",
  soundtrack: "soundtracks",
  folk: "folk",
  country: "country",
  ambient: "ambient",
  latin: "Latin",
  reggae: "reggae",
  blues: "blues",
  world: "world music",
};

function songRows(songs, { meta = (s) => plural(s.plays, "play") } = {}) {
  return `<ol class="ys-songrows">${songs
    .map(
      (s, i) => `<li class="ys-songrow">
        <span class="ys-songrow-rank">${i + 1}</span>
        <span class="ys-songrow-meta"><strong>${e(truncate(cleanTitle(s.title), 32))}</strong><span>${e(truncate(s.artist, 26))} · ${e(meta(s))}</span></span>
        ${slidePlayButton(s)}
      </li>`
    )
    .join("")}</ol>`;
}

/* Genre clock -------------------------------------------------------- */

export function genreClockSlide(ctx) {
  const info = genreClockInfo(ctx);
  const blocks = info.blocks || [];
  const name = (i) => blocks[i]?.genres?.[0]?.name || "";
  let title = "";
  if (info.status === "ready") {
    const morning = name(1);
    const night = name(0) || name(3);
    if (morning && night && morning !== night) title = `Mornings were ${morning}, nights were ${night}`;
    else if (new Set(blocks.map((b, i) => name(i)).filter(Boolean)).size === 1) title = `${name(1) || name(0)} around the clock`;
    else title = `${name(2) || morning} in the afternoon, ${name(3) || night} after dark`;
  }
  return {
    id: "genre-clock",
    label: "genre-clock",
    duration: 9000,
    status: info.status,
    version: blocks.map((b) => b.genres.map((g) => g.key).join("+")).join("|"),
    math:
      info.status === "ready"
        ? () => ({
            title: "Genres around the clock",
            rule: "Your listens are split into four blocks of the day by local time. Within each block, songs add their plays to their genre tags the same way as for your top genres.",
            rows: blocks.map((b, i) => [
              HOUR_BLOCKS[i].label,
              b.genres.length ? `${b.genres.map((g) => `${g.name} ${g.pct}%`).join(", ")} · ${formatNumber(b.listens)} listens` : "No tagged songs",
            ]),
            notes: [
              "Percentages are shares of the top three genres in each block.",
              ...dataNotes(ctx.store, ctx.model, { hideKids: ctx.hideKids }),
            ],
          })
        : null,
    render:
      info.status !== "ready"
        ? pendingSlide("Around the clock", "Reading tags…")
        : () => `
      <div class="ys ys-clockslide">
        <p class="ys-kicker">Your genres around the clock</p>
        <h2 class="ys-title">${e(title)}</h2>
        ${genreClockSvg(blocks)}
      </div>`,
    alt: () => `My genres around the clock in ${ctx.model.year}: ${blocks.map((b, i) => `${HOUR_BLOCKS[i].label}, ${name(i) || "nothing tagged"}`).join("; ")}.`,
  };
}

/* Listener Type ------------------------------------------------------ */

export function listenerTypeSlide(ctx) {
  const info = listenerTypeInfo(ctx);
  const t = info.pick;
  return {
    id: "listener-type",
    label: "listener-type",
    duration: 9000,
    status: info.status,
    version: t ? `${t.id}:${t.line}` : "",
    math: t
      ? () => ({
          title: "Listener Type",
          subtitle: `${t.name}: ${t.line}`,
          rule: `Six types of listendeck's own. Each gets a score from 0 to 1 from your year's listens, and the highest wins. When two scores are within ${TIE_MARGIN}, the type more of your loved songs back wins.`,
          rows: info.scored.map((s) => [s.name, s.score == null ? "Not enough data" : `${s.score.toFixed(2)}${s.line ? ` · ${s.line}` : ""}`]),
          notes: [
            "Loyalist: share of listens from your top 5 artists, lowered a little when many artists are new.",
            "Explorer: share of listens from artists missing from last year's top artists and your past reports. Skipped without past data.",
            "Double Feature: your top 2 artists each hold 10% or more of your listens, within 20% of each other.",
            "Globetrotter: how many countries your artists come from. Shapeshifter: how small your top genre's share is.",
            `Crate Digger: how many of your top 50 songs have under ${DEEP_CUT_LISTENERS} listeners on all of ListenBrainz.`,
            "The thresholds are a first guess and will be tuned on real profiles.",
            info.lovedTotal ? `You've loved ${formatNumber(info.lovedTotal)} songs on ListenBrainz.` : "No loved songs found, so ties go to the higher score.",
          ],
        })
      : null,
    render:
      info.status !== "ready"
        ? pendingSlide("Your Listener Type", "Weighing your year…")
        : () => `
      <div class="ys ys-type">
        <div class="ys-art-wrap ys-art-wrap--type">${listenerTypeArt(t.id, ctx.username)}</div>
        <p class="ys-kicker">Your Listener Type</p>
        <h2 class="ys-title ys-title--big">${e(t.name)}</h2>
        <p class="ys-type-line">${e(t.line)}</p>
        <p class="ys-lede">${e(t.blurb)}</p>
      </div>`,
    alt: () => (t ? `My ${ctx.model.year} Listener Type on listendeck: ${t.name}. ${t.line}.` : ""),
  };
}

/* Your Scene --------------------------------------------------------- */

function sceneMood(info) {
  const fams = Object.entries(info.inputs.families || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([f]) => familyLabel[f] || f);
  const bits = [];
  if (fams.length) bits.push(fams.join(" and "));
  if (info.inputs.medianYear) bits.push(`songs from around ${info.inputs.medianYear}`);
  if (info.inputs.medianBpm) bits.push(`${info.inputs.medianBpm} BPM`);
  const text = bits.join(" · ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function sceneSlide(ctx) {
  const info = sceneInfo(ctx);
  const s = info.pick;
  const songs = info.songs || [];
  return {
    id: "scene",
    label: "scene",
    duration: 10000,
    status: info.status,
    version: s ? `${s.id}:${songs.map((x) => x.mbid).join(",")}` : "",
    track: songs[0] ? { title: songs[0].title, artist: songs[0].artist } : null,
    math: s
      ? () => ({
          title: "Your Scene",
          subtitle: s.name,
          rule: `Ten scenes of listendeck's own. Each is scored on genre family (${Math.round(SCENE_WEIGHTS.genre * 100)}%), time of day (${Math.round(
            SCENE_WEIGHTS.time * 100
          )}%), median release year (${Math.round(SCENE_WEIGHTS.era * 100)}%) and median tempo (${Math.round(
            SCENE_WEIGHTS.tempo * 100
          )}%). A scene only shows when it beats the next one by ${Math.round((SCENE_MARGIN - 1) * 100)}% and ${SCENE_GAP} points.`,
          rows: info.scored.slice(0, 5).map((x) => [
            x.name,
            `${x.score.toFixed(2)} · genre ${x.parts.genre.toFixed(2)}, time ${x.parts.time.toFixed(2)}${x.parts.era != null ? `, era ${x.parts.era.toFixed(2)}` : ""}${
              x.parts.tempo != null ? `, tempo ${x.parts.tempo.toFixed(2)}` : ""
            }`,
          ]),
          notes: [
            info.inputs.medianYear ? `Median release year of your top songs: ${info.inputs.medianYear}.` : "No release years, so era was left out.",
            info.inputs.medianBpm
              ? `Median tempo of ${info.inputs.tempoSongs} of your top 30 songs: ${info.inputs.medianBpm} BPM, from Deezer.`
              : "Deezer had too few tempos for your top songs, so tempo was left out.",
            "Songs listed fit the scene's main genre families.",
          ],
        })
      : null,
    render:
      info.status !== "ready"
        ? pendingSlide("Your Scene", "Finding your place…")
        : () => `
      <div class="ys ys-scene">
        <div class="ys-art-wrap ys-art-wrap--scene">${sceneArt(s.id, ctx.username, s.name)}</div>
        <p class="ys-kicker">Your Scene</p>
        <h2 class="ys-title">${e(s.name)}</h2>
        <p class="ys-lede">${e(s.line)}</p>
        <p class="ys-scene-mood">${e(sceneMood(info))}</p>
        ${songs.length ? songRows(songs) : ""}
      </div>`,
    mount: (el, api) => bindSlidePlayButtons(el, api),
    alt: () => (s ? `My ${ctx.model.year} scene on listendeck: ${s.name}. ${s.line} Fits: ${songs.map((x) => `${x.title} by ${x.artist}`).join(", ")}.` : ""),
  };
}

/* Artist evolution --------------------------------------------------- */

export function evolutionSlide(ctx) {
  const info = evolutionInfo(ctx, 5);
  const artists = info.artists || [];
  const line = info.status === "ready" ? evolutionLine(artists, info.months) : "";
  return {
    id: "artist-evolution",
    label: "artist-evolution",
    duration: 9000,
    status: info.status,
    math:
      info.status === "ready"
        ? () => ({
            title: "Your top artists, month by month",
            rule: "Plays per month for your top 5 artists, stacked. The chart shows plays per day in each month, so a month that has only just started doesn't look like a drop. The leader of a month is the artist with the most plays in it.",
            rows: artists.map((a) => [a.name, MONTH_SHORT.slice(0, info.months).map((m, i) => `${m} ${a.months[i]}`).join(", ")]),
            notes: dataNotes(ctx.store, ctx.model, { hideKids: ctx.hideKids }),
          })
        : null,
    render: () => `
      <div class="ys ys-evo">
        <p class="ys-kicker">Your top artists, month by month</p>
        <h2 class="ys-title ys-title--small">${e(line)}</h2>
        ${evolutionSvg(
          artists.map((a, i) => ({ name: a.name, months: info.perDay[i] })),
          info.months
        )}
        <ul class="ys-legend">${artists
          .map((a, i) => `<li><span class="ys-swatch" style="background:${SERIES_COLORS[i]}"></span>${e(truncate(a.name, 22))}</li>`)
          .join("")}</ul>
      </div>`,
    alt: () => `My top artists month by month in ${ctx.model.year}: ${line}`,
  };
}

/* Top discoveries ---------------------------------------------------- */

function discoveryMath(ctx, info) {
  const h = info.history;
  return () => ({
    title: "New artists",
    subtitle: `${formatNumber(info.stats.count)} of ${formatNumber(info.stats.checked)} artists`,
    rule: "An artist counts as new when it isn't among your top artists of last year on ListenBrainz, or in any of your past ListenBrainz Year in Music reports. Paging through every older listen would take minutes, so an artist you played a few times years ago can still count as new.",
    rows: [
      ["New artists", `${formatNumber(info.stats.count)} (${pct(info.stats.share)} of artists)`],
      ["Listens to new artists", `${formatNumber(info.stats.plays)} (${pct(info.stats.listenShare)})`],
      ["Checked against", `${formatNumber(h.lastYearArtists || 0)} of last year's top artists, ${h.reportYears?.length ? `reports for ${h.reportYears.join(", ")}` : "no past reports"}`],
      ["Top new artists", info.stats.top.slice(0, 5).map((a) => a.name).join(", ") || "—"],
    ],
    notes: [
      info.stats.complete ? "" : `Only your ${formatNumber(info.stats.checked)} most played artists were checked.`,
      ...dataNotes(ctx.store, ctx.model, { hideKids: ctx.hideKids }),
    ].filter(Boolean),
  });
}

export function discoveriesSlide(ctx) {
  const info = newArtistsInfo(ctx);
  const songs = (info.discoveries || []).slice(0, 5);
  const status = info.status === "ready" && !songs.length ? "skip" : info.status;
  return {
    id: "discoveries",
    label: "discoveries",
    duration: 10000,
    status,
    version: songs.map((s) => s.title).join("|"),
    track: songs[0] ? { title: songs[0].title, artist: songs[0].artist } : null,
    math: status === "ready" ? discoveryMath(ctx, info) : null,
    render:
      status !== "ready"
        ? pendingSlide("Top discoveries", "Checking your history…")
        : () => `
      <div class="ys ys-discover">
        <p class="ys-kicker">Top discoveries</p>
        <h2 class="ys-title">${formatNumber(info.stats.count)} artists new to you</h2>
        <p class="ys-lede">They made up ${e(pct(info.stats.listenShare))} of your listens. Your most played finds:</p>
        ${songRows(songs)}
      </div>`,
    mount: (el, api) => bindSlidePlayButtons(el, api),
    alt: () =>
      `${formatNumber(info.stats?.count || 0)} artists were new to me in ${ctx.model.year}. Top discoveries: ${songs.map((s) => `${s.title} by ${s.artist}`).join(", ")}.`,
  };
}

/** The "new artists" line the stats slide and page use. */
export function newArtistsMath(ctx) {
  const info = newArtistsInfo(ctx);
  return info.status === "ready" ? discoveryMath(ctx, info) : null;
}

/* Music Map ---------------------------------------------------------- */

export function musicMapSlide(ctx) {
  const info = countriesInfo(ctx);
  const list = info.stats?.countries || [];
  const top = list.slice(0, 7);
  const max = Math.max(1, ...top.map((c) => c.plays));
  return {
    id: "music-map",
    label: "music-map",
    duration: 9000,
    status: info.status,
    version: top.map((c) => c.code).join(""),
    math:
      info.status === "ready"
        ? () => ({
            title: "Music Map",
            subtitle: `${list.length} ${list.length === 1 ? "country" : "countries"}`,
            rule: "Each of your 500 most played songs counts toward its first credited artist's country. Countries come from the artist's area in MusicBrainz, read through ListenBrainz; cities and regions are matched to their country.",
            rows: list.slice(0, 15).map((c) => [`${c.flag} ${c.name}`, `${formatNumber(c.plays)} listens · ${plural(c.artists, "artist")} · ${c.top.join(", ")}`]),
            notes: [
              `${formatNumber(info.stats.placedArtists)} artists placed.`,
              info.stats.noArea ? `${formatNumber(info.stats.noArea)} artists have no area in MusicBrainz and are left off.` : "",
              info.stats.unplaced
                ? `${formatNumber(info.stats.unplaced)} artists have an area listendeck couldn't place${info.stats.unplacedAreas.length ? ` (such as ${info.stats.unplacedAreas.join(", ")})` : ""}.`
                : "",
            ].filter(Boolean),
          })
        : null,
    render:
      info.status !== "ready"
        ? pendingSlide("Music Map", "Placing your artists…")
        : () => `
      <div class="ys ys-map">
        <p class="ys-kicker">Music Map</p>
        <h2 class="ys-title">Artists from ${list.length} ${list.length === 1 ? "country" : "countries"}</h2>
        <ol class="ys-countries">${top
          .map(
            (c) => `<li>
            <span class="ys-flag" aria-hidden="true">${c.flag}</span>
            <span class="ys-country-meta"><strong>${e(c.name)}</strong><span>${e(truncate(c.top.join(", "), 34))}</span></span>
            <span class="ys-country-bar"><span style="width:${Math.round((c.plays / max) * 100)}%"></span></span>
            <span class="ys-country-pct">${e(pct(c.share))}</span>
          </li>`
          )
          .join("")}</ol>
      </div>`,
    alt: () => `My ${ctx.model.year} Music Map: artists from ${list.length} countries, led by ${top.slice(0, 3).map((c) => `${c.name} (${pct(c.share)})`).join(", ")}.`,
  };
}

/* Taste Twin and missed songs ---------------------------------------- */

export function twinSlide(ctx) {
  const info = socialInfo(ctx);
  const twin = info.twin;
  const buddies = (info.similar || []).slice(1, 6);
  return {
    id: "taste-twin",
    label: "taste-twin",
    duration: 10000,
    status: info.status,
    version: twin ? `${twin.name}:${twin.song?.title || ""}` : "",
    track: twin?.song ? { title: twin.song.title, artist: twin.song.artist } : null,
    math: twin
      ? () => ({
          title: "Taste Twin",
          subtitle: `@${twin.name}, ${pct(twin.similarity)} similar`,
          rule: "Your Taste Twin is the most similar listener in ListenBrainz's similar users list for you. ListenBrainz shows similar users by their public username, and so does this story.",
          rows: [
            ["Similarity", pct(twin.similarity)],
            ["Artists you share", twin.shared.length ? twin.shared.map((a) => `${a.name} (you ${a.yourPlays}, them ${a.theirPlays})`).join(", ") : "None in either top list"],
            ["One to try", twin.song ? `${twin.song.title} by ${twin.song.artist}` : "—"],
            ["Music buddies", (info.similar || []).map((u) => `${u.name} ${pct(u.similarity)}`).join(", ")],
          ],
          notes: [
            info.lastUpdated ? `Their ${ctx.model.year} stats on ListenBrainz date from ${formatDay(info.lastUpdated)}.` : "",
            info.playedExact ? "The song to try is one you never played this year." : "The song to try isn't in your most played songs this year.",
          ].filter(Boolean),
        })
      : null,
    render:
      info.status !== "ready"
        ? pendingSlide("Your Taste Twin", "Looking for listeners like you…")
        : () => `
      <div class="ys ys-twin">
        <p class="ys-kicker">Your Taste Twin</p>
        <div class="ys-twin-pair" aria-hidden="true">
          <span class="ys-twin-avatar">${e(initials(ctx.username))}</span>
          <span class="ys-twin-match">${Math.round(twin.similarity * 100)}%</span>
          <span class="ys-twin-avatar is-twin">${e(initials(twin.name))}</span>
        </div>
        <h2 class="ys-title">@${e(truncate(twin.name, 24))}</h2>
        <p class="ys-lede">${twin.shared.length ? `You both love ${e(listJoin(twin.shared.map((a) => a.name)))}.` : "Different artists, the same kind of ears."}</p>
        ${
          twin.song
            ? `<div class="ys-try"><span class="ys-try-label">One of their favorites you haven't played</span>${songRows([twin.song], { meta: () => `${plural(twin.song.plays, "play")} by them` })}</div>`
            : ""
        }
        ${buddies.length ? `<p class="ys-buddies">More music buddies: ${buddies.map((b) => `@${e(b.name)}`).join(", ")}</p>` : ""}
      </div>`,
    mount: (el, api) => bindSlidePlayButtons(el, api),
    alt: () => (twin ? `My ${ctx.model.year} Taste Twin on ListenBrainz is @${twin.name}, ${pct(twin.similarity)} similar.` : ""),
  };
}

export function missedSlide(ctx) {
  const info = socialInfo(ctx);
  const missed = (info.missed || []).slice(0, 5);
  const status = info.status === "ready" && !missed.length ? "skip" : info.status;
  return {
    id: "missed-songs",
    label: "missed-songs",
    duration: 10000,
    status,
    version: missed.map((m) => m.title).join("|"),
    track: missed[0] ? { title: missed[0].title, artist: missed[0].artist } : null,
    math:
      status === "ready"
        ? () => ({
            title: "Missed songs",
            rule: "The most played songs this year of your top 3 music buddies on ListenBrainz that you never played. Songs more buddies share come first, then the most plays.",
            rows: missed.map((m) => [`${m.title} · ${m.artist}`, `${plural(m.plays, "play")} by ${m.buddies.join(", ")}`]),
            notes: [
              info.lastUpdated ? `Your buddies' ${ctx.model.year} stats on ListenBrainz date from ${formatDay(info.lastUpdated)}.` : "",
              info.playedExact ? "" : "Checked against your most played songs only.",
            ].filter(Boolean),
          })
        : null,
    render:
      status !== "ready"
        ? pendingSlide("Missed songs", "Asking your music buddies…")
        : () => `
      <div class="ys ys-missed">
        <p class="ys-kicker">Missed songs</p>
        <h2 class="ys-title ys-title--small">Your music buddies had these on repeat. You never played them.</h2>
        ${songRows(missed, { meta: (m) => `played by ${m.buddies.slice(0, 2).map((b) => `@${b}`).join(", ")}` })}
        ${info.lastUpdated ? `<p class="ys-footnote">Buddies' stats from ${e(formatDay(info.lastUpdated))}</p>` : ""}
      </div>`,
    mount: (el, api) => bindSlidePlayButtons(el, api),
    alt: () => `Songs my music buddies loved in ${ctx.model.year} that I missed: ${missed.map((m) => `${m.title} by ${m.artist}`).join(", ")}.`,
  };
}

/* New releases ------------------------------------------------------- */

export function releasesSlide(ctx) {
  const info = releasesInfo(ctx);
  const items = (info.items || []).slice(0, 6);
  return {
    id: "new-releases",
    label: "new-releases",
    duration: 9000,
    status: info.status,
    version: items.map((r) => r.deezerId).join(","),
    math:
      info.status === "ready"
        ? () => ({
            title: "New releases from your top artists",
            rule: `Albums, EPs and singles released this year by your top ${info.of} artists, from Deezer's catalogue. Newest first.`,
            rows: (info.items || []).slice(0, 15).map((r) => [`${r.title} · ${r.artist}`, `${formatDay(r.date)} · ${r.type}${r.played ? " · you played it" : ""}`]),
            notes: [`${info.checked} of your top ${info.of} artists were found on Deezer.`],
          })
        : null,
    render:
      info.status !== "ready"
        ? pendingSlide("New this year", "Checking your artists' releases…")
        : () => `
      <div class="ys ys-releases">
        <p class="ys-kicker">New this year from your top artists</p>
        <h2 class="ys-title ys-title--small">${plural(info.items.length, "new release")} this year</h2>
        <p class="ys-lede">${e(releasesLine(info.items))}</p>
        <ul class="ys-release-grid">${items
          .map(
            (r) => `<li class="ys-release">
            ${img(r.cover, "ys-release-img")}
            <strong>${e(truncate(r.title, 22))}</strong>
            <span>${e(truncate(r.artist, 20))} · ${e(formatDay(r.date).replace(/ \d{4}$/, ""))}</span>
            ${r.played ? `<em class="ys-release-tag">Played</em>` : ""}
          </li>`
          )
          .join("")}</ul>
      </div>`,
    alt: () => `New in ${ctx.model.year} from my top artists: ${items.map((r) => `${r.title} by ${r.artist}`).join(", ")}.`,
  };
}

function releasesLine(items) {
  const unplayed = items.filter((r) => !r.played).length;
  if (!unplayed) return "You've played every one of them.";
  if (unplayed === items.length) return items.length === 1 ? "You haven't played it yet." : "You haven't played any of them yet.";
  return `${formatNumber(unplayed)} you haven't played yet.`;
}

/* Rewind ------------------------------------------------------------- */

export function rewindSlides(ctx) {
  const info = rewindInfo(ctx);
  if (info.status !== "ready") {
    return [
      {
        id: "rewind",
        label: "rewind",
        duration: 8000,
        status: info.status,
        render: pendingSlide("Rewind", "Opening past years…"),
      },
    ];
  }
  const past = info.past.slice(-5);
  const reportUrl = (y) => `https://listenbrainz.org/user/${encodeURIComponent(ctx.username)}/year-in-music/${y}/`;
  return past.map((r, i) => {
    const last = i === past.length - 1;
    return {
      id: `rewind-${r.year}`,
      label: `rewind-${r.year}`,
      duration: last ? 10000 : 8000,
      status: "ready",
      track: r.topSong ? { title: r.topSong.title, artist: r.topSong.artist } : null,
      math: () => ({
        title: `Rewind: ${r.year}`,
        rule: `From your ListenBrainz Year in Music report for ${r.year}. Ear Age uses the same formula as this year's, on that report's release years.`,
        rows: [
          ["Listens", r.listens ? formatNumber(r.listens) : "—"],
          ["Top artist", r.topArtist ? `${r.topArtist.name} (${formatNumber(r.topArtist.plays)})` : "—"],
          ["Top song", r.topSong ? `${r.topSong.title} by ${r.topSong.artist}` : "—"],
          ["Top genre", r.topGenre || "—"],
          ["Ear Age", r.ear ? `${r.ear.age} (${r.ear.from}–${r.ear.to})` : "—"],
          ["Report", reportUrl(r.year)],
        ],
        notes: last && info.change ? [`What changed most: ${info.change.line}`] : [],
      }),
      render: () => `
        <div class="ys ys-rewind">
          <p class="ys-kicker">Rewind</p>
          <h2 class="ys-mega ys-mega--rewind">${r.year}</h2>
          <div class="ys-stat-grid ys-stat-grid--rewind">
            ${r.listens ? stat("listens", formatNumber(r.listens)) : ""}
            ${r.ear ? stat("Ear Age", String(r.ear.age)) : ""}
            ${r.topArtist ? stat("top artist", truncate(r.topArtist.name, 20), "is-wide") : ""}
            ${r.topSong ? stat("top song", truncate(cleanTitle(r.topSong.title), 24), "is-wide") : ""}
            ${r.topGenre ? stat("top genre", r.topGenre, "is-wide") : ""}
          </div>
          ${last && info.change ? `<p class="ys-rewind-change">${e(info.change.line)}</p>` : ""}
          <a class="ys-link" data-no-export href="${e(reportUrl(r.year))}" target="_blank" rel="noopener">Your ${r.year} report on ListenBrainz</a>
        </div>`,
      alt: () =>
        `Rewind to ${r.year}: ${r.listens ? `${formatNumber(r.listens)} listens, ` : ""}${r.topArtist ? `top artist ${r.topArtist.name}` : ""}${
          r.topSong ? `, top song ${r.topSong.title} by ${r.topSong.artist}` : ""
        }.${last && info.change ? ` ${info.change.line}` : ""}`,
    };
  });
}

export { FIRST_REPORT_YEAR };
