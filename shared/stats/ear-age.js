// Ear Age: how old your ears sound, from the release years of what you played.
// Our own formula: find the 5-year window of release years with the most
// listens, then Ear Age = this year - the window's middle year + 18 (people
// tend to bond hardest with music from their late teens), kept within 13-80.

export const EAR_AGE_MIN = 13;
export const EAR_AGE_MAX = 80;
export const EAR_AGE_OFFSET = 18;
export const EAR_AGE_WINDOW = 5;

/** Year from "YYYY", "YYYY-MM" or "YYYY-MM-DD"; null when missing or odd. */
export function releaseYearOf(value) {
  if (value == null) return null;
  const m = /^(\d{4})/.exec(String(value));
  if (!m) return null;
  const y = Number(m[1]);
  return y >= 1900 && y <= 2100 ? y : null;
}

/**
 * Listens per original release year for the recordings we have years for.
 * @param {{mbid: string, plays: number}[]} recordings
 * @param {Record<string, number>} years release year by recording MBID
 */
export function releaseYearCounts(recordings, years) {
  /** @type {Record<string, number>} */
  const counts = {};
  let covered = 0;
  let total = 0;
  for (const { mbid, plays } of recordings || []) {
    total += plays;
    const y = years?.[mbid];
    if (!y) continue;
    counts[y] = (counts[y] || 0) + plays;
    covered += plays;
  }
  return { counts, covered, total };
}

/**
 * Ear Age from listens per release year.
 * @param {Record<string|number, number>} counts listens by release year
 * @param {number} refYear the year being described
 */
export function earAge(counts, refYear) {
  const entries = Object.entries(counts || {})
    .map(([y, n]) => /** @type {[number, number]} */ ([Number(y), Number(n)]))
    .filter(([y, n]) => Number.isFinite(y) && y > 1800 && y <= refYear && n > 0);
  if (!entries.length) return null;
  const byYear = new Map(entries);
  const total = entries.reduce((sum, [, n]) => sum + n, 0);
  const minYear = Math.min(...entries.map(([y]) => y));
  const maxYear = Math.max(...entries.map(([y]) => y));

  // Windows never reach past the reference year: there are no future releases.
  let best = null;
  const lastStart = Math.min(maxYear, refYear - (EAR_AGE_WINDOW - 1));
  for (let start = minYear - (EAR_AGE_WINDOW - 1); start <= lastStart; start++) {
    let sum = 0;
    for (let y = start; y < start + EAR_AGE_WINDOW; y++) sum += byYear.get(y) || 0;
    // Ties go to the more recent window.
    if (!best || sum >= best.plays) best = { from: start, to: start + EAR_AGE_WINDOW - 1, plays: sum };
  }
  const middle = best.from + Math.floor(EAR_AGE_WINDOW / 2);
  const raw = refYear - middle + EAR_AGE_OFFSET;
  const age = Math.max(EAR_AGE_MIN, Math.min(EAR_AGE_MAX, raw));

  const peakYear = entries.slice().sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];

  return {
    age,
    raw,
    middle,
    from: best.from,
    to: best.to,
    windowPlays: best.plays,
    windowShare: best.plays / total,
    total,
    peakYear,
    minYear,
    maxYear,
  };
}

/**
 * "older", "younger" or "same" for this year's ears against last year's.
 * @param {{age: number} | null} current
 * @param {{age: number} | null} previous
 */
export function compareEars(current, previous) {
  if (!current || !previous) return null;
  if (current.age > previous.age) return "older";
  if (current.age < previous.age) return "younger";
  return "same";
}
