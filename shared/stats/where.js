// "Where you listened": the music services and players that scrobblers name
// in each listen. Listens don't record playlists, so this is the closest
// stand-in. Coverage depends on the scrobbler, so it's shown with its share.

/** Show the story only when at least this share of listens says where it came from. */
export const WHERE_MIN_COVERAGE = 0.2;

const SERVICE_NAMES = {
  "spotify.com": "Spotify",
  "open.spotify.com": "Spotify",
  "youtube.com": "YouTube",
  "m.youtube.com": "YouTube",
  "music.youtube.com": "YouTube Music",
  "bandcamp.com": "Bandcamp",
  "soundcloud.com": "SoundCloud",
  "deezer.com": "Deezer",
  "tidal.com": "TIDAL",
  "listen.tidal.com": "TIDAL",
  "music.apple.com": "Apple Music",
  "apple.com": "Apple Music",
  "music.amazon.com": "Amazon Music",
  "amazon.com": "Amazon Music",
  "qobuz.com": "Qobuz",
  "play.qobuz.com": "Qobuz",
  "archive.org": "Internet Archive",
  "jamendo.com": "Jamendo",
  "mixcloud.com": "Mixcloud",
  "napster.com": "Napster",
  "pandora.com": "Pandora",
  "plex.tv": "Plex",
  "listenbrainz.org": "ListenBrainz",
};

/** "https://www.Music.YouTube.com/" → "music.youtube.com" */
function hostOf(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "");
}

/** A readable name for a service as scrobblers send it (a domain or a name). */
export function serviceName(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const host = hostOf(raw);
  if (SERVICE_NAMES[host]) return SERVICE_NAMES[host];
  const byName = Object.values(SERVICE_NAMES).find((n) => n.toLowerCase() === raw.toLowerCase());
  if (byName) return byName;
  return raw.length > 40 ? `${raw.slice(0, 39)}…` : raw;
}

/**
 * Merge entries that read the same, keeping the most common spelling.
 * @param {[string, number][]} entries
 * @param {(value: string) => string} nameOf
 */
function merge(entries, nameOf) {
  /** @type {Map<string, {name: string, plays: number, best: number}>} */
  const byKey = new Map();
  for (const [value, plays] of entries) {
    const name = nameOf(value);
    if (!name) continue;
    const key = name.toLowerCase();
    const item = byKey.get(key) || { name, plays: 0, best: 0 };
    item.plays += plays;
    if (plays > item.best) {
      item.best = plays;
      item.name = name;
    }
    byKey.set(key, item);
  }
  return Array.from(byKey.values())
    .map(({ name, plays }) => ({ name, plays }))
    .sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name));
}

/**
 * @param {{totals: {listens: number}, services?: [string, number][], clients?: [string, number][], servicesTagged?: number, clientsTagged?: number}} model
 */
export function whereYouListened(model) {
  const listens = model.totals?.listens || 0;
  const share = (n) => (listens ? n / listens : 0);
  const services = merge(model.services || [], serviceName).map((s) => ({ ...s, share: share(s.plays) }));
  const clients = merge(model.clients || [], (v) => String(v || "").trim().slice(0, 40)).map((c) => ({ ...c, share: share(c.plays) }));
  const serviceCoverage = share(model.servicesTagged || 0);
  const clientCoverage = share(model.clientsTagged || 0);
  // Services answer the question better; players and scrobblers stand in.
  const lead = serviceCoverage >= WHERE_MIN_COVERAGE && services.length ? "services" : clientCoverage >= WHERE_MIN_COVERAGE && clients.length ? "clients" : null;
  return { lead, services, clients, serviceCoverage, clientCoverage, listens };
}
