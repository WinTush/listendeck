// Charts drawn as inline SVG for the "who you are" stories and the long
// page: the genre clock, artist evolution, and listening activity by day.

import { MONTH_SHORT, HOUR_BLOCKS } from "../shared/stats/year.js";
import { e } from "./slide-kit.js";
import { formatNumber, truncate } from "./util.js";

const f1 = (n) => (Math.round(n * 10) / 10).toString();

// Image and video exports drop class styles on SVG children, so each label
// also carries its look as attributes. On the live page the CSS still wins.
const FONT = `font-family="Onest, sans-serif"`;
const GENRE_TEXT = `${FONT} font-size="17" font-weight="800" fill="#fff"`;
const HOURS_TEXT = `${FONT} font-size="11" fill="rgba(255,255,255,0.75)"`;
const TICK_TEXT = `${FONT} font-size="12" font-weight="600" fill="rgba(255,255,255,0.7)"`;
const AXIS_TEXT = `${FONT} font-size="11" fill="currentColor" opacity="0.7"`;

/** Brand-led palette for series; no greens near any streaming brand's. */
export const SERIES_COLORS = ["#ffffff", "#c4b5fd", "#f0abfc", "#fcd34d", "#93c5fd", "#fda4af", "#a5b4fc", "#fdba74", "#67e8f9", "#d8b4fe"];

function arcPath(cx, cy, r0, r1, a0, a1) {
  const p = (r, a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = p(r1, a0);
  const [x1, y1] = p(r1, a1);
  const [x2, y2] = p(r0, a1);
  const [x3, y3] = p(r0, a0);
  return `M${f1(x0)} ${f1(y0)} A${r1} ${r1} 0 ${large} 1 ${f1(x1)} ${f1(y1)} L${f1(x2)} ${f1(y2)} A${r0} ${r0} 0 ${large} 0 ${f1(x3)} ${f1(y3)}Z`;
}

/**
 * A 24-hour clock split into four blocks, each labelled with its top genre.
 * Midnight is at the top.
 * @param {{block: number, listens: number, genres: {name: string, pct: number}[]}[]} blocks
 */
export function genreClockSvg(blocks, { className = "" } = {}) {
  const total = blocks.reduce((sum, b) => sum + b.listens, 0) || 1;
  const fills = ["#312e81", "#7c3aed", "#c4b5fd", "#4f46e5"];
  let out = "";
  blocks.forEach((b, i) => {
    const a0 = (i / 4) * Math.PI * 2 + 0.02;
    const a1 = ((i + 1) / 4) * Math.PI * 2 - 0.02;
    const thick = 34 + 46 * (b.listens / total);
    out += `<path d="${arcPath(160, 160, 150 - thick, 150, a0, a1)}" fill="${fills[i]}" opacity=".95"/>`;
    const mid = (a0 + a1) / 2;
    const lx = 160 + 66 * Math.sin(mid);
    const ly = 160 - 66 * Math.cos(mid);
    const name = b.genres[0]?.name || "—";
    out += `<text x="${f1(lx)}" y="${f1(ly - 4)}" text-anchor="middle" class="ys-clock-genre" ${GENRE_TEXT}>${e(truncate(name, 13))}</text>`;
    out += `<text x="${f1(lx)}" y="${f1(ly + 14)}" text-anchor="middle" class="ys-clock-hours" ${HOURS_TEXT}>${e(HOUR_BLOCKS[i].label)}</text>`;
  });
  const ticks = ["Midnight", "6 am", "Noon", "6 pm"]
    .map((t, i) => {
      const a = (i / 4) * Math.PI * 2;
      return `<text x="${f1(160 + 158 * Math.sin(a) + (i === 1 ? 6 : i === 3 ? -6 : 0))}" y="${f1(160 - 158 * Math.cos(a) + (i === 0 ? -4 : i === 2 ? 14 : 4))}" text-anchor="${
        i === 1 ? "start" : i === 3 ? "end" : "middle"
      }" class="ys-clock-tick" ${TICK_TEXT}>${t}</text>`;
    })
    .join("");
  return `<svg class="ys-clock ${className}" viewBox="-40 -24 400 368" role="img" aria-label="${e(
    blocks.map((b, i) => `${HOUR_BLOCKS[i].label}: ${b.genres.map((g) => g.name).join(", ") || "no tags"}`).join(". ")
  )}">${out}${ticks}</svg>`;
}

/** Who led each month, and the line that sums it up. */
export function evolutionLine(artists, months) {
  const leaders = [];
  for (let m = 0; m < months; m++) {
    let best = null;
    for (const a of artists) if (a.months[m] > 0 && (!best || a.months[m] > best.months[m])) best = a;
    leaders.push(best);
  }
  const named = leaders.filter(Boolean);
  if (!named.length) return "";
  const distinct = Array.from(new Set(named.map((a) => a.name)));
  if (distinct.length === 1) return `${distinct[0]} led every month.`;
  const top = artists[0];
  const firstLed = leaders.findIndex((a) => a && a.name === top.name);
  const firstLeader = named[0].name;
  if (firstLeader !== top.name && firstLed > 0) return `${firstLeader} started the year on top. ${top.name} took over in ${MONTH_SHORT[firstLed]}.`;
  const counts = new Map();
  for (const a of named) counts.set(a.name, (counts.get(a.name) || 0) + 1);
  return `${distinct.length} different artists topped a month. ${top.name} led ${counts.get(top.name) || 0} of them.`;
}

/**
 * Stacked area of each top artist's plays per month.
 * @param {{name: string, months: number[]}[]} artists
 * @param {number} months how many months of the year have passed
 */
export function evolutionSvg(artists, months, { className = "", width = 320, height = 200, labels = true } = {}) {
  const n = Math.max(2, months);
  const totals = new Array(n).fill(0);
  for (const a of artists) for (let m = 0; m < n; m++) totals[m] += a.months[m] || 0;
  const max = Math.max(1, ...totals);
  const x = (m) => (m / (n - 1)) * width;
  const y = (v) => height - (v / max) * (height - 8);
  const base = new Array(n).fill(0);
  let paths = "";
  artists.forEach((a, i) => {
    const top = base.map((b, m) => b + (a.months[m] || 0));
    const upper = top.map((v, m) => `${m ? "L" : "M"}${f1(x(m))} ${f1(y(v))}`).join(" ");
    const lower = base
      .map((v, m) => [m, v])
      .reverse()
      .map(([m, v]) => `L${f1(x(m))} ${f1(y(v))}`)
      .join(" ");
    paths += `<path d="${upper} ${lower} Z" fill="${SERIES_COLORS[i % SERIES_COLORS.length]}" opacity="${f1(0.92 - i * 0.06)}" stroke="rgba(0,0,0,.25)" stroke-width=".6"/>`;
    for (let m = 0; m < n; m++) base[m] = top[m];
  });
  const axis = labels
    ? MONTH_SHORT.slice(0, n)
        .map((m, i) => `<text x="${f1(x(i))}" y="${height + 14}" text-anchor="${i === 0 ? "start" : i === n - 1 ? "end" : "middle"}" class="ys-axis" ${AXIS_TEXT}>${m[0]}</text>`)
        .join("")
    : "";
  return `<svg class="ys-evolution ${className}" viewBox="0 0 ${width} ${height + (labels ? 18 : 0)}" preserveAspectRatio="none" role="img" aria-label="${e(
    `Plays per month for ${artists.map((a) => a.name).join(", ")}`
  )}">${paths}${axis}</svg>`;
}

/**
 * Listens per day as a calendar: one column per week, one row per weekday.
 * @param {number[]} daily listens per day from 1 January
 * @param {string} dayStart "YYYY-01-01"
 */
export function activityCalendarSvg(daily, dayStart, { className = "" } = {}) {
  const start = new Date(`${dayStart}T00:00:00Z`);
  const offset = start.getUTCDay();
  const max = Math.max(1, ...daily);
  const cell = 11;
  const gap = 2;
  const weeks = Math.ceil((daily.length + offset) / 7);
  let rects = "";
  daily.forEach((n, i) => {
    const pos = i + offset;
    const wx = Math.floor(pos / 7);
    const wy = pos % 7;
    const level = n ? 0.18 + 0.82 * Math.sqrt(n / max) : 0;
    const date = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10);
    rects += `<rect x="${wx * (cell + gap)}" y="${wy * (cell + gap) + 14}" width="${cell}" height="${cell}" rx="2" class="${
      n ? "is-on" : "is-off"
    }" style="${n ? `fill-opacity:${f1(level)}` : ""}"><title>${date}: ${formatNumber(n)} listens</title></rect>`;
  });
  const width = weeks * (cell + gap);
  let months = "";
  for (let m = 0; m < 12; m++) {
    const first = Date.UTC(start.getUTCFullYear(), m, 1);
    const i = Math.round((first - start.getTime()) / 86400000);
    if (i < 0 || i >= daily.length) continue;
    const x = Math.floor((i + offset) / 7) * (cell + gap);
    // A label that would run off the right edge ends at the edge instead.
    const atEdge = x + 3 * (cell + gap) > width;
    months += `<text x="${atEdge ? width : x}" y="10" class="ys-axis" ${AXIS_TEXT}${atEdge ? ' text-anchor="end"' : ""}>${MONTH_SHORT[m]}</text>`;
  }
  return `<svg class="ys-activity ${className}" viewBox="0 0 ${width} ${7 * (cell + gap) + 14}" role="img" aria-label="Listens per day this year">${months}${rects}</svg>`;
}
