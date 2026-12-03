// Same-origin pass-through for Deezer's 30-second song previews.
//
// The browser can only measure the loudness of audio (for the story's
// audio-reactive visuals) when the audio is same-origin or sent with CORS
// headers, and Deezer's preview hosts send none. This route fetches a preview
// from Deezer and hands it back unchanged. It only accepts Deezer preview
// hosts, so it can't be used as an open proxy, and it stores nothing.

import { HttpError } from "./errors.js";

const PREVIEW_HOST = /^(cdnt-preview|cdns-preview-[0-9a-f])\.dzcdn\.net$/;
const MAX_BYTES = 4 * 1024 * 1024;
const PASS_HEADERS = ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified"];

/**
 * @param {string | null | undefined} value
 * @returns {URL | null} the preview URL when it's a Deezer preview, else null
 */
export function previewUrl(value) {
  if (!value || value.length > 2048) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (!PREVIEW_HOST.test(url.hostname)) return null;
  return url;
}

/**
 * Fetch a preview and pass it through, keeping byte ranges so Safari can play it.
 * @param {Request} request
 * @param {string | undefined} target
 * @param {typeof fetch} fetchImpl
 */
export async function proxyPreview(request, target, fetchImpl = fetch) {
  const url = previewUrl(target);
  if (!url) throw new HttpError(400, "bad_preview", "Only Deezer preview links are accepted");
  const headers = new Headers({ Accept: "audio/*" });
  const range = request.headers.get("Range");
  if (range && /^bytes=\d*-\d*$/.test(range)) headers.set("Range", range);
  let res;
  try {
    res = await fetchImpl(url, { headers, redirect: "error", signal: AbortSignal.timeout(15000) });
  } catch {
    throw new HttpError(502, "preview_unreachable", "Deezer didn't answer");
  }
  if (!res.ok) {
    // Signed preview links expire; the browser looks the song up again.
    throw new HttpError(res.status === 403 || res.status === 404 ? 410 : 502, "preview_gone", "That preview is no longer available");
  }
  const type = res.headers.get("content-type") || "";
  if (!/^audio\//.test(type)) throw new HttpError(502, "not_audio", "Deezer sent something that isn't audio");
  const length = Number(res.headers.get("content-length"));
  if (Number.isFinite(length) && length > MAX_BYTES) throw new HttpError(502, "too_large", "That preview is too large");
  const out = new Headers();
  for (const name of PASS_HEADERS) {
    const value = res.headers.get(name);
    if (value) out.set(name, value);
  }
  // The link inside the URL expires in minutes, so the browser may keep it
  // for as long as the link would have worked, and shared caches not at all.
  out.set("Cache-Control", "private, max-age=600");
  out.set("X-Content-Type-Options", "nosniff");
  return new Response(res.body, { status: res.status, headers: out });
}
