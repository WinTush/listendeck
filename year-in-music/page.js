// The long Year in Music page: top 50 lists with previews and receipts, the
// Ear Age chart, the genre sampler and the kids' music switch.

import { formatLocalStamp } from "../shared/stats/year.js";
import { earAgeInfo, genresFor, releaseYearChart } from "./slides.js";
import { previewPlayer, previewKey } from "./preview.js";
import { STORY_ICONS } from "./story.js";
import { cleanTitle, escapeHtml as e, formatNumber, formatPercent, plural, truncate } from "./util.js";

export const LIST_COLLAPSED = 10;

const PLAY_ICON = `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>`;
const PAUSE_ICON = `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>`;
const RECEIPT_ICON = STORY_ICONS.receipt.replace(/width="20" height="20"/, 'width="16" height="16"');

function playButton(track, label) {
  const playing = previewPlayer.isPlaying(track);
  return `<button type="button" class="yim-play${playing ? " is-playing" : ""}" data-play-title="${e(track.title)}" data-play-artist="${e(
    track.artist
  )}" data-play-key="${e(previewKey(track))}" aria-label="${e(`${playing ? "Pause" : "Play a preview of"} ${label}`)}" aria-pressed="${playing}">${
    playing ? PAUSE_ICON : PLAY_ICON
  }</button>`;
}

function receiptButton(kind, index, label) {
  return `<button type="button" class="yim-receipt" data-math-kind="${kind}" data-math-index="${index}" aria-label="${e(
    `Show the math for ${label}`
  )}" title="Show the math">${RECEIPT_ICON}</button>`;
}

/** Keep every play button in step with the preview player. */
export function syncPlayButtons(root = document) {
  const state = previewPlayer.state();
  root.querySelectorAll(".yim-play").forEach((btn) => {
    const playing = state.playing && btn.dataset.playKey === state.key;
    btn.classList.toggle("is-playing", playing);
    btn.setAttribute("aria-pressed", String(playing));
    btn.innerHTML = playing ? PAUSE_ICON : PLAY_ICON;
  });
}

/**
 * Render one top list (artists, songs or albums), up to 50 rows.
 * @param {HTMLElement} container
 * @param {"artist" | "track" | "album"} kind
 * @param {any[]} items model items
 * @param {{cover: (item: any) => string, allowImageUpload?: boolean, customImage?: string, expanded?: boolean}} opts
 */
export function renderTopList(container, kind, items, opts) {
  if (!container) return;
  if (!items.length) {
    container.innerHTML = `<div class="chart-item"><span class="chart-row-sub">No listens recorded for this year.</span></div>`;
    return;
  }
  const [first, ...rest] = items;
  const firstName = kind === "artist" ? first.name : first.title;
  const firstCover = (opts.allowImageUpload && opts.customImage) || opts.cover(first);
  const firstSub = kind === "artist" ? plural(first.plays, "play") : `${first.artist} · ${formatNumber(first.plays)}`;
  const track = kind === "track" ? { title: first.title, artist: first.artist } : kind === "artist" && first.topTrack ? { title: first.topTrack.title, artist: first.name } : null;
  const upload = opts.allowImageUpload
    ? `${opts.customImage ? `<button type="button" class="top1-action-btn" id="artistResetBtn" aria-label="Reset custom image" title="Reset image"><animate-icons name="x" size="16"></animate-icons></button>` : ""}
       <button type="button" class="top1-action-btn" id="artistUploadBtn" aria-label="Upload custom artist image" title="Upload custom image"><animate-icons name="image-plus" size="17"></animate-icons></button>`
    : "";

  const top1 = `
    <div class="chart-item top-1">
      ${firstCover ? `<div class="top1-skeleton-bg skeleton"></div><img class="top1-image" src="${e(firstCover)}" alt="" crossorigin="anonymous" />` : ""}
      <div class="top1-upload-actions">
        ${track ? playButton(track, kind === "artist" ? `${first.topTrack.title} by ${first.name}` : `${first.title} by ${first.artist}`) : ""}
        ${receiptButton(kind, 0, firstName)}
        ${upload}
      </div>
      <div class="text-content">
        <span>${e(firstName)}</span>
        <span>${e(firstSub)}</span>
      </div>
    </div>`;

  const rows = rest
    .map((item, idx) => {
      const rank = idx + 2;
      const name = kind === "artist" ? item.name : item.title;
      const sub = kind === "artist" ? "" : `<span class="chart-row-sub">${e(item.artist)}</span>`;
      const play = kind === "track" ? playButton({ title: item.title, artist: item.artist }, `${item.title} by ${item.artist}`) : "";
      return `
        <div class="chart-item${rank > LIST_COLLAPSED ? " is-extra" : ""}">
          <span class="chart-rank">#${rank}</span>
          ${play}
          <div class="chart-row-text">
            <span class="chart-row-title">${e(name)}</span>
            ${sub}
          </div>
          <span class="chart-row-plays">${formatNumber(item.plays)}</span>
          ${receiptButton(kind, rank - 1, name)}
        </div>`;
    })
    .join("");

  const more =
    items.length > LIST_COLLAPSED
      ? `<button type="button" class="yim-more" data-more aria-expanded="${Boolean(opts.expanded)}">${
          opts.expanded ? "Show top 10" : `Show all ${items.length}`
        }</button>`
      : "";

  container.classList.toggle("is-expanded", Boolean(opts.expanded));
  container.innerHTML = top1 + rows + more;

  const img = container.querySelector(".top1-image");
  const bg = container.querySelector(".top1-skeleton-bg");
  if (img) {
    const reveal = () => {
      img.classList.add("is-loaded");
      bg?.remove();
    };
    img.addEventListener("load", reveal, { once: true });
    img.addEventListener("error", () => {
      img.style.display = "none";
      bg?.remove();
    }, { once: true });
    if (img.complete && img.naturalWidth > 0) requestAnimationFrame(reveal);
  }
}

/** Header receipt button for a list card. */
export function addListHeaderReceipt(card, kind, label) {
  const h2 = card?.querySelector("h2");
  if (!h2 || card.querySelector(".yim-card-head")) return;
  const head = document.createElement("div");
  head.className = "yim-card-head";
  h2.replaceWith(head);
  head.appendChild(h2);
  head.insertAdjacentHTML("beforeend", receiptButton(kind, -1, label));
}

/** Ear Age, First Spin and genre cards. */
export function renderInsights(root, ctx, { cover }) {
  if (!root) return;
  const { model } = ctx;
  const ear = earAgeInfo(ctx);
  const genres = genresFor(ctx);
  const f = model.firstSpin;
  const meta = ctx.store.enrich?.metaStatus;
  const loadingText = (what) => `<p class="yim-insight-empty"><span class="yim-mini-spinner" aria-hidden="true"></span>${what}</p>`;

  let earHtml;
  if (ear.status === "ready") {
    earHtml = `
      <div class="yim-ear-head">
        <span class="yim-ear-age">${e(ear.now.age)}</span>
        <p>Most of your listening came out between <strong>${e(ear.now.from)}</strong> and <strong>${e(ear.now.to)}</strong>.${
          ear.prev ? ` Last year your ears were ${e(ear.prev.age)}.` : ""
        }</p>
      </div>
      ${releaseYearChart(ear.counts, ear.now, model.year, { maxBars: 60, className: "is-page" })}
      <p class="yim-insight-foot">From release years of ${formatPercent(ear.coverage)} of your listens.</p>`;
  } else if (ear.status === "pending") {
    earHtml = loadingText("Looking up release years…");
  } else {
    earHtml = `<p class="yim-insight-empty">Not enough release years to work out an Ear Age.</p>`;
  }

  let genreHtml;
  if (genres.length) {
    const max = Math.max(...genres.map((g) => g.pct), 1);
    genreHtml = `<ol class="yim-genre-list">${genres
      .map(
        (g, i) => `
        <li>
          <span class="yim-genre-rank">${i + 1}</span>
          <span class="yim-genre-main">
            <span class="yim-genre-name">${e(g.name)}</span>
            <span class="yim-genre-meter"><span style="width:${Math.round((g.pct / max) * 100)}%"></span></span>
            ${g.topRecording ? `<span class="yim-genre-song">${e(truncate(g.topRecording.title, 40))} · ${e(truncate(g.topRecording.artist, 30))}</span>` : ""}
          </span>
          <span class="yim-genre-pct">${g.pct}%</span>
          ${g.topRecording ? playButton({ title: g.topRecording.title, artist: g.topRecording.artist }, `${g.topRecording.title}, your top ${g.name} song`) : ""}
        </li>`
      )
      .join("")}</ol>`;
  } else if (!meta || meta === "pending" || meta === "partial") {
    genreHtml = loadingText("Reading tags…");
  } else {
    genreHtml = `<p class="yim-insight-empty">No genre tags found for your top songs.</p>`;
  }

  const fsCover = f ? cover(f) : "";
  const firstHtml = f
    ? `
      <div class="yim-first">
        ${fsCover ? `<img class="yim-first-cover" src="${e(fsCover)}" alt="" crossorigin="anonymous" />` : `<span class="yim-first-cover ys-img-empty"></span>`}
        <div class="yim-first-meta">
          <span class="yim-first-stamp">${e(formatLocalStamp(f.local))}</span>
          <strong>${e(truncate(cleanTitle(f.title), 48))}</strong>
          <span>${e(truncate(f.artist, 48))}</span>
        </div>
        ${playButton({ title: f.title, artist: f.artist }, `${f.title} by ${f.artist}`)}
      </div>`
    : `<p class="yim-insight-empty">No listens yet this year.</p>`;

  root.innerHTML = `
    <section class="chart-card yim-insight" id="cardFirstSpin">
      <div class="yim-card-head"><h2>First Spin<span class="logo-dot">.</span></h2></div>
      <div class="yim-insight-body">${firstHtml}</div>
    </section>
    <section class="chart-card yim-insight" id="cardEarAge">
      <div class="yim-card-head"><h2>Ear Age<span class="logo-dot">.</span></h2>${
        ear.status === "ready" ? receiptButton("ear", -1, "Ear Age") : ""
      }</div>
      <div class="yim-insight-body">${earHtml}</div>
    </section>
    <section class="chart-card yim-insight" id="cardGenres">
      <div class="yim-card-head"><h2>Genre Sampler<span class="logo-dot">.</span></h2>${
        genres.length ? receiptButton("genres", -1, "your top genres") : ""
      }</div>
      <div class="yim-insight-body">${genreHtml}</div>
    </section>`;
}

/** Kids' music switch note. */
export function kidsNote(ctx) {
  const { store, hideKids } = ctx;
  const meta = store.enrich?.metaStatus;
  if (!store.enrich || meta === "pending") return "Checking tags…";
  const kids = store.enrich.kids || { recordings: [], artists: [] };
  if (!kids.recordings.length && !kids.artists.length) {
    return meta === "done" || meta === "failed" ? "No listens are tagged as kids' or family music." : "Checking tags…";
  }
  if (hideKids && store.modelNoKids) return `${plural(store.modelNoKids.totals.excluded, "listen")} left out.`;
  if (hideKids) return "Updating…";
  return "Drops listens tagged children's music or lullaby.";
}
