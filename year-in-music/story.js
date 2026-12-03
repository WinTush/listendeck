// Story player: full-screen 9:16 on phones, a centred card on desktop.
// Tap the right side or press → to move on, the left side or ← to go back,
// hold to pause. Sound starts with the first tap on the start button.

import { previewPlayer } from "./preview.js";
import { escapeHtml } from "./util.js";

const HOLD_MS = 220;
const PENDING_WAIT_MS = 15000;

const ICONS = {
  receipt: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3v18l2.5-1.5L10 21l2-1.5 2 1.5 2.5-1.5L19 21V3l-2.5 1.5L14 3l-2 1.5L10 3 7.5 4.5z"/><path d="M9 9h6M9 13h6"/></svg>`,
  sound: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>`,
  muted: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="m22 9-6 6M16 9l6 6"/></svg>`,
  share: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v13M7 8l5-5 5 5"/><path d="M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/></svg>`,
  close: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>`,
};

export { ICONS as STORY_ICONS };

/**
 * @typedef {object} StorySlide
 * @property {string} id
 * @property {number} [duration] ms on screen
 * @property {"ready" | "pending" | "skip"} [status]
 * @property {() => string} render slide HTML
 * @property {(el: HTMLElement, ctx: any) => void} [mount] wire up interactive parts
 * @property {{title: string, artist: string} | null} [track] preview to play
 * @property {(() => any) | null} [math] Show the math sheet for this slide
 * @property {() => string} [alt] alt text for the shared image
 * @property {string} [label] short name, used in file names and the share toast
 * @property {string} [version] changes when the slide's data changes, so it re-renders
 */

/**
 * @param {{
 *   title: string, username: string,
 *   getSlides: () => StorySlide[],
 *   getTempo?: (track: {title: string, artist: string}) => number,
 *   onClose?: () => void,
 *   onShare?: (slide: StorySlide, stage: HTMLElement) => Promise<void>,
 *   onMath?: (slide: StorySlide) => Promise<void>,
 *   background?: string,
 * }} opts
 */
export function createStoryPlayer(opts) {
  const root = document.createElement("div");
  root.className = "yim-story";
  root.hidden = true;
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", `${opts.title} story`);
  root.innerHTML = `
    <div class="yim-story-backdrop"></div>
    <div class="yim-story-frame" tabindex="-1">
      <div class="yim-story-bg" aria-hidden="true"></div>
      <div class="yim-story-progress" aria-hidden="true"></div>
      <div class="yim-story-bar">
        <div class="yim-story-brand">
          <span class="yim-story-brand-title">${escapeHtml(opts.title)}</span>
          <span class="yim-story-brand-user">@${escapeHtml(opts.username)}</span>
        </div>
        <div class="yim-story-actions">
          <button type="button" class="yim-story-btn" data-act="math" aria-label="Show the math" title="Show the math" hidden>${ICONS.receipt}</button>
          <button type="button" class="yim-story-btn" data-act="mute" aria-label="Mute" title="Sound (M)">${ICONS.sound}</button>
          <button type="button" class="yim-story-btn" data-act="share" aria-label="Share this slide" title="Share this slide">${ICONS.share}</button>
          <button type="button" class="yim-story-btn" data-act="close" aria-label="Close story" title="Close (Esc)">${ICONS.close}</button>
        </div>
      </div>
      <div class="yim-story-stage yim-slide-canvas"></div>
      <div class="yim-story-paused" aria-hidden="true">${ICONS.pause}<span>Paused</span></div>
      <div class="yim-story-loading">
        <div class="yim-story-loading-ring" aria-hidden="true"></div>
        <p class="yim-story-loading-text" role="status" aria-live="polite">Getting your year ready…</p>
        <div class="yim-story-loading-track" aria-hidden="true"><div class="yim-story-loading-fill"></div></div>
        <button type="button" class="yim-story-loading-skip" data-act="close">See the page instead</button>
      </div>
      <div class="yim-story-start" hidden>
        <button type="button" class="yim-story-start-btn" data-act="start">
          <span class="yim-story-start-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg></span>
          <span>Play your year</span>
        </button>
        <p class="yim-story-start-hint">Sound on. Tap to move, hold to pause.</p>
        <button type="button" class="yim-story-loading-skip" data-act="close">See the page instead</button>
      </div>
    </div>
    <div class="yim-toast" role="status" aria-live="polite" hidden></div>
  `;
  document.body.appendChild(root);

  const frame = root.querySelector(".yim-story-frame");
  const bg = root.querySelector(".yim-story-bg");
  const stage = root.querySelector(".yim-story-stage");
  const progress = root.querySelector(".yim-story-progress");
  const loading = root.querySelector(".yim-story-loading");
  const loadingText = root.querySelector(".yim-story-loading-text");
  const loadingFill = root.querySelector(".yim-story-loading-fill");
  const start = root.querySelector(".yim-story-start");
  const mathBtn = root.querySelector('[data-act="math"]');
  const muteBtn = root.querySelector('[data-act="mute"]');
  if (opts.background) bg.style.backgroundImage = `url("${opts.background}")`;

  let slides = [];
  let index = 0;
  let elapsed = 0;
  let lastFrame = 0;
  let raf = 0;
  let started = false;
  let ready = false;
  let held = false;
  let paused = false;
  let busy = false;
  let holdTimer = 0;
  let pointerStart = null;
  let pendingSince = 0;
  let renderedKey = "";
  let returnFocus = null;
  let ended = false;
  let beatPeak = 0;
  let beatShown = -1;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");

  const current = () => slides[index] || null;

  function isRunning() {
    return started && !held && !paused && !busy && !document.hidden && !root.hidden;
  }

  function renderProgress() {
    if (progress.childElementCount !== slides.length) {
      progress.innerHTML = slides.map(() => `<span class="yim-story-seg"><span class="yim-story-seg-fill"></span></span>`).join("");
    }
    const fills = progress.querySelectorAll(".yim-story-seg-fill");
    fills.forEach((fill, i) => {
      const slide = slides[i];
      let ratio = i < index ? 1 : i > index ? 0 : Math.min(1, elapsed / (slide?.duration || 7000));
      if (i === index && slide?.status === "pending") ratio = 0;
      fill.style.transform = `scaleX(${ratio})`;
    });
  }

  function syncButtons() {
    const slide = current();
    mathBtn.hidden = !slide?.math || slide.status !== "ready";
    const muted = previewPlayer.state().muted;
    muteBtn.innerHTML = muted ? ICONS.muted : ICONS.sound;
    muteBtn.setAttribute("aria-label", muted ? "Unmute" : "Mute");
    frame.classList.toggle("is-paused", (held || paused) && started);
  }

  function renderSlide(force = false) {
    const slide = current();
    if (!slide) return;
    const key = `${slide.id}:${slide.status}:${slide.version || ""}`;
    if (!force && key === renderedKey) return;
    renderedKey = key;
    stage.innerHTML = `<div class="yim-slide yim-slide--${escapeHtml(slide.id)} ${slide.status === "pending" ? "is-pending" : ""}">${slide.render()}</div>`;
    const el = stage.firstElementChild;
    if (slide.status === "ready") {
      slide.mount?.(el, {
        player: previewPlayer,
        restartTimer: () => {
          elapsed = 0;
        },
        pause: () => {
          paused = true;
          syncButtons();
        },
        resume: () => {
          paused = false;
          syncButtons();
        },
        next: () => go(index + 1),
        close: () => close(),
        goToId: (id) => {
          const i = slides.findIndex((s) => s.id === id);
          if (i >= 0) go(i);
        },
      });
    }
    requestAnimationFrame(() => el?.classList.add("is-in"));
    syncButtons();
  }

  function playSlideAudio() {
    const slide = current();
    if (!started || !slide || slide.status !== "ready") return;
    if (slide.track) previewPlayer.play(slide.track);
  }

  function refreshSlides() {
    const prevId = current()?.id;
    slides = opts.getSlides().filter((s) => s.status !== "skip");
    const i = slides.findIndex((s) => s.id === prevId);
    if (i >= 0) index = i;
    else index = Math.min(index, Math.max(0, slides.length - 1));
  }

  function go(next) {
    if (!slides.length) return;
    if (next < 0) {
      elapsed = 0;
      next = 0;
    }
    if (next >= slides.length) {
      // Stay on the last slide with its bar full.
      ended = true;
      elapsed = current()?.duration || 0;
      renderProgress();
      return;
    }
    ended = false;
    paused = false;
    index = next;
    elapsed = 0;
    pendingSince = 0;
    renderSlide(true);
    renderProgress();
    playSlideAudio();
  }

  /**
   * The background breathes with the music: with the preview's low end when
   * the audio can be measured, else with a pulse timed to the song's tempo.
   * Nothing moves under reduced motion.
   */
  function beatNow() {
    const slide = current();
    if (reducedMotion?.matches || !started || !slide?.track || !previewPlayer.isPlaying(slide.track)) return { value: 0, source: "" };
    const level = previewPlayer.level();
    if (level !== null) {
      beatPeak = Math.max(level, beatPeak * 0.995, 0.05);
      return { value: Math.pow(level / beatPeak, 2.2), source: "audio" };
    }
    const bpm = opts.getTempo?.(slide.track) || 0;
    if (bpm >= 40 && bpm <= 220) {
      const phase = (previewPlayer.currentTime() * bpm) / 60 % 1;
      return { value: Math.pow(1 - phase, 4) * 0.8, source: "tempo" };
    }
    return { value: 0, source: "" };
  }

  function showBeat() {
    const { value, source } = beatNow();
    const rounded = Math.round(value * 100) / 100;
    if (rounded === beatShown) return;
    beatShown = rounded;
    frame.style.setProperty("--beat", String(rounded));
    if (frame.dataset.beat !== source) frame.dataset.beat = source;
  }

  function tick(now) {
    raf = requestAnimationFrame(tick);
    const dt = lastFrame ? Math.min(100, now - lastFrame) : 0;
    lastFrame = now;
    showBeat();
    const slide = current();
    if (!slide || !isRunning() || ended) return;
    if (slide.status === "pending") {
      if (!pendingSince) pendingSince = now;
      if (now - pendingSince > PENDING_WAIT_MS) go(index + 1);
      return;
    }
    elapsed += dt;
    if (elapsed >= (slide.duration || 7000)) go(index + 1);
    else renderProgress();
  }

  function showToast(html, ms = 6000) {
    const toast = root.querySelector(".yim-toast");
    toast.innerHTML = html;
    toast.hidden = false;
    clearTimeout(showToast.timer);
    if (ms) showToast.timer = setTimeout(() => (toast.hidden = true), ms);
    return toast;
  }

  async function withBusy(fn) {
    busy = true;
    previewPlayer.pause();
    syncButtons();
    try {
      await fn();
    } finally {
      busy = false;
      syncButtons();
      if (started && !paused) previewPlayer.resume();
    }
  }

  function close() {
    if (root.hidden) return;
    root.hidden = true;
    document.documentElement.classList.remove("yim-story-open");
    previewPlayer.stop();
    cancelAnimationFrame(raf);
    raf = 0;
    opts.onClose?.();
    returnFocus?.focus?.();
  }

  function isInteractiveTarget(target) {
    return Boolean(target.closest("button, a, input, label, select, [data-interactive]"));
  }

  frame.addEventListener("pointerdown", (e) => {
    if (!started || e.button > 0 || isInteractiveTarget(e.target)) return;
    pointerStart = { x: e.clientX, y: e.clientY, t: performance.now() };
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      held = true;
      previewPlayer.pause();
      syncButtons();
    }, HOLD_MS);
  });

  const release = (e, navigate) => {
    clearTimeout(holdTimer);
    if (!pointerStart) return;
    const wasHeld = held;
    const startPt = pointerStart;
    pointerStart = null;
    if (wasHeld) {
      held = false;
      syncButtons();
      if (!paused) previewPlayer.resume();
      return;
    }
    if (!navigate) return;
    // A swipe down closes the story on phones.
    if (e.clientY - startPt.y > 90 && Math.abs(e.clientX - startPt.x) < 60) {
      close();
      return;
    }
    const rect = frame.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    if (x < 0.3) go(index - 1);
    else go(index + 1);
  };
  frame.addEventListener("pointerup", (e) => release(e, true));
  frame.addEventListener("pointercancel", (e) => release(e, false));
  frame.addEventListener("pointerleave", (e) => release(e, false));
  frame.addEventListener("contextmenu", (e) => {
    if (started && !isInteractiveTarget(e.target)) e.preventDefault();
  });

  root.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-act]");
    if (!btn) {
      if (e.target.classList.contains("yim-story-backdrop")) close();
      return;
    }
    const act = btn.dataset.act;
    if (act === "close") close();
    else if (act === "start") begin();
    else if (act === "mute") {
      previewPlayer.unlock();
      previewPlayer.setMuted(!previewPlayer.state().muted);
      if (!previewPlayer.state().muted) playSlideAudio();
      syncButtons();
    } else if (act === "share") {
      const slide = current();
      if (slide && slide.status === "ready" && opts.onShare) await withBusy(() => opts.onShare(slide, stage));
    } else if (act === "math") {
      const slide = current();
      if (slide?.math && opts.onMath) await withBusy(() => opts.onMath(slide));
    }
  });

  function onKey(e) {
    if (root.hidden || busy) return;
    if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select")) return;
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (!started) {
      if (ready && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        begin();
      }
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      go(index + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      go(index - 1);
    } else if (e.key === " ") {
      if (e.target instanceof HTMLElement && e.target.closest("button")) return;
      e.preventDefault();
      paused = !paused;
      if (paused) previewPlayer.pause();
      else previewPlayer.resume();
      syncButtons();
    } else if (e.key === "m" || e.key === "M") {
      previewPlayer.unlock();
      previewPlayer.setMuted(!previewPlayer.state().muted);
      if (!previewPlayer.state().muted) playSlideAudio();
      syncButtons();
    }
  }
  document.addEventListener("keydown", onKey);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) previewPlayer.pause();
    else if (isRunning()) previewPlayer.resume();
  });
  previewPlayer.onChange(() => syncButtons());

  function begin() {
    if (!ready) return;
    previewPlayer.unlock();
    started = true;
    start.hidden = true;
    frame.classList.add("is-started");
    go(index);
    frame.focus({ preventScroll: true });
  }

  return {
    root,
    open({ fromStart = false } = {}) {
      returnFocus = document.activeElement;
      root.hidden = false;
      document.documentElement.classList.add("yim-story-open");
      if (fromStart) {
        index = 0;
        elapsed = 0;
        ended = false;
      }
      if (ready) {
        refreshSlides();
        if (started) {
          renderSlide(true);
          renderProgress();
          playSlideAudio();
        }
      }
      lastFrame = 0;
      if (!raf) raf = requestAnimationFrame(tick);
      frame.focus({ preventScroll: true });
    },
    close,
    get isOpen() {
      return !root.hidden;
    },
    /** Show loading progress before the listens are in. */
    setLoading(label, fraction) {
      loading.hidden = false;
      loadingText.textContent = label;
      loadingFill.style.transform = `scaleX(${Math.max(0.02, Math.min(1, fraction || 0))})`;
    },
    /** Listens are in: show the first slide behind the start button. */
    setReady() {
      ready = true;
      loading.hidden = true;
      refreshSlides();
      renderSlide(true);
      renderProgress();
      if (!started) start.hidden = false;
    },
    /** Data changed (a lookup finished, or a filter changed): re-read the slides. */
    refresh() {
      if (!ready) return;
      refreshSlides();
      renderSlide();
      renderProgress();
    },
    setBackground(url) {
      if (url) bg.style.backgroundImage = `url("${url}")`;
    },
    showToast,
    stage,
    frame,
  };
}
