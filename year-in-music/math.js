// "Show the math": a sheet that explains where a number came from.

import { formatDate, formatLongDate, formatNumber, formatPercent, monthName, escapeHtml, plural } from "./util.js";
import { LISTEN_CAP } from "./data.js";

/**
 * @typedef {{title: string, subtitle?: string, rule?: string, rows?: [string, string][], notes?: string[]}} MathSpec
 */

let sheet = null;

function ensureSheet() {
  if (sheet) return sheet;
  sheet = document.createElement("div");
  sheet.className = "yim-sheet";
  sheet.hidden = true;
  sheet.innerHTML = `
    <div class="yim-sheet-backdrop" data-close></div>
    <section class="yim-sheet-card" role="dialog" aria-modal="true" aria-labelledby="yimSheetTitle" tabindex="-1">
      <header class="yim-sheet-head">
        <div>
          <p class="yim-sheet-kicker">Show the math</p>
          <h2 id="yimSheetTitle" class="yim-sheet-title"></h2>
          <p class="yim-sheet-sub"></p>
        </div>
        <button type="button" class="ld-icon-btn yim-sheet-close" data-close aria-label="Close">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
      </header>
      <div class="yim-sheet-body"></div>
    </section>
  `;
  document.body.appendChild(sheet);
  return sheet;
}

/**
 * Open the sheet; resolves when it closes.
 * @param {MathSpec} spec
 */
export function openMathSheet(spec) {
  const el = ensureSheet();
  el.querySelector(".yim-sheet-title").textContent = spec.title;
  const sub = el.querySelector(".yim-sheet-sub");
  sub.textContent = spec.subtitle || "";
  sub.hidden = !spec.subtitle;
  const rows = (spec.rows || [])
    .map(([label, value]) => `<div class="yim-sheet-row"><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`)
    .join("");
  el.querySelector(".yim-sheet-body").innerHTML = `
    ${spec.rule ? `<p class="yim-sheet-rule">${escapeHtml(spec.rule)}</p>` : ""}
    ${rows ? `<dl class="yim-sheet-rows">${rows}</dl>` : ""}
    ${(spec.notes || []).length ? `<ul class="yim-sheet-notes">${spec.notes.map((n) => `<li>${escapeHtml(n)}</li>`).join("")}</ul>` : ""}
  `;
  const previousFocus = document.activeElement;
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add("is-open"));
  el.querySelector(".yim-sheet-card").focus({ preventScroll: true });

  return new Promise((resolve) => {
    const done = () => {
      el.classList.remove("is-open");
      el.hidden = true;
      el.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey, true);
      previousFocus?.focus?.({ preventScroll: true });
      resolve();
    };
    const onClick = (e) => {
      if (e.target.closest("[data-close]")) done();
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        done();
      }
    };
    el.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey, true);
  });
}

/** Notes every sheet ends with: data window, estimates, cap, source, filter. */
export function dataNotes(store, model, { hideKids = false } = {}) {
  const w = store.windowInfo;
  const t = model.totals;
  const notes = [
    `Data window: 1 January to ${formatLongDate(w.endTs, w.tz, { year: true })}, read in your time zone (${w.tz}).`,
    t.estimatedShare > 0
      ? `${formatPercent(t.estimatedShare)} of minutes are estimated: ${plural(t.estimatedListens, "listen")} had no length, so each counts as 3.5 minutes.`
      : "No minutes are estimated: every listen had a length.",
    store.capHit
      ? `The ${formatNumber(LISTEN_CAP)}-listen cap was hit, so the earliest listens of the year are missing.`
      : `The ${formatNumber(LISTEN_CAP)}-listen cap was not hit: every listen of the year was read.`,
    store.source === "server"
      ? "Source: your public ListenBrainz listens, read through listendeck's cache."
      : "Source: your public ListenBrainz listens, read directly from ListenBrainz.",
  ];
  if (hideKids) {
    notes.push(
      t.excluded
        ? `Kids' and family music is hidden: ${plural(t.excluded, "listen")} tagged children's music or lullaby left out.`
        : "Kids' and family music is hidden, but no listens were tagged that way."
    );
  }
  return notes;
}

/**
 * Sheet for one artist, song or album.
 * @param {"artist" | "track" | "album"} kind
 */
export function itemMath(kind, item, rank, store, model, opts = {}) {
  const tz = store.windowInfo.tz;
  const noun = kind === "artist" ? "Artists" : kind === "track" ? "Songs" : "Albums";
  const rows = [
    ["Rank", `#${rank} of ${formatNumber(kind === "artist" ? model.totals.artists : kind === "track" ? model.totals.tracks : model.totals.albums)}`],
    ["Plays", formatNumber(item.plays)],
    ["Minutes", formatNumber(item.minutes)],
    ["Share of your listens", formatPercent(item.share, 1)],
    ["First play", formatDate(item.firstTs, tz, { time: true })],
    ["Last play", formatDate(item.lastTs, tz, { time: true })],
    ["Days listened", formatNumber(item.days)],
    ["Longest streak", item.streak?.days ? plural(item.streak.days, "day") : "—"],
    ["Peak month", item.peakMonth >= 0 ? `${monthName(item.peakMonth)} (${formatNumber(item.months[item.peakMonth])} plays)` : "—"],
  ];
  return {
    title: kind === "artist" ? item.name : item.title,
    subtitle: kind === "artist" ? "" : item.artist,
    rule: `${noun} are ranked by plays between 1 January and today. Ties go to more minutes, then to the earlier first play.${
      kind === "artist" ? " A listen counts for the artist credit as ListenBrainz shows it." : ""
    }`,
    rows,
    notes: dataNotes(store, model, opts),
  };
}

/** Sheet for a whole top list. */
export function listMath(kind, store, model, opts = {}) {
  const noun = kind === "artist" ? "artists" : kind === "track" ? "songs" : "albums";
  const count = kind === "artist" ? model.totals.artists : kind === "track" ? model.totals.tracks : model.totals.albums;
  const list = kind === "artist" ? model.artists : kind === "track" ? model.tracks : model.albums;
  const topShare = list.slice(0, 10).reduce((s, i) => s + i.share, 0);
  return {
    title: `Top ${noun}`,
    rule: `Ranked by plays between 1 January and today. Ties go to more minutes, then to the earlier first play. The list shows up to 50.`,
    rows: [
      ["Different " + noun, formatNumber(count)],
      ["Listens counted", formatNumber(model.totals.listens)],
      ["Share held by the top 10", formatPercent(topShare)],
    ],
    notes: dataNotes(store, model, opts),
  };
}
