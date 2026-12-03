// Animated 10-second MP4 of any story slide.
//
// The seven cards in the Export menu are drawn by hand on canvas. Story
// slides are too many for that, so this works from the slide itself: it lays
// the slide out at 1080×1920, takes a picture of each part (title, tiles,
// list rows, chart, art) and animates those pictures on a canvas: the parts
// come in one after another, charts wipe in, art breathes, and the purple
// background drifts. The video is silent.

import { getFontEmbedCSS, toCanvas } from "html-to-image";
import { renderBlurredNoiseLayer } from "../shared/export-bg.js";
import { encodeCanvasVideo, STORY_VIDEO } from "./yim-video.js";
import { escapeHtml } from "./util.js";

const W = STORY_VIDEO.width;
const H = STORY_VIDEO.height;
const FIRST_IN_MS = 350;
const STAGGER_MS = 150;
const MAX_STAGGER_MS = 1900;
const IN_MS = 700;
const WIPE_MS = 1100;
const RISE_PX = 70;

/** Containers whose children come in one by one instead of all at once. */
const SPLIT = "ul, ol, .ys-stat-grid, .ys-summary-grid, .ys-songrows, .ys-toplist-rows, .ys-release-grid, .ys-rewind-grid, .ys-legend";
/** Parts that wipe in from the left. */
const CHART = "svg.ys-evolution, svg.ys-clock, svg.ys-activity, .ys-ear-chart, .ys-bars, .ys-spark";
/** Parts that keep breathing after they arrive. */
const ART = ".ys-art-wrap, .ys-vinyl, .ys-cover-wrap, .ys-artist-photo, .ys-ring";

function easeOut(t) {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - x, 3);
}

function abortError() {
  return new DOMException("Export cancelled", "AbortError");
}

function waitForImages(root, timeoutMs = 3000) {
  const images = Array.from(root.querySelectorAll("img")).filter((img) => img.getAttribute("src"));
  const each = images.map(
    (img) =>
      new Promise((resolve) => {
        if (img.complete) return resolve(undefined);
        img.addEventListener("load", resolve, { once: true });
        img.addEventListener("error", resolve, { once: true });
      })
  );
  return Promise.race([Promise.all(each), new Promise((r) => setTimeout(r, timeoutMs))]);
}

/** The parts of a slide, in reading order, splitting lists and grids into their items. */
export function slideParts(root) {
  const parts = [];
  const visit = (el, depth) => {
    for (const child of Array.from(el.children)) {
      if (!(child instanceof HTMLElement) && !(child instanceof SVGElement)) continue;
      const rect = child.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;
      if (depth < 2 && child.matches(SPLIT) && child.children.length > 1 && child.children.length <= 12) visit(child, depth + 1);
      else parts.push(child);
    }
  };
  visit(root, 0);
  return parts;
}

/**
 * @param {{
 *   stage: HTMLElement, title: string, username: string,
 *   onProgress?: (fraction: number) => void, signal?: AbortSignal,
 * }} opts
 * @returns {Promise<{blob: Blob, ext: string}>}
 */
export async function renderSlideVideo({ stage, title, username, onProgress, signal }) {
  const host = document.createElement("div");
  host.className = "yim-export-host";
  host.innerHTML = `
    <div class="yim-export-card is-video">
      <div class="yim-story-bar">
        <div class="yim-story-brand">
          <span class="yim-story-brand-title">${escapeHtml(title)}</span>
          <span class="yim-story-brand-user">@${escapeHtml(username)}</span>
        </div>
      </div>
      <div class="yim-story-stage yim-slide-canvas"></div>
      <div class="yim-export-foot">listendeck.vercel.app</div>
    </div>`;
  const slide = stage.firstElementChild?.cloneNode(true);
  if (!(slide instanceof HTMLElement)) throw new Error("Nothing to record");
  slide.classList.add("is-in", "is-export");
  slide.querySelectorAll("[data-no-export]").forEach((el) => el.remove());
  slide.querySelectorAll(".is-flipped").forEach((el) => el.classList.remove("is-flipped"));
  host.querySelector(".yim-story-stage").appendChild(slide);
  document.body.appendChild(host);

  try {
    onProgress?.(0.02);
    await Promise.all([waitForImages(host), document.fonts?.ready]);
    await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    if (signal?.aborted) throw abortError();

    const card = /** @type {HTMLElement} */ (host.querySelector(".yim-export-card"));
    const cardRect = card.getBoundingClientRect();
    const fontEmbedCSS = await getFontEmbedCSS(card).catch(() => "");
    const shot = (node, width, height) =>
      toCanvas(node, {
        width,
        height,
        pixelRatio: 1,
        backgroundColor: null,
        fontEmbedCSS,
        style: { margin: "0", transform: "none" },
        filter: (n) => !(n instanceof HTMLImageElement && !n.getAttribute("src")),
      });

    // The bar and the footer, without the slide.
    slide.style.visibility = "hidden";
    card.style.backgroundColor = "transparent";
    const chrome = await shot(card, W, H);
    slide.style.visibility = "";

    const root = slide.querySelector(".ys") || slide;
    const parts = slideParts(root);
    /** @type {{canvas: HTMLCanvasElement, x: number, y: number, w: number, h: number, start: number, kind: string}[]} */
    const layers = [];
    const stagger = parts.length > 1 ? Math.min(STAGGER_MS, MAX_STAGGER_MS / (parts.length - 1)) : 0;
    for (let i = 0; i < parts.length; i++) {
      if (signal?.aborted) throw abortError();
      const el = parts[i];
      const r = el.getBoundingClientRect();
      const w = Math.round(r.width);
      const h = Math.round(r.height);
      const canvas = await shot(el, w, h);
      const kind = el.matches(CHART) || el.querySelector(CHART) ? "wipe" : el.matches(ART) || el.querySelector(ART) ? "art" : "rise";
      layers.push({ canvas, x: r.left - cardRect.left, y: r.top - cardRect.top, w, h, start: FIRST_IN_MS + i * stagger, kind });
      onProgress?.(0.02 + (0.18 * (i + 1)) / parts.length);
    }

    const mesh = renderBlurredNoiseLayer(W, H, { blob1: { color: "#7c3aed" }, blob2: { color: "#4f46e5" } });
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    const loop = STORY_VIDEO.durationMs;

    const renderFrame = (t) => {
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, W, H);
      // The background drifts slowly and returns to where it began.
      const a = (t / loop) * Math.PI * 2;
      const scale = 1.08 + 0.03 * Math.sin(a);
      ctx.save();
      ctx.translate(W / 2 + 26 * Math.sin(a), H / 2 + 40 * Math.cos(a));
      ctx.scale(scale, scale);
      ctx.drawImage(mesh, -W / 2, -H / 2);
      ctx.restore();
      ctx.drawImage(chrome, 0, 0);

      for (const layer of layers) {
        const local = t - layer.start;
        if (local <= 0) continue;
        if (layer.kind === "wipe") {
          const p = easeOut(local / WIPE_MS);
          ctx.globalAlpha = Math.min(1, local / 250);
          ctx.save();
          ctx.beginPath();
          ctx.rect(layer.x, layer.y, layer.w * p, layer.h);
          ctx.clip();
          ctx.drawImage(layer.canvas, layer.x, layer.y);
          ctx.restore();
          continue;
        }
        const p = easeOut(local / IN_MS);
        ctx.globalAlpha = p;
        let s = 0.96 + 0.04 * p;
        if (layer.kind === "art" && local > IN_MS) s *= 1 + 0.018 * Math.sin(((local - IN_MS) / 4000) * Math.PI * 2);
        const cx = layer.x + layer.w / 2;
        const cy = layer.y + layer.h / 2 + (1 - p) * RISE_PX;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(s, s);
        ctx.drawImage(layer.canvas, -layer.w / 2, -layer.h / 2);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    };

    return await encodeCanvasVideo(canvas, renderFrame, {
      signal,
      onProgress: (f) => onProgress?.(0.2 + 0.8 * f),
    });
  } finally {
    host.remove();
  }
}
