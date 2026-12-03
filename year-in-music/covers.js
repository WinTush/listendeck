// Artwork lookups: Deezer first, Cover Art Archive as the fallback.

import { deezer } from "../shared/api.js";
import { normalizeMatch } from "./util.js";

function pickBestAlbumMatch(items, targetTitle) {
  if (!items.length) return null;
  const target = normalizeMatch(targetTitle);
  return (
    items.find((al) => normalizeMatch(al.title) === target) ||
    items.find((al) => normalizeMatch(al.title).includes(target) || target.includes(normalizeMatch(al.title))) ||
    items[0]
  );
}

function caaUrl(caaReleaseMbid, caaId) {
  return caaReleaseMbid && caaId ? `https://coverartarchive.org/release/${caaReleaseMbid}/${caaId}-500.jpg` : "";
}

export async function resolveAlbumCover(albumTitle, artistName, caaReleaseMbid, caaId) {
  try {
    const query = `${albumTitle} ${artistName}`.trim();
    const res = await deezer.search("album", query, 8);
    const chosen = pickBestAlbumMatch(res?.data || [], albumTitle);
    const cover = chosen?.cover_xl || chosen?.cover_big || chosen?.cover_medium || "";
    if (cover) return cover;
  } catch {
  }
  return caaUrl(caaReleaseMbid, caaId);
}

export async function resolveTrackCover(topTrack) {
  const { title, subtitle, releaseName, caaReleaseMbid, caaId } = topTrack;

  if (releaseName) {
    try {
      const trackRes = await deezer.search("track", `${title} ${subtitle}`, 10);
      const trackItems = trackRes?.data || [];
      const targetAlbum = normalizeMatch(releaseName);
      const albumMatchedTrack = trackItems.find((t) => {
        const alb = normalizeMatch(t.album?.title);
        return alb && (alb === targetAlbum || alb.includes(targetAlbum) || targetAlbum.includes(alb));
      });
      if (albumMatchedTrack) {
        const cover = albumMatchedTrack.album?.cover_xl || albumMatchedTrack.album?.cover_big || albumMatchedTrack.album?.cover_medium || "";
        if (cover) return cover;
      }

      const albumCover = await resolveAlbumCover(releaseName, subtitle, "", "");
      if (albumCover) return albumCover;
    } catch {
    }
  }

  const caa = caaUrl(caaReleaseMbid, caaId);
  if (caa) return caa;

  try {
    const res = await deezer.search("track", `${title} ${subtitle}`, 5);
    const first = res?.data?.[0];
    return first?.album?.cover_xl || first?.album?.cover_big || first?.album?.cover_medium || "";
  } catch {
    return "";
  }
}

export async function resolveArtistCover(artistName) {
  try {
    const res = await deezer.search("artist", artistName, 5);
    const items = res?.data || [];
    const target = artistName.toLowerCase().trim();
    const chosen = items.find((a) => a.name?.toLowerCase().trim() === target) || items[0];
    return chosen?.picture_xl || chosen?.picture_big || chosen?.picture_medium || "";
  } catch {
    return "";
  }
}

/**
 * Covers for model items, remembered on the store so the cache keeps them.
 * Keys look like "artist:<key>", "track:<key>" and "album:<key>".
 */
export function createCoverBook(store, onChange) {
  store.covers = store.covers || {};
  const pending = new Map();

  function lookup(kind, item) {
    if (kind === "artist") return resolveArtistCover(item.name);
    if (kind === "album") return resolveAlbumCover(item.title, item.artist, item.caaReleaseMbid, item.caaId);
    return resolveTrackCover({
      title: item.title,
      subtitle: item.artist,
      releaseName: item.release || "",
      caaReleaseMbid: item.caaReleaseMbid,
      caaId: item.caaId,
    });
  }

  return {
    get(kind, item) {
      return item ? store.covers[`${kind}:${item.key}`] || "" : "";
    },
    set(kind, item, url) {
      if (!item || !url) return;
      store.covers[`${kind}:${item.key}`] = url;
    },
    /** Resolve a cover once; later calls share the same lookup. */
    ensure(kind, item) {
      if (!item) return Promise.resolve("");
      const key = `${kind}:${item.key}`;
      if (key in store.covers) return Promise.resolve(store.covers[key]);
      if (pending.has(key)) return pending.get(key);
      const p = lookup(kind, item)
        .catch(() => "")
        .then((url) => {
          store.covers[key] = url || "";
          pending.delete(key);
          onChange?.();
          return store.covers[key];
        });
      pending.set(key, p);
      return p;
    },
    ensureMany(kind, items) {
      return Promise.all((items || []).map((item) => this.ensure(kind, item)));
    },
  };
}
