// Small formatting helpers shared by the Year in Music page, story and sheets.

import { MONTH_NAMES, MONTH_SHORT } from "../shared/stats/year.js";

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function formatNumber(value) {
  return Number(value || 0).toLocaleString("en-US");
}

export function formatPercent(fraction, digits = 0) {
  const pct = Number(fraction || 0) * 100;
  if (pct > 0 && pct < 1 && digits === 0) return "<1%";
  return `${pct.toFixed(digits)}%`;
}

export function truncate(str, maxLength = 22) {
  if (!str) return "";
  const s = String(str).trim();
  if (s.length <= maxLength) return s;
  return `${s.slice(0, maxLength).trimEnd()}…`;
}

/** Drop bracketed extras such as "(Remastered 2011)" for display. */
export function cleanTitle(str) {
  if (!str) return "";
  const cleaned = String(str).replace(/\s*\([^)]*\)/g, "").trim();
  return cleaned || String(str).trim();
}

/** "Mar 14" (or "Mar 14, 21:05" with time) for a timestamp in a time zone. */
export function formatDate(tsSec, tz, { time = false, year = false } = {}) {
  if (!Number.isFinite(tsSec)) return "—";
  const opts = { month: "short", day: "numeric", timeZone: tz || undefined };
  if (year) opts.year = "numeric";
  if (time) {
    opts.hour = "2-digit";
    opts.minute = "2-digit";
    opts.hourCycle = "h23";
  }
  try {
    return new Intl.DateTimeFormat("en-US", opts).format(new Date(tsSec * 1000));
  } catch {
    return new Date(tsSec * 1000).toDateString();
  }
}

/** "3 December" (or "3 December 2026") for a timestamp in a time zone. */
export function formatLongDate(tsSec, tz, { year = false } = {}) {
  if (!Number.isFinite(tsSec)) return "—";
  const opts = { day: "numeric", month: "long", timeZone: tz || undefined };
  if (year) opts.year = "numeric";
  try {
    return new Intl.DateTimeFormat("en-GB", opts).format(new Date(tsSec * 1000));
  } catch {
    return new Date(tsSec * 1000).toDateString();
  }
}

/** "16 Sep 2026" from an ISO date or a timestamp in seconds. */
export function formatDay(value) {
  const d = typeof value === "number" ? new Date(value * 1000) : new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function monthName(index, short = false) {
  if (!(index >= 0)) return "—";
  return (short ? MONTH_SHORT : MONTH_NAMES)[index] || "—";
}

export function hoursText(minutes) {
  const h = Math.round(Number(minutes || 0) / 60);
  return `${formatNumber(h)} ${h === 1 ? "hour" : "hours"}`;
}

export function plural(n, one, many = `${one}s`) {
  return `${formatNumber(n)} ${n === 1 ? one : many}`;
}

/** Lowercase, drop brackets and punctuation: for matching names across services. */
export function normalizeMatch(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/\s*\([^)]*\)/g, "")
    .replace(/\s*\[[^\]]*\]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Inline SVG sparkline for 12 monthly values. */
export function sparklineSvg(values, { highlight = -1, width = 240, height = 56, label = "" } = {}) {
  const max = Math.max(1, ...values);
  const step = width / Math.max(1, values.length - 1);
  const pts = values.map((v, i) => [i * step, height - 6 - (v / max) * (height - 12)]);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const area = `${line} L${width} ${height} L0 ${height} Z`;
  const dot = highlight >= 0 && pts[highlight]
    ? `<circle cx="${pts[highlight][0].toFixed(1)}" cy="${pts[highlight][1].toFixed(1)}" r="4.5" class="spark-dot" fill="currentColor" />`
    : "";
  // Colors are also set as attributes: CSS wins on the page, and image and
  // video exports, which can drop class styles on SVG, still get them.
  return `<svg class="sparkline" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(label)}">
    <path d="${area}" class="spark-area" fill="currentColor" fill-opacity="0.16" />
    <path d="${line}" class="spark-line" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />
    ${dot}
  </svg>`;
}
