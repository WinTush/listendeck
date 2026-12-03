// Time helpers shared by the caching server and the browser.
// Listens are cached in UTC months; periods (day, month, year) are read in the
// listener's IANA time zone.

/** Seconds a time zone can be ahead of or behind UTC (UTC+14 / UTC-12). */
export const MAX_TZ_OFFSET_SEC = 14 * 3600;

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** @param {number} tsSec */
export function monthOf(tsSec) {
  const d = new Date(tsSec * 1000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** @param {string} month */
export function isMonth(month) {
  return typeof month === "string" && MONTH_RE.test(month);
}

/** @param {string} month */
export function monthStart(month) {
  const [y, m] = month.split("-").map(Number);
  return Date.UTC(y, m - 1, 1) / 1000;
}

/** First second after the month. @param {string} month */
export function monthEnd(month) {
  const [y, m] = month.split("-").map(Number);
  return Date.UTC(y, m, 1) / 1000;
}

/** @param {string} month */
export function nextMonth(month) {
  return monthOf(monthEnd(month));
}

/** @param {string} month */
export function prevMonth(month) {
  return monthOf(monthStart(month) - 1);
}

/**
 * Months from `from` to `to`, inclusive, oldest first.
 * @param {string} from
 * @param {string} to
 */
export function monthRange(from, to) {
  const out = [];
  for (let m = from; m <= to; m = nextMonth(m)) out.push(m);
  return out;
}

const formatterCache = new Map();
const offsetCache = new Map();

function getFormatter(tz) {
  let fmt = formatterCache.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatterCache.set(tz, fmt);
  }
  return fmt;
}

/** @param {string} tz */
export function isValidTimeZone(tz) {
  if (typeof tz !== "string" || !tz || tz.length > 64) return false;
  try {
    getFormatter(tz);
    return true;
  } catch {
    return false;
  }
}

/**
 * Offset of `tz` from UTC at `tsSec`, in seconds. Offsets only change on
 * 15-minute boundaries, so results are cached per 15-minute block.
 * @param {number} tsSec
 * @param {string} tz
 */
export function tzOffsetSec(tsSec, tz) {
  if (tz === "UTC" || tz === "Etc/UTC") return 0;
  let cache = offsetCache.get(tz);
  if (!cache) {
    cache = new Map();
    offsetCache.set(tz, cache);
  }
  const block = Math.floor(tsSec / 900);
  const hit = cache.get(block);
  if (hit !== undefined) return hit;
  const at = block * 900;
  const parts = {};
  for (const p of getFormatter(tz).formatToParts(new Date(at * 1000))) {
    if (p.type !== "literal") parts[p.type] = Number(p.value);
  }
  const local = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute, parts.second) / 1000;
  const offset = local - at;
  if (cache.size > 50000) cache.clear();
  cache.set(block, offset);
  return offset;
}

/**
 * Local calendar fields for a timestamp in a time zone.
 * @param {number} tsSec
 * @param {string} tz
 */
export function localParts(tsSec, tz) {
  const local = tsSec + tzOffsetSec(tsSec, tz);
  const d = new Date(local * 1000);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    weekday: d.getUTCDay(),
    dayIndex: Math.floor(local / 86400),
  };
}

/** @param {number} dayIndex */
export function dayIndexToDate(dayIndex) {
  return new Date(dayIndex * 86400000).toISOString().slice(0, 10);
}

/**
 * UTC timestamp of local midnight on a date in a time zone.
 * @param {number} year
 * @param {number} month 1-12
 * @param {number} day
 * @param {string} tz
 */
export function localMidnightUtc(year, month, day, tz) {
  const guess = Date.UTC(year, month - 1, day) / 1000;
  const first = guess - tzOffsetSec(guess, tz);
  return guess - tzOffsetSec(first, tz);
}

const PERIOD_PATTERNS = {
  day: /^(\d{4})-(\d{2})-(\d{2})$/,
  month: /^(\d{4})-(\d{2})$/,
  year: /^(\d{4})$/,
};

/**
 * UTC window [startTs, endTs) of a local day, month or year.
 * @param {"day"|"month"|"year"} period
 * @param {string} start "2026-03-14", "2026-03" or "2026"
 * @param {string} tz
 * @returns {{startTs: number, endTs: number} | null}
 */
export function periodWindow(period, start, tz) {
  const re = PERIOD_PATTERNS[period];
  if (!re) return null;
  const m = re.exec(String(start));
  if (!m) return null;
  const y = Number(m[1]);
  const mo = m[2] ? Number(m[2]) : 1;
  const d = m[3] ? Number(m[3]) : 1;
  if (y < 1970 || y > 9999 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCMonth() !== mo - 1) return null;
  let next;
  if (period === "day") next = new Date(Date.UTC(y, mo - 1, d + 1));
  else if (period === "month") next = new Date(Date.UTC(y, mo, 1));
  else next = new Date(Date.UTC(y + 1, 0, 1));
  return {
    startTs: localMidnightUtc(y, mo, d, tz),
    endTs: localMidnightUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), tz),
  };
}
