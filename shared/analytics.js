const UMAMI_SCRIPT_URL = "https://cloud.umami.is/script.js";
const UMAMI_WEBSITE_ID = "2323e391-df0f-4375-9d6c-57f81b62b3b4";
const UMAMI_BEFORE_SEND_FN = "__listendeckUmamiBeforeSend";
const PRODUCTION_VERCEL_HOST = "listendeck.vercel.app";

const BLOCKED_PROP_KEYS = new Set([
  "user",
  "user1",
  "user2",
  "u1",
  "u2",
  "username",
  "track",
  "artist",
  "album",
  "title",
  "query",
  "not_found",
  "id",
]);

const RESULT_ROUTE_TITLES = {
  "/charts/result.html": "Charts — listendeck.",
  "/year-in-music/result.html": "Year in Music — listendeck.",
  "/match/result.html": "Match — listendeck.",
  "/lyrics/result.html": "Lyrics — listendeck.",
  "/cards/result.html": "Cards — listendeck.",
};

export const EVENTS = Object.freeze({
  SEARCH_SUBMIT: "search_submit",
  PERIOD_CHANGE: "period_change",
  STYLE_CHANGE: "style_change",
  LYRICS_TRANSLATE: "lyrics_translate",
  EXPORT_CARD: "export_card",
  THEME_TOGGLE: "theme_toggle",
  SHORTCUT_USED: "shortcut_used",
  NAV_CLICK: "nav_click",
});

let analyticsInitialized = false;

function isProductionHost() {
  if (window.location.protocol !== "https:") return false;
  const host = window.location.hostname.toLowerCase();
  if (!host || host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0.0.0.0") {
    return false;
  }
  if (host.endsWith(".vercel.app") && host !== PRODUCTION_VERCEL_HOST) {
    return false;
  }
  return true;
}

function sanitizeUrlPath(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl) return "/";
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    return parsed.pathname;
  } catch {
    return rawUrl.split("?")[0].split("#")[0] || "/";
  }
}

function sanitizeReferrer(rawReferrer) {
  if (typeof rawReferrer !== "string" || !rawReferrer) return "";
  try {
    const parsed = new URL(rawReferrer);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return rawReferrer.split("?")[0].split("#")[0];
  }
}

function sanitizeTitle(rawTitle, cleanPath) {
  const safeTitle = RESULT_ROUTE_TITLES[cleanPath];
  if (safeTitle) return safeTitle;
  return typeof rawTitle === "string" ? rawTitle : "";
}

function sanitizeEventProps(props) {
  if (!props || typeof props !== "object") return undefined;
  const clean = {};
  for (const [key, value] of Object.entries(props)) {
    if (BLOCKED_PROP_KEYS.has(key.toLowerCase())) continue;
    if (value === undefined) continue;
    clean[key] = value;
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

function sanitizePayload(payload) {
  if (!payload || typeof payload !== "object") return payload;
  const cleanUrl = sanitizeUrlPath(payload.url || window.location.pathname);
  const next = {
    ...payload,
    url: cleanUrl,
    referrer: sanitizeReferrer(payload.referrer),
    title: sanitizeTitle(payload.title, cleanUrl),
  };
  if (next.data && typeof next.data === "object") {
    const cleanData = sanitizeEventProps(next.data);
    if (cleanData) {
      next.data = cleanData;
    } else {
      delete next.data;
    }
  }
  return next;
}

export function trackEvent(event, props) {
  if (!event || typeof window.umami?.track !== "function") return;
  const cleanProps = sanitizeEventProps(props);
  window.umami.track((defaults) => {
    const base = sanitizePayload(defaults);
    if (cleanProps) {
      return { ...base, name: event, data: cleanProps };
    }
    return { ...base, name: event };
  });
}

function handleDeclarativeClick(event) {
  if (!(event.target instanceof Element)) return;
  const target = event.target.closest("[data-track]");
  if (!target) return;
  const eventName = target.getAttribute("data-track");
  if (!eventName) return;

  const rawProps = target.getAttribute("data-track-props");
  let parsedProps;
  if (rawProps) {
    try {
      parsedProps = JSON.parse(rawProps);
    } catch {
      parsedProps = undefined;
    }
  }
  trackEvent(eventName, parsedProps);
}

export function initAnalytics() {
  if (analyticsInitialized) return;
  analyticsInitialized = true;

  window[UMAMI_BEFORE_SEND_FN] = (_type, payload) => sanitizePayload(payload);

  document.addEventListener("click", handleDeclarativeClick);

  if (!isProductionHost()) return;
  if (document.querySelector(`script[data-website-id="${UMAMI_WEBSITE_ID}"]`)) return;

  const script = document.createElement("script");
  script.defer = true;
  script.src = UMAMI_SCRIPT_URL;
  script.setAttribute("data-website-id", UMAMI_WEBSITE_ID);
  script.setAttribute("data-exclude-search", "true");
  script.setAttribute("data-exclude-hash", "true");
  script.setAttribute("data-before-send", UMAMI_BEFORE_SEND_FN);
  document.head.appendChild(script);
}
