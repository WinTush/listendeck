// Listener Type: six types of our own, scored from the year's listens. Each
// score is 0 to 1, where 1 means the trait is about as strong as it gets.
// The highest score wins; loved songs break near ties. The thresholds are a
// first guess and get tuned on real public profiles.

export const LISTENER_TYPES = [
  {
    id: "loyalist",
    name: "The Loyalist",
    blurb: "You know who you like and you keep coming back.",
  },
  {
    id: "explorer",
    name: "The Explorer",
    blurb: "Every week brought someone new.",
  },
  {
    id: "double",
    name: "Double Feature",
    blurb: "Two artists split the top spot between them.",
  },
  {
    id: "globetrotter",
    name: "The Globetrotter",
    blurb: "Your playlist needed a passport.",
  },
  {
    id: "shapeshifter",
    name: "The Shapeshifter",
    blurb: "No one genre could hold you.",
  },
  {
    id: "crate",
    name: "The Crate Digger",
    blurb: "You find the songs before anyone else does.",
  },
];

/** How close two scores must be for loved songs to decide between them. */
export const TIE_MARGIN = 0.04;

/** Songs with fewer ListenBrainz listeners than this count as deep cuts. */
export const DEEP_CUT_LISTENERS = 50;

const clamp01 = (x) => Math.min(1, Math.max(0, x));
/** 0 at `lo`, 1 at `hi`, straight line between. */
const ramp = (x, lo, hi) => clamp01((x - lo) / (hi - lo));
const pct = (x) => `${Math.round(x * 100)}%`;

/**
 * @typedef {object} ListenerInputs
 * @property {number} top5Share share of listens from the top 5 artists
 * @property {{name: string, share: number}[]} topArtists at least the top 2, with share of listens
 * @property {number | null} newListenShare share of listens from artists new this year; null without history
 * @property {number | null} countries number of countries among placed artists; null when unknown
 * @property {number | null} placedArtists artists with a known country
 * @property {{topShare: number, topName: string, count: number} | null} genreSpread
 * @property {{deep: number, rated: number} | null} popularity top songs under DEEP_CUT_LISTENERS, of those rated
 * @property {Partial<Record<string, number>>} [loved] loved songs that back each type
 */

/**
 * Score every type. Types with no data get a null score and never win.
 * @param {ListenerInputs} inputs
 */
export function scoreListenerTypes(inputs) {
  const a1 = inputs.topArtists?.[0];
  const a2 = inputs.topArtists?.[1];
  const newShare = inputs.newListenShare;
  /** @type {Record<string, {score: number | null, line: string, value: any}>} */
  const s = {};

  s.loyalist = {
    score: ramp(inputs.top5Share, 0.2, 0.6) * (newShare == null ? 1 : 1 - 0.5 * ramp(newShare, 0.1, 0.5)),
    line: `${pct(inputs.top5Share)} of your listens came from 5 artists`,
    value: inputs.top5Share,
  };

  s.explorer =
    newShare == null
      ? { score: null, line: "", value: null }
      : {
          score: ramp(newShare, 0.12, 0.5),
          line: `${pct(newShare)} of your listens were artists new to you`,
          value: newShare,
        };

  if (a1 && a2 && a1.share > 0) {
    const ratio = a2.share / a1.share;
    const qualifies = a1.share >= 0.1 && a2.share >= 0.1 && ratio >= 0.8;
    s.double = {
      score: qualifies ? 0.45 + 0.35 * ramp(ratio, 0.8, 1) + 0.2 * ramp(a1.share + a2.share, 0.2, 0.5) : 0,
      line: qualifies
        ? `${a1.name} and ${a2.name}, neck and neck all year`
        : `${a1.name} ${pct(a1.share)} of your listens, ${a2.name} ${pct(a2.share)}`,
      value: ratio,
    };
  } else {
    s.double = { score: 0, line: "", value: null };
  }

  s.globetrotter =
    inputs.countries == null || (inputs.placedArtists ?? 0) < 10
      ? { score: null, line: "", value: null }
      : {
          score: ramp(inputs.countries, 4, 20),
          line: `Artists from ${inputs.countries} countries`,
          value: inputs.countries,
        };

  const g = inputs.genreSpread;
  s.shapeshifter =
    !g || g.count < 6
      ? { score: null, line: "", value: null }
      : {
          score: 1 - ramp(g.topShare, 0.1, 0.35),
          line: `No genre took more than ${Math.max(1, Math.round(g.topShare * 100))}% of your year`,
          value: g.topShare,
        };

  const p = inputs.popularity;
  s.crate =
    !p || p.rated < 10
      ? { score: null, line: "", value: null }
      : {
          score: ramp(p.deep / p.rated, 0.15, 0.6),
          line: `${p.deep} of your top ${p.rated} songs have under ${DEEP_CUT_LISTENERS} listeners on ListenBrainz`,
          value: p.deep / p.rated,
        };

  return LISTENER_TYPES.map((t, order) => ({
    ...t,
    order,
    score: s[t.id].score == null ? null : Math.round(s[t.id].score * 1000) / 1000,
    line: s[t.id].line,
    value: s[t.id].value,
    loved: inputs.loved?.[t.id] || 0,
  }));
}

/**
 * The winning type: highest score; within TIE_MARGIN, more loved songs win,
 * then the fixed order above.
 * @param {ReturnType<typeof scoreListenerTypes>} scored
 */
export function pickListenerType(scored) {
  const ranked = scored
    .filter((t) => t.score != null && t.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order);
  if (!ranked.length) return null;
  const top = ranked[0].score;
  const close = ranked.filter((t) => top - t.score <= TIE_MARGIN);
  close.sort((a, b) => b.loved - a.loved || b.score - a.score || a.order - b.order);
  const winner = close[0];
  return { ...winner, tieBroken: close.length > 1 && winner.id !== ranked[0].id, runnerUp: ranked.find((t) => t.id !== winner.id) || null };
}
