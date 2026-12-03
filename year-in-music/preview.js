// 30-second song previews from Deezer. Preview links are signed and expire,
// so they are looked up when a song is about to play and kept only in memory.

import { deezer } from "../shared/api.js";
import { normalizeMatch } from "./util.js";

const lookups = new Map();

function keyOf(track) {
  return `${normalizeMatch(track?.title)}::${normalizeMatch(track?.artist)}`;
}

function pickBest(items, track) {
  const title = normalizeMatch(track.title);
  const artist = normalizeMatch(track.artist);
  const withPreview = items.filter((t) => t?.preview);
  return (
    withPreview.find((t) => normalizeMatch(t.title) === title && normalizeMatch(t.artist?.name) === artist) ||
    withPreview.find((t) => normalizeMatch(t.title) === title && normalizeMatch(t.artist?.name).includes(artist.split(" ")[0] || "")) ||
    withPreview.find((t) => normalizeMatch(t.title).startsWith(title) || title.startsWith(normalizeMatch(t.title))) ||
    null
  );
}

/**
 * Find a Deezer preview for a song.
 * @param {{title: string, artist: string}} track
 * @returns {Promise<{url: string, cover: string, deezerId: number} | null>}
 */
export function findPreview(track) {
  if (!track?.title) return Promise.resolve(null);
  const key = keyOf(track);
  const hit = lookups.get(key);
  if (hit && hit.expires > Date.now()) return hit.promise;
  const promise = deezer
    .search("track", `${track.artist || ""} ${track.title}`.trim(), 8)
    .then((res) => {
      const best = pickBest(res?.data || [], track);
      if (!best) return null;
      return {
        url: best.preview,
        cover: best.album?.cover_xl || best.album?.cover_big || "",
        deezerId: best.id,
      };
    })
    .catch(() => null);
  // Signed links last about 15 minutes; look again after 10.
  lookups.set(key, { promise, expires: Date.now() + 10 * 60 * 1000 });
  return promise;
}

// Previews go through listendeck's own server when it can, so the audio is
// same-origin and the story can measure its loudness for the visuals. Deezer
// itself sends no CORS headers, which would leave the analyser hearing silence.
const PROXY_PATH = "/api/v1/preview?url=";
// Seconds of playback with nothing reaching the analyser before giving up on it.
const SILENCE_CHECK_S = 2.5;

function prefersReducedMotion() {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

/**
 * One shared player so only one preview plays at a time. It owns two audio
 * elements: a plain one, and one routed through an analyser for the
 * audio-reactive visuals. The analysed one is used only when the Web Audio
 * context is running and the same-origin path works; anything else falls
 * back to the plain element, so sound never depends on the visuals.
 */
class PreviewPlayer {
  constructor() {
    this.plain = typeof Audio !== "undefined" ? new Audio() : null;
    this.reactive = null;
    this.audio = this.plain;
    this.currentKey = "";
    this.currentUrl = "";
    this.muted = false;
    this.listeners = new Set();
    this.token = 0;
    this.ctx = null;
    this.analyser = null;
    this.bins = null;
    /** "unknown" until a preview has played through the analyser, then "on" or "off". */
    this.reactiveState = "unknown";
    this.heardSound = false;
    if (this.plain) this.setUp(this.plain);
  }

  setUp(el) {
    el.preload = "auto";
    el.volume = 0.85;
    for (const ev of ["play", "pause", "ended"]) {
      el.addEventListener(ev, () => {
        if (el === this.audio) this.emit();
      });
    }
    el.addEventListener("error", () => {
      if (el !== this.audio) return;
      if (el === this.reactive && el.getAttribute("src")) this.fallBack();
      else this.emit();
    });
  }

  /**
   * Start Web Audio. Call it from a tap or key press: browsers only let an
   * audio context run after the person has interacted with the page.
   */
  unlock() {
    if (this.reactiveState === "off" || prefersReducedMotion()) return;
    const Ctx = typeof window !== "undefined" ? window.AudioContext || window.webkitAudioContext : null;
    if (!Ctx || typeof Audio === "undefined") {
      this.reactiveState = "off";
      return;
    }
    try {
      if (!this.ctx) {
        this.reactive = new Audio();
        this.reactive.crossOrigin = "anonymous";
        this.setUp(this.reactive);
        this.ctx = new Ctx();
        const source = this.ctx.createMediaElementSource(this.reactive);
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 256;
        this.analyser.smoothingTimeConstant = 0.6;
        this.bins = new Uint8Array(this.analyser.frequencyBinCount);
        source.connect(this.analyser);
        this.analyser.connect(this.ctx.destination);
      }
      if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    } catch {
      this.reactiveState = "off";
    }
  }

  canReact() {
    return this.reactiveState !== "off" && Boolean(this.ctx && this.reactive) && this.ctx.state === "running";
  }

  /** Switch the active element, silencing the other one. */
  use(el) {
    if (this.audio === el) return;
    const other = this.audio;
    this.audio = el;
    if (other) {
      other.pause();
      other.removeAttribute("src");
      other.load();
    }
  }

  /** The analysed path failed: carry on with the plain element at the same spot. */
  fallBack() {
    this.reactiveState = "off";
    if (!this.plain || !this.currentUrl) return;
    const at = this.reactive?.currentTime || 0;
    const shouldPlay = !this.muted;
    this.use(this.plain);
    this.plain.src = this.currentUrl;
    try {
      this.plain.currentTime = at;
    } catch {
    }
    if (shouldPlay) this.plain.play().catch(() => {});
    this.emit();
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    for (const fn of this.listeners) fn(this.state());
  }

  state() {
    return {
      key: this.currentKey,
      playing: Boolean(this.audio && !this.audio.paused && !this.audio.ended),
      muted: this.muted,
    };
  }

  isPlaying(track) {
    return this.state().playing && this.currentKey === keyOf(track);
  }

  /** Seconds into the preview that's playing, for a pulse timed to the tempo. */
  currentTime() {
    return this.audio && !this.audio.paused ? this.audio.currentTime : 0;
  }

  /**
   * Loudness of the low end right now, 0 to 1, or null when the preview
   * isn't playing through the analyser.
   */
  level() {
    if (!this.analyser || this.audio !== this.reactive || !this.state().playing) return null;
    this.analyser.getByteFrequencyData(this.bins);
    let sum = 0;
    const n = Math.min(12, this.bins.length);
    for (let i = 0; i < n; i++) sum += this.bins[i];
    const value = sum / (n * 255);
    if (value > 0) {
      this.heardSound = true;
      this.reactiveState = "on";
    } else if (!this.heardSound && this.audio.currentTime > SILENCE_CHECK_S) {
      // Playing for seconds with nothing reaching the analyser: the audio
      // isn't same-origin after all. Keep the sound, drop the visuals.
      this.fallBack();
      return null;
    }
    return value;
  }

  /** Play a song's preview. Resolves to false when there is none. */
  async play(track, { restart = false } = {}) {
    if (!this.audio || !track) return false;
    const key = keyOf(track);
    const token = ++this.token;
    if (key === this.currentKey && this.audio.getAttribute("src") && !restart) {
      if (this.muted) return true;
      try {
        await this.audio.play();
      } catch {
      }
      return true;
    }
    this.currentKey = key;
    this.audio.pause();
    this.emit();
    const preview = await findPreview(track);
    if (token !== this.token) return false;
    if (!preview?.url) {
      this.audio.removeAttribute("src");
      this.currentUrl = "";
      this.emit();
      return false;
    }
    this.currentUrl = preview.url;
    const reactive = this.canReact();
    this.use(reactive ? this.reactive : this.plain);
    this.audio.src = reactive ? `${PROXY_PATH}${encodeURIComponent(preview.url)}` : preview.url;
    this.audio.currentTime = 0;
    if (reactive) this.heardSound = false;
    if (this.muted) return true;
    try {
      await this.audio.play();
    } catch {
      return false;
    }
    return true;
  }

  pause() {
    this.token++;
    this.audio?.pause();
  }

  resume() {
    if (!this.audio || this.muted || !this.audio.getAttribute("src")) return;
    this.audio.play().catch(() => {});
  }

  stop() {
    this.token++;
    if (!this.audio) return;
    this.audio.pause();
    this.currentKey = "";
    this.emit();
  }

  setMuted(muted) {
    this.muted = muted;
    if (!this.audio) return;
    if (muted) this.audio.pause();
    else if (this.audio.getAttribute("src")) this.audio.play().catch(() => {});
    this.emit();
  }

  /** Toggle a song: play it, or pause it if it's the one playing. */
  async toggle(track) {
    if (this.isPlaying(track)) {
      this.audio.pause();
      return false;
    }
    if (this.muted) this.setMuted(false);
    return this.play(track);
  }
}

export const previewPlayer = new PreviewPlayer();
export { keyOf as previewKey };
