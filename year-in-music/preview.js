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

/**
 * One shared audio element so only one preview plays at a time.
 */
class PreviewPlayer {
  constructor() {
    this.audio = typeof Audio !== "undefined" ? new Audio() : null;
    this.currentKey = "";
    this.muted = false;
    this.listeners = new Set();
    this.token = 0;
    if (this.audio) {
      this.audio.preload = "auto";
      this.audio.volume = 0.85;
      for (const ev of ["play", "pause", "ended", "error"]) {
        this.audio.addEventListener(ev, () => this.emit());
      }
    }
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

  /** Play a song's preview. Resolves to false when there is none. */
  async play(track, { restart = false } = {}) {
    if (!this.audio || !track) return false;
    const key = keyOf(track);
    const token = ++this.token;
    if (key === this.currentKey && this.audio.src && !restart) {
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
      this.emit();
      return false;
    }
    this.audio.src = preview.url;
    this.audio.currentTime = 0;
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
    if (!this.audio || this.muted || !this.audio.src) return;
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
    else if (this.audio.src) this.audio.play().catch(() => {});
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
