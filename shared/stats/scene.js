// Your Scene: ten places of our own, each a rule over genre family, time of
// day, the median release year and the median tempo. The story only shows a
// scene when it clearly beats the runner-up.

import { normalizeTagKey } from "./genres.js";

/**
 * Genre families, matched in order, so the more specific rules come first.
 * @type {[string, RegExp][]}
 */
const FAMILY_RULES = [
  ["kids", /\b(children|childrens|kids|lullab|nursery)\b/],
  ["soundtrack", /\b(soundtrack|score|video game|game music|film music|musical|show tunes|anime)\b/],
  ["punk", /\b(punk|hardcore|emo|screamo|post punk|ska punk|riot grrrl|oi)\b/],
  ["metal", /\b(metal|metalcore|deathcore|grindcore|djent|sludge|thrash|doom)\b/],
  ["dance", /\b(house|techno|trance|drum and bass|dnb|jungle|dubstep|garage|edm|breakbeat|hardstyle|rave|electro house|club|footwork|eurodance|big room)\b/],
  ["ambient", /\b(ambient|lo fi|lofi|chillout|chill out|downtempo|trip hop|new age|drone|chillwave|dream pop|post rock|vaporwave|meditation)\b/],
  ["electronic", /\b(electronic|electronica|synth|synthwave|idm|electro|chiptune|industrial|ebm|glitch|darkwave|retrowave|electroclash)\b/],
  ["hiphop", /\b(hip hop|hiphop|rap|trap|grime|drill|boom bap|crunk|phonk)\b/],
  ["rnb", /\b(r and b|rnb|r&b|soul|funk|disco|motown|gospel|neo soul|quiet storm|new jack swing)\b/],
  ["jazz", /\b(jazz|bossa nova|swing|bebop|big band|lounge|fusion)\b/],
  ["classical", /\b(classical|baroque|romantic|opera|orchestral|chamber|symphon|concerto|minimalism|choral|renaissance|piano)\b/],
  ["country", /\b(country|bluegrass|honky tonk|outlaw|americana)\b/],
  ["folk", /\b(folk|singer songwriter|acoustic|celtic|traditional|chanson|cantautor)\b/],
  ["blues", /\bblues\b/],
  ["reggae", /\b(reggae|dub|dancehall|ska|rocksteady)\b/],
  ["latin", /\b(latin|reggaeton|salsa|bachata|cumbia|samba|mpb|tango|flamenco|bolero|merengue|forro|sertanejo|corrido|bossa)\b/],
  ["world", /\b(afrobeat|afrobeats|afropop|highlife|world|k pop|j pop|c pop|mandopop|cantopop|bollywood|arabic|turkish|balkan|amapiano)\b/],
  ["rock", /\b(rock|grunge|britpop|shoegaze|indie|alternative|garage rock|psychedelic|prog|new wave|math rock|surf)\b/],
  ["pop", /\b(pop|teen|bubblegum|schlager|europop|adult contemporary)\b/],
];

/** Family for a tag, or "" when none fits. */
export function familyOfTag(tag) {
  const key = normalizeTagKey(tag).replace(/&/g, " and ");
  for (const [family, re] of FAMILY_RULES) if (re.test(key)) return family;
  return "";
}

/**
 * Share of weight per family, from scored genres (with weights).
 * @param {{key: string, weight: number}[]} genres
 */
export function familyShares(genres) {
  /** @type {Record<string, number>} */
  const totals = {};
  let sum = 0;
  for (const g of genres || []) {
    const f = String(familyOfTag(g.key));
    if (!f || f === "kids") continue;
    totals[f] = (totals[f] || 0) + g.weight;
    sum += g.weight;
  }
  /** @type {Record<string, number>} */
  const shares = {};
  for (const [f, w] of Object.entries(totals)) shares[f] = sum ? w / sum : 0;
  return shares;
}

/**
 * Hours run from `from` up to, not including, `to`, wrapping past midnight.
 * @typedef {{id: string, name: string, line: string, families: Record<string, number>, hours: [number, number], era: [number, number] | null, bpm: [number, number]}} Scene
 */

/** @type {Scene[]} */
export const SCENES = [
  {
    id: "neon-arcade",
    name: "Neon arcade",
    line: "Synths, bright cabinets and a high score to beat.",
    families: { electronic: 1, pop: 0.35, dance: 0.35, soundtrack: 0.3 },
    hours: [19, 2],
    era: [1978, 1994],
    bpm: [105, 132],
  },
  {
    id: "basement-show",
    name: "Basement show",
    line: "Low ceiling, loud amps, everyone shouting along.",
    families: { punk: 1, metal: 0.85, rock: 0.45 },
    hours: [19, 2],
    era: null,
    bpm: [138, 200],
  },
  {
    id: "concert-hall",
    name: "Concert hall balcony",
    line: "Velvet seats, the lights dim, the strings come in.",
    families: { classical: 1, soundtrack: 0.6, jazz: 0.2 },
    hours: [17, 23],
    era: null,
    bpm: [55, 110],
  },
  {
    id: "desert-highway",
    name: "Desert highway",
    line: "Windows down, a long road and nothing in the mirror.",
    families: { rock: 0.9, country: 0.85, blues: 0.7, folk: 0.3 },
    hours: [9, 18],
    era: [1965, 1992],
    bpm: [88, 132],
  },
  {
    id: "rainy-cafe",
    name: "Rainy café window",
    line: "Steam on the glass and nowhere to be.",
    families: { jazz: 1, folk: 0.5, ambient: 0.4, rnb: 0.35 },
    hours: [7, 16],
    era: null,
    bpm: [60, 102],
  },
  {
    id: "rooftop",
    name: "Rooftop at golden hour",
    line: "Warm light, the city below and the night just starting.",
    families: { rnb: 1, pop: 0.8, hiphop: 0.75, latin: 0.45, world: 0.4 },
    hours: [16, 21],
    era: [2005, 2100],
    bpm: [88, 126],
  },
  {
    id: "study-desk",
    name: "Late-night study desk",
    line: "One lamp on, headphones in, the world asleep.",
    families: { ambient: 1, classical: 0.45, soundtrack: 0.45, electronic: 0.25, jazz: 0.2 },
    hours: [22, 4],
    era: null,
    bpm: [55, 96],
  },
  {
    id: "beach-bonfire",
    name: "Beach bonfire",
    line: "Sand, sparks and a guitar going round the circle.",
    families: { reggae: 1, folk: 0.75, latin: 0.65, country: 0.25, world: 0.3 },
    hours: [18, 24],
    era: null,
    bpm: [76, 116],
  },
  {
    id: "forest-cabin",
    name: "Forest cabin",
    line: "Pine trees, a wood stove and a slow morning.",
    families: { folk: 1, ambient: 0.55, country: 0.35, classical: 0.2 },
    hours: [6, 12],
    era: null,
    bpm: [58, 106],
  },
  {
    id: "warehouse",
    name: "Warehouse dance floor",
    line: "Strobes, concrete and a kick drum that never stops.",
    families: { dance: 1, electronic: 0.6, hiphop: 0.25 },
    hours: [23, 6],
    era: [1988, 2100],
    bpm: [120, 145],
  },
];

/** Hours in a [from, to) range that may wrap past midnight. @param {[number, number]} range */
export function sceneHours([from, to]) {
  const end = to % 24;
  const out = [from % 24];
  for (let h = (from + 1) % 24; h !== end; h = (h + 1) % 24) out.push(h);
  return out;
}

/** How far outside a range a value sits, scaled so `soft` away scores 0. */
function rangeFit(value, range, soft) {
  if (value == null || !range) return null;
  const [lo, hi] = range;
  if (value >= lo && value <= hi) return 1;
  const dist = value < lo ? lo - value : value - hi;
  return Math.max(0, 1 - dist / soft);
}

/** Median of values weighted by plays. @param {{value: number, plays: number}[]} items */
export function weightedMedian(items) {
  const list = (items || []).filter((i) => Number.isFinite(i.value) && i.plays > 0).sort((a, b) => a.value - b.value);
  const total = list.reduce((sum, i) => sum + i.plays, 0);
  if (!total) return null;
  let run = 0;
  for (const i of list) {
    run += i.plays;
    if (run >= total / 2) return i.value;
  }
  return list[list.length - 1].value;
}

export const SCENE_WEIGHTS = { genre: 0.55, time: 0.2, era: 0.1, tempo: 0.15 };
/** The best scene must beat the runner-up by this factor, and by SCENE_GAP, to be shown. */
export const SCENE_MARGIN = 1.1;
export const SCENE_GAP = 0.05;
export const SCENE_MIN_SCORE = 0.3;

/**
 * Score every scene.
 * @param {{families: Record<string, number>, hours: number[], medianYear: number | null, medianBpm: number | null}} inputs
 */
export function scoreScenes({ families, hours, medianYear, medianBpm }) {
  const totalListens = (hours || []).reduce((a, b) => a + b, 0);
  return SCENES.map((scene) => {
    let genre = 0;
    for (const [f, w] of Object.entries(scene.families)) genre += (families?.[f] || 0) * w;
    genre = Math.min(1, genre);
    const hrs = sceneHours(scene.hours);
    const inHours = totalListens ? hrs.reduce((sum, h) => sum + (hours[h] || 0), 0) / totalListens : 0;
    const expected = hrs.length / 24;
    const time = totalListens ? Math.min(1, inHours / Math.min(1, expected * 2)) : 0;
    const era = scene.era ? rangeFit(medianYear, scene.era, 15) : null;
    const tempo = rangeFit(medianBpm, scene.bpm, 20);
    const parts = [
      [SCENE_WEIGHTS.genre, genre],
      [SCENE_WEIGHTS.time, time],
      [SCENE_WEIGHTS.era, era],
      [SCENE_WEIGHTS.tempo, tempo],
    ].filter(([, v]) => v != null);
    const weight = parts.reduce((sum, [w]) => sum + w, 0);
    const score = parts.reduce((sum, [w, v]) => sum + w * v, 0) / weight;
    return {
      ...scene,
      score: Math.round(score * 1000) / 1000,
      parts: { genre, time, era, tempo, inHours },
    };
  }).sort((a, b) => b.score - a.score);
}

/**
 * The winning scene, or null when no scene clearly wins.
 * @param {ReturnType<typeof scoreScenes>} scored
 */
export function pickScene(scored) {
  const [best, next] = scored || [];
  if (!best || best.score < SCENE_MIN_SCORE || best.parts.genre < 0.15) return null;
  if (next && (best.score < next.score * SCENE_MARGIN || best.score - next.score < SCENE_GAP)) return null;
  return { ...best, runnerUp: next || null };
}
