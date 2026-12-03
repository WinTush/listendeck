// Group Recap: 2 to 6 ListenBrainz users side by side, with badges, a quiz,
// the artists they share and everyone's Ear Age. The names live in the URL
// (?users=a,b,c) so a group link opens the same recap for everyone, and
// nothing about the group is stored on a server.

import { EVENTS, trackEvent } from "../shared/analytics.js";
import { listenbrainz } from "../shared/api.js";
import { CACHE_TTL_WRAPPED, getCache, setCache } from "../shared/storage.js";
import { extractMember, groupBadges, groupQuiz, parseGroupNames, sharedArtists, GROUP_MAX, GROUP_MIN } from "../shared/stats/group.js";
import { getYearWindow } from "./data.js";
import { copyText } from "./share.js";
import { initials } from "./slide-kit.js";
import { escapeHtml as e, formatNumber, formatPercent, plural, truncate } from "./util.js";

const CACHE_VERSION = 1;
const AVATAR_COLORS = [
  ["#7c3aed", "#4f46e5"],
  ["#db2777", "#f97316"],
  ["#0891b2", "#2563eb"],
  ["#5b52b6", "#c026d3"],
  ["#ca8a04", "#dc2626"],
  ["#9333ea", "#db2777"],
];

const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

const state = {
  year: getYearWindow().year,
  names: /** @type {string[]} */ ([]),
  members: /** @type {any[]} */ ([]),
  run: 0,
  quiz: { questions: /** @type {any[]} */ ([]), index: 0, score: 0, picked: "" },
};

/* Data ---------------------------------------------------------------- */

async function loadMember(name) {
  const cacheKey = `group:v${CACHE_VERSION}:${state.year}:${name.toLowerCase()}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;
  // A missing stat is fine (ListenBrainz answers "no content" until it has
  // computed one); a missing user is not.
  const soft = (promise) =>
    promise.catch((err) => {
      if (err?.status === 404) throw err;
      return null;
    });
  try {
    const artists = await soft(listenbrainz.getUserStatsArtists(name, { count: 100 }));
    const recordings = await soft(listenbrainz.getUserStatsRecordings(name, { count: 10 }));
    const activity = await soft(listenbrainz.getUserListeningActivity(name));
    const daily = await soft(listenbrainz.getUserDailyActivity(name));
    const era = await soft(listenbrainz.getUserEraActivity(name));
    const member = extractMember(name, { artists, recordings, activity, daily, era }, state.year);
    if (member.status === "ok") setCache(cacheKey, member, CACHE_TTL_WRAPPED);
    return member;
  } catch (err) {
    return { name, status: err?.status === 404 ? "not_found" : "error" };
  }
}

/* Rendering ----------------------------------------------------------- */

function card(id, title, body, { wide = false, foot = "" } = {}) {
  return `<section class="chart-card yim-insight yim-who yim-group-card${wide ? " is-wide" : ""}" id="${id}">
    <div class="yim-card-head"><h2>${e(title)}<span class="logo-dot">.</span></h2></div>
    <div class="yim-insight-body">${body}${foot ? `<p class="yim-insight-foot">${e(foot)}</p>` : ""}</div>
  </section>`;
}

function avatar(name, index) {
  const [a, b] = AVATAR_COLORS[index % AVATAR_COLORS.length];
  return `<span class="yim-group-avatar" style="background:linear-gradient(135deg, ${a}, ${b})" aria-hidden="true">${e(initials(name))}</span>`;
}

function memberTile(m, index) {
  const yearLink = `/year-in-music/result.html?user=${encodeURIComponent(m.name)}`;
  if (m.status === "loading" || m.status === undefined) {
    return `<li class="yim-group-member is-loading">${avatar(m.name, index)}<div><strong>@${e(m.name)}</strong><span><span class="yim-mini-spinner" aria-hidden="true"></span>Loading…</span></div></li>`;
  }
  if (m.status === "not_found") {
    return `<li class="yim-group-member is-missing">${avatar(m.name, index)}<div><strong>@${e(m.name)}</strong><span>No ListenBrainz user has that name.</span></div></li>`;
  }
  if (m.status === "error") {
    return `<li class="yim-group-member is-missing">${avatar(m.name, index)}<div><strong>@${e(m.name)}</strong><span>ListenBrainz didn't answer. Try again in a minute.</span></div></li>`;
  }
  if (m.status === "no_stats") {
    return `<li class="yim-group-member is-missing">${avatar(m.name, index)}<div><strong>@${e(m.name)}</strong><span>ListenBrainz has no ${state.year} stats for them yet.</span></div></li>`;
  }
  const facts = [
    m.listens != null ? `${formatNumber(m.listens)} listens` : "",
    m.artists[0] ? `Top artist ${m.artists[0].name}` : "",
    m.topSong ? `Top song ${m.topSong.title}` : "",
    m.earAge != null ? `Ear Age ${m.earAge}` : "",
  ].filter(Boolean);
  return `<li class="yim-group-member">
    ${avatar(m.name, index)}
    <div>
      <strong>@${e(m.name)}</strong>
      <span>${facts.map((f) => e(truncate(f, 44))).join("<br>")}</span>
      <a class="yim-group-open" href="${e(yearLink)}">Open their year</a>
    </div>
  </li>`;
}

function membersCard() {
  return card(
    "groupMembers",
    "The group",
    `<ol class="yim-group-members">${state.members.map(memberTile).join("")}</ol>`,
    { wide: true }
  );
}

function badgesCard(ok) {
  const badges = groupBadges(ok);
  const body = badges.length
    ? `<ul class="yim-group-badges">${badges
        .map(
          (b) => `<li class="yim-group-badge" data-badge="${e(b.id)}">
          <span class="yim-group-badge-name">${e(b.name)}</span>
          <strong>${b.winners.map((w) => `@${e(w)}`).join(" and ")}</strong>
          <span>${e(b.detail)}</span>
        </li>`
        )
        .join("")}</ul>`
    : `<p class="yim-insight-empty">Everyone is too close to call.</p>`;
  return card("groupBadges", "Badges", body, { foot: "Night owl and early bird use hours in UTC, as ListenBrainz counts them." });
}

function sharedCard(ok) {
  const shared = sharedArtists(ok, 10);
  const body = shared.length
    ? `<ol class="yim-who-songs yim-group-shared">${shared
        .map(
          (a, i) => `<li>
          <span class="yim-who-rank">${i + 1}</span>
          <span class="yim-who-main"><strong>${e(truncate(a.name, 40))}</strong><span>${a.fans
            .map((f) => `@${e(f.name)} ${formatNumber(f.plays)}`)
            .join(" · ")}</span></span>
        </li>`
        )
        .join("")}</ol>`
    : `<p class="yim-insight-empty">No artist is in two people's top 100. That's a varied group.</p>`;
  return card("groupShared", "Artists you share", body, { foot: "From each person's top 100 artists this year." });
}

function earsCard(ok) {
  const rows = ok.filter((m) => m.earAge != null).sort((a, b) => b.earAge - a.earAge);
  if (!rows.length) return card("groupEars", "Everyone's Ear Age", `<p class="yim-insight-empty">ListenBrainz has no release years for this group yet.</p>`);
  const body = `<ol class="yim-group-ears">${rows
    .map(
      (m) => `<li>
        <span class="yim-who-main"><strong>@${e(m.name)}</strong><span>${e(`Mostly music from ${m.earFrom} to ${m.earTo}`)}</span></span>
        <span class="yim-group-ear">${m.earAge}</span>
      </li>`
    )
    .join("")}</ol>`;
  return card("groupEars", "Everyone's Ear Age", body, { foot: "Ear Age: how old you'd be if the music you played most came out when you were 18." });
}

function quizCard() {
  const { questions, index, score, picked } = state.quiz;
  if (!questions.length) return card("groupQuiz", "Quiz", `<p class="yim-insight-empty">Not enough in common to ask about yet.</p>`, { wide: true });
  if (index >= questions.length) {
    return card(
      "groupQuiz",
      "Quiz",
      `<div class="yim-quiz">
        <p class="yim-quiz-progress">Done</p>
        <p class="yim-quiz-question">You got ${score} of ${questions.length}.</p>
        <button type="button" class="yim-quiz-next" data-quiz="again">Play again</button>
      </div>`,
      { wide: true }
    );
  }
  const q = questions[index];
  const options = q.options
    .map((name) => {
      let cls = "";
      if (picked) cls = name === q.answer ? " is-right" : name === picked ? " is-wrong" : " is-dim";
      return `<button type="button" class="yim-quiz-option${cls}" data-quiz="pick" data-name="${e(name)}" ${picked ? "disabled" : ""}>@${e(name)}</button>`;
    })
    .join("");
  const reveal = picked
    ? `<p class="yim-quiz-reveal" role="status">${picked === q.answer ? "Right." : `It's @${e(q.answer)}.`} ${e(q.reveal)}</p>
       <button type="button" class="yim-quiz-next" data-quiz="next">${index + 1 < questions.length ? "Next question" : "See your score"}</button>`
    : "";
  return card(
    "groupQuiz",
    "Quiz",
    `<div class="yim-quiz">
      <p class="yim-quiz-progress">Question ${index + 1} of ${questions.length} · ${plural(score, "point")}</p>
      <p class="yim-quiz-question">${e(q.question)}</p>
      <div class="yim-quiz-options">${options}</div>
      ${reveal}
    </div>`,
    { wide: true }
  );
}

function oldestDate(ok) {
  const times = ok.map((m) => m.lastUpdated).filter((t) => t > 0);
  if (!times.length) return "";
  return new Date(Math.min(...times) * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function render() {
  const ok = state.members.filter((m) => m.status === "ok");
  const loadingNow = state.members.some((m) => m.status === "loading");
  const parts = [membersCard()];
  if (!loadingNow) {
    if (ok.length >= GROUP_MIN) parts.push(quizCard(), badgesCard(ok), sharedCard(ok), earsCard(ok));
    else parts.push(card("groupNeedMore", "Not enough people", `<p class="yim-insight-empty">A Group Recap needs at least ${GROUP_MIN} people with ${state.year} stats on ListenBrainz.</p>`, { wide: true }));
  }
  $("groupGrid").innerHTML = parts.join("");
  const date = oldestDate(ok);
  $("groupStatus").textContent = loadingNow
    ? `Loading ${state.members.filter((m) => m.status !== "loading").length + 1} of ${state.members.length}…`
    : `${plural(ok.length, "person", "people")}${date ? ` · ListenBrainz stats from ${date}` : ""}`;
}

/* Flow ---------------------------------------------------------------- */

async function start(names) {
  const run = ++state.run;
  state.names = names;
  state.members = names.map((name) => ({ name, status: "loading" }));
  state.quiz = { questions: [], index: 0, score: 0, picked: "" };
  $("groupResult").hidden = false;
  render();
  for (let i = 0; i < names.length; i++) {
    const member = await loadMember(names[i]);
    if (run !== state.run) return;
    state.members[i] = member;
    render();
  }
  const ok = state.members.filter((m) => m.status === "ok");
  state.quiz.questions = groupQuiz(ok, String(state.year));
  render();
  trackEvent(EVENTS.SEARCH_SUBMIT, { tool: "year_in_music_group", size: names.length });
}

function namesFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return parseGroupNames(params.get("users") || "").names;
}

function setUrl(names) {
  const url = new URL(window.location.href);
  url.searchParams.set("users", names.join(","));
  window.history.pushState({}, "", url);
}

function init() {
  const form = $("groupForm");
  const input = /** @type {HTMLInputElement} */ ($("groupUsers"));
  const error = $("groupError");
  const fromUrl = namesFromUrl();
  input.value = fromUrl.join(", ");

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const { names, extra, invalid } = parseGroupNames(input.value);
    error.textContent = "";
    if (invalid.length) {
      error.textContent = `${invalid.map((n) => `"${n}"`).join(", ")} can't be a ListenBrainz username.`;
      return;
    }
    if (names.length < GROUP_MIN) {
      error.textContent = `Add at least ${GROUP_MIN} usernames.`;
      return;
    }
    if (extra) error.textContent = `A group has up to ${GROUP_MAX} people, so the first ${GROUP_MAX} are used.`;
    input.value = names.join(", ");
    setUrl(names);
    start(names);
  });

  $("groupGrid").addEventListener("click", (ev) => {
    const btn = /** @type {HTMLElement} */ (ev.target).closest("[data-quiz]");
    if (!btn) return;
    const quiz = state.quiz;
    const act = btn.getAttribute("data-quiz");
    if (act === "pick" && !quiz.picked) {
      quiz.picked = btn.getAttribute("data-name") || "";
      if (quiz.picked === quiz.questions[quiz.index]?.answer) quiz.score += 1;
    } else if (act === "next") {
      quiz.index += 1;
      quiz.picked = "";
    } else if (act === "again") {
      state.quiz = { questions: quiz.questions, index: 0, score: 0, picked: "" };
    }
    render();
    $("groupQuiz")?.querySelector("button:not([disabled])")?.focus({ preventScroll: true });
  });

  $("groupCopyLink").addEventListener("click", async () => {
    const ok = await copyText(window.location.href);
    $("groupCopyLink").textContent = ok ? "Link copied" : "Copy failed";
    setTimeout(() => ($("groupCopyLink").textContent = "Copy group link"), 2000);
  });

  window.addEventListener("popstate", () => {
    const names = namesFromUrl();
    input.value = names.join(", ");
    if (names.length >= GROUP_MIN) start(names);
  });

  if (fromUrl.length >= GROUP_MIN) start(fromUrl);
  else if (fromUrl.length) input.focus();
}

init();
