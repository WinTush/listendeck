// Compact listen format shared by the caching server and the browser.
// A listen is stored as a fixed-order array (a "tuple") so a month of listens
// compresses well and the browser can rebuild ListenBrainz-shaped listens.

export const LISTEN_FORMAT_VERSION = 1;

export const LISTEN_FIELDS = [
  "ts",
  "track",
  "artist",
  "release",
  "duration_ms",
  "recording_msid",
  "recording_mbid",
  "release_mbid",
  "caa_release_mbid",
  "caa_id",
  "artists",
  "service",
  "client",
];

export const F = Object.freeze({
  TS: 0,
  TRACK: 1,
  ARTIST: 2,
  RELEASE: 3,
  DURATION_MS: 4,
  MSID: 5,
  RECORDING_MBID: 6,
  RELEASE_MBID: 7,
  CAA_RELEASE_MBID: 8,
  CAA_ID: 9,
  ARTISTS: 10,
  SERVICE: 11,
  CLIENT: 12,
});

function str(value) {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function durationMs(info) {
  const ms = Number(info?.duration_ms);
  if (Number.isFinite(ms) && ms > 0) return Math.round(ms);
  const sec = Number(info?.duration);
  if (Number.isFinite(sec) && sec > 0) return Math.round(sec * 1000);
  return 0;
}

/**
 * Convert a ListenBrainz listen object into a tuple.
 * @param {any} listen
 * @returns {any[] | null}
 */
export function listenToTuple(listen) {
  const ts = Math.floor(Number(listen?.listened_at));
  if (!Number.isFinite(ts)) return null;
  const meta = listen?.track_metadata || {};
  const info = meta.additional_info || {};
  const mapping = meta.mbid_mapping || {};
  const artists = Array.isArray(mapping.artists)
    ? mapping.artists
        .map((a) => [str(a?.artist_credit_name), str(a?.artist_mbid), str(a?.join_phrase)])
        .filter((a) => a[0] || a[1])
    : [];
  const caaId = Number(mapping.caa_id);
  return [
    ts,
    str(meta.track_name),
    str(meta.artist_name),
    str(meta.release_name),
    durationMs(info),
    str(listen?.recording_msid || info.recording_msid),
    str(mapping.recording_mbid),
    str(mapping.release_mbid),
    str(mapping.caa_release_mbid),
    Number.isFinite(caaId) && caaId > 0 ? caaId : 0,
    artists.length ? artists : 0,
    str(info.music_service_name || info.music_service),
    str(info.submission_client || info.media_player),
  ];
}

/**
 * Rebuild a ListenBrainz-shaped listen from a tuple, so code written for the
 * ListenBrainz API can read listens served by the caching server.
 * @param {any[]} t
 */
export function tupleToListen(t) {
  const info = {};
  if (t[F.DURATION_MS]) info.duration_ms = t[F.DURATION_MS];
  if (t[F.MSID]) info.recording_msid = t[F.MSID];
  if (t[F.SERVICE]) info.music_service_name = t[F.SERVICE];
  if (t[F.CLIENT]) info.submission_client = t[F.CLIENT];
  const meta = {
    track_name: t[F.TRACK],
    artist_name: t[F.ARTIST],
    release_name: t[F.RELEASE],
    additional_info: info,
  };
  if (t[F.RECORDING_MBID]) {
    meta.mbid_mapping = {
      recording_mbid: t[F.RECORDING_MBID],
      release_mbid: t[F.RELEASE_MBID] || undefined,
      caa_release_mbid: t[F.CAA_RELEASE_MBID] || undefined,
      caa_id: t[F.CAA_ID] || undefined,
      artists: Array.isArray(t[F.ARTISTS])
        ? t[F.ARTISTS].map(([name, mbid, join]) => ({
            artist_credit_name: name,
            artist_mbid: mbid,
            join_phrase: join,
          }))
        : undefined,
    };
  }
  return {
    listened_at: t[F.TS],
    recording_msid: t[F.MSID] || undefined,
    track_metadata: meta,
  };
}

/**
 * Identity of a listen, used to drop duplicates across overlapping pages.
 * @param {any[]} t
 */
export function listenKey(t) {
  if (t[F.MSID]) return `${t[F.TS]}|${t[F.MSID]}`;
  return `${t[F.TS]}|${t[F.TRACK].toLowerCase()}|${t[F.ARTIST].toLowerCase()}`;
}

/**
 * Sort tuples newest first and drop duplicates.
 * @param {any[][]} tuples
 */
export function normalizeTuples(tuples) {
  const seen = new Set();
  const out = [];
  for (const t of tuples) {
    const key = listenKey(t);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  out.sort((a, b) => b[F.TS] - a[F.TS] || (listenKey(a) < listenKey(b) ? -1 : 1));
  return out;
}
