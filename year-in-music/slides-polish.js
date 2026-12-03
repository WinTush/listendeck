// Phase 4 stories: "Where you listened" and "Year in a Title".

import { whereInfo, titleInfo } from "./who.js";
import { dataNotes } from "./math.js";
import { e, listJoin } from "./slide-kit.js";
import { formatNumber, formatPercent, plural, truncate } from "./util.js";

const pendingSlide = (kicker, text) => () =>
  `<div class="ys ys-pending"><p class="ys-kicker">${e(kicker)}</p><div class="ys-spinner" aria-hidden="true"></div><p class="ys-lede">${e(text)}</p></div>`;

const CLUB_WORDS = { night: "after midnight", morning: "in the morning", afternoon: "in the afternoon", evening: "in the evening" };

/* Where you listened ------------------------------------------------- */

export function whereSlide(ctx) {
  const info = whereInfo(ctx);
  const services = info.lead === "services";
  const list = (services ? info.services : info.clients) || [];
  const top = list.slice(0, 6);
  const max = Math.max(1, ...top.map((x) => x.plays));
  const coverage = services ? info.serviceCoverage : info.clientCoverage;
  const players = services ? info.clients.slice(0, 3).map((c) => c.name) : [];
  return {
    id: "where",
    label: "where-you-listened",
    duration: 8000,
    status: info.status,
    version: top.map((x) => `${x.name}:${x.plays}`).join("|"),
    math:
      info.status === "ready"
        ? () => ({
            title: "Where you listened",
            subtitle: services ? "Music services named in your listens" : "Players and scrobblers named in your listens",
            rule: "ListenBrainz listens don't record the playlist or album a song was played from. Some scrobblers add the music service or the player, and this story counts those. Shares are of all your listens, including the ones that say nothing.",
            rows: [
              ...info.services.slice(0, 8).map((s) => [s.name, `${formatNumber(s.plays)} listens · ${formatPercent(s.share)}`]),
              ...info.clients.slice(0, 5).map((c) => [`Sent by ${c.name}`, `${formatNumber(c.plays)} listens · ${formatPercent(c.share)}`]),
            ],
            notes: [
              `${formatPercent(info.serviceCoverage)} of your listens name a music service, and ${formatPercent(info.clientCoverage)} name the player or scrobbler.`,
              `The story shows only when at least 20% of listens say where they came from.`,
              ...dataNotes(ctx.store, ctx.model, { hideKids: false }),
            ],
          })
        : null,
    render: () => `
      <div class="ys ys-where">
        <p class="ys-kicker">Where you listened</p>
        <h2 class="ys-title ys-title--small">${e(
          services
            ? top.length > 1
              ? `Mostly ${top[0].name}, then ${top[1].name}`
              : `All on ${top[0]?.name || ""}`
            : `Sent by ${top[0]?.name || ""}${top.length > 1 ? ` and ${plural(top.length - 1, "other")}` : ""}`
        )}</h2>
        <ol class="ys-countries ys-where-list">${top
          .map(
            (x) => `<li>
            <span class="ys-where-badge" aria-hidden="true">${e(x.name.slice(0, 1).toUpperCase())}</span>
            <span class="ys-country-meta"><strong>${e(truncate(x.name, 24))}</strong><span>${e(plural(x.plays, "listen"))}</span></span>
            <span class="ys-country-bar"><span style="width:${Math.round((x.plays / max) * 100)}%"></span></span>
            <span class="ys-country-pct">${e(formatPercent(x.share))}</span>
          </li>`
          )
          .join("")}</ol>
        <p class="ys-scene-mood">${e(
          `${formatPercent(coverage)} of your listens say where they came from.${players.length ? ` Sent by ${listJoin(players)}.` : ""}`
        )}</p>
      </div>`,
    alt: () =>
      `Where I listened in ${ctx.model.year}: ${top.map((x) => `${x.name} (${formatPercent(x.share)})`).join(", ")}. ${formatPercent(coverage)} of my listens say where they came from.`,
  };
}

/* Year in a Title ---------------------------------------------------- */

export function titleSlide(ctx) {
  const info = titleInfo(ctx);
  const facts = info.facts || {};
  const because = info.status === "ready" ? titleBecause(facts) : "";
  return {
    id: "year-title",
    label: "year-in-a-title",
    duration: 7000,
    status: info.status,
    version: info.title || "",
    math:
      info.status === "ready"
        ? () => ({
            title: "Your year in a title",
            subtitle: info.title,
            rule: "A title made from three facts about your year: your top genre, your busiest time of day and the median release year of the songs you played. The wording is picked from your username, so it stays the same each time you look.",
            rows: [
              ["Top genre", facts.genre],
              ["Busiest time of day", `${CLUB_WORDS[facts.club] || facts.club} · ${formatPercent(facts.clubShare)} of listens`],
              ["Median release year", facts.medianYear ? String(facts.medianYear) : "Not known"],
            ],
            notes: dataNotes(ctx.store, ctx.model, { hideKids: ctx.hideKids }),
          })
        : null,
    render:
      info.status !== "ready"
        ? pendingSlide("Your year in a title", "Writing it…")
        : () => `
      <div class="ys ys-yeartitle">
        <p class="ys-kicker">If your year were a title</p>
        <div class="ys-yeartitle-card">
          <span class="ys-yeartitle-rule" aria-hidden="true"></span>
          <h2 class="ys-yeartitle-text">${e(info.title)}</h2>
          <span class="ys-yeartitle-rule" aria-hidden="true"></span>
          <p class="ys-yeartitle-by">@${e(ctx.username)} · ${ctx.model.year}</p>
        </div>
        <p class="ys-lede">${e(because)}</p>
      </div>`,
    alt: () => `My ${ctx.model.year} in a title: "${info.title}". ${because}`,
  };
}

/** One line on what the title was made from, for the slide and the page. */
export function titleBecause(facts) {
  const bits = [`your top genre (${facts.genre})`, `your busiest hours (${CLUB_WORDS[facts.club] || facts.club})`];
  if (facts.medianYear) bits.push(`the age of your songs (around ${facts.medianYear})`);
  return `Made from ${listJoin(bits)}.`;
}
