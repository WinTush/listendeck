// Small pieces shared by the story slides and the long page.

import { escapeHtml } from "./util.js";
import { previewKey } from "./preview.js";

export const e = escapeHtml;

export function img(url, cls = "", alt = "") {
  return url
    ? `<img class="${cls}" src="${e(url)}" alt="${e(alt)}" crossorigin="anonymous" draggable="false" />`
    : `<span class="${cls} ys-img-empty" aria-hidden="true"></span>`;
}

const LIST_FORMAT = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

/** "A, B and C" (no serial comma, to match the rest of the copy). */
export function listJoin(items) {
  return LIST_FORMAT.format(items.map(String)).replace(/, and /g, " and ");
}

export function initials(name) {
  return String(name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

export function stat(label, value, extra = "") {
  return `<div class="ys-stat ${extra}"><span class="ys-stat-value">${e(value)}</span><span class="ys-stat-label">${e(label)}</span></div>`;
}

const PLAY_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>`;
const PAUSE_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zm6 0h4v14h-4z" fill="currentColor"/></svg>`;

/** A play button for one song inside a slide. */
export function slidePlayButton(song, playing = false) {
  return `<button type="button" class="ys-play${playing ? " is-playing" : ""}" data-no-export data-play-title="${e(song.title)}" data-play-artist="${e(
    song.artist
  )}" aria-label="${playing ? "Pause" : "Play"} ${e(song.title)} by ${e(song.artist)}">${playing ? PAUSE_ICON : PLAY_ICON}</button>`;
}

/** Wire every slide play button to the preview player. */
export function bindSlidePlayButtons(el, api) {
  const sync = () => {
    el.querySelectorAll("[data-play-title]").forEach((btn) => {
      const song = { title: btn.getAttribute("data-play-title") || "", artist: btn.getAttribute("data-play-artist") || "" };
      const on = api.player.isPlaying(song);
      btn.classList.toggle("is-playing", on);
      btn.innerHTML = on ? PAUSE_ICON : PLAY_ICON;
    });
  };
  el.querySelectorAll("[data-play-title]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const song = { title: btn.getAttribute("data-play-title") || "", artist: btn.getAttribute("data-play-artist") || "" };
      api.restartTimer();
      if (api.player.isPlaying(song)) api.player.pause();
      else {
        if (api.player.state().muted) api.player.setMuted(false);
        api.player.play(song);
      }
      setTimeout(sync, 60);
    })
  );
  const off = api.player.onChange(sync);
  // The slide's element is replaced when the story moves on; stop listening then.
  const watch = new MutationObserver(() => {
    if (!el.isConnected) {
      off?.();
      watch.disconnect();
    }
  });
  if (el.parentNode) watch.observe(el.parentNode, { childList: true });
}

export { previewKey };
