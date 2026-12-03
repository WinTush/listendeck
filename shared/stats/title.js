// "Year in a Title": a made-up title for the year, built from three facts:
// the top genre, the busiest time of day and the median release year of the
// songs played. Which wording is used is picked from the username, so the
// same person always gets the same title for the same facts.

/** @type {Record<string, {after: string, plural: string}>} */
const TIME_WORDS = {
  night: { after: "After Midnight", plural: "Midnights" },
  morning: { after: "Before Noon", plural: "Mornings" },
  afternoon: { after: "in the Afternoon", plural: "Afternoons" },
  evening: { after: "After Dark", plural: "Evenings" },
};

const DECADE_WORDS = {
  1950: "Fifties",
  1960: "Sixties",
  1970: "Seventies",
  1980: "Eighties",
  1990: "Nineties",
};

/** "Eighties" for 1983, "2010s" for 2014, "" when there's no year. */
export function decadeWord(year) {
  if (!Number.isFinite(year) || year < 1900) return "";
  const decade = Math.floor(year / 10) * 10;
  return DECADE_WORDS[decade] || `${decade}s`;
}

/** A small stable hash, so a username always picks the same wording. */
export function stableHash(text) {
  let h = 2166136261;
  for (const ch of String(text)) {
    h ^= ch.codePointAt(0) || 0;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function titleCase(text) {
  return String(text)
    .split(/(\s+|-)/)
    .map((w) => (/^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w))
    .join("");
}

/**
 * @param {{genre?: string, club?: string, medianYear?: number | null, year: number, seed?: string}} facts
 * @returns {{title: string, parts: {genre: string, time: string, era: string}} | null}
 */
export function yearTitle({ genre, club, medianYear, year, seed = "" }) {
  const g = genre ? titleCase(genre) : "";
  const time = club ? TIME_WORDS[club] : null;
  if (!g || !time) return null;
  const decade = decadeWord(medianYear ?? NaN);
  const age = Number.isFinite(medianYear) ? year - Number(medianYear) : null;
  /** @type {string[]} */
  const options = [`${g} ${time.after}`, `${time.plural} of ${g}`];
  if (decade && age !== null && age >= 15) {
    options.push(`${decade} ${g}, ${time.after}`, `The ${decade} Never Ended`, `${time.plural} in the ${decade}`);
  } else if (age !== null && age <= 3) {
    options.push(`Brand-New ${g} ${time.after}`, `${time.plural} of New ${g}`);
  }
  const title = options[stableHash(`${seed}:${year}`) % options.length];
  return {
    title,
    parts: { genre: g, time: time.after.replace(/^in the /, "the ").toLowerCase(), era: decade },
  };
}
