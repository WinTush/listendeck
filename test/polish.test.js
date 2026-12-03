import { describe, it, expect } from "vitest";
import { extractMember, groupBadges, groupQuiz, parseGroupNames, sharedArtists } from "../shared/stats/group.js";
import { serviceName, whereYouListened } from "../shared/stats/where.js";
import { decadeWord, yearTitle } from "../shared/stats/title.js";
import { buildYearModel } from "../shared/stats/year.js";
import { F, LISTEN_FIELDS } from "../shared/listen-format.js";

const YEAR = 2026;
const jan = (d) => Date.UTC(YEAR, 0, d) / 1000;

function lbArtists(list, extra = {}) {
  return {
    payload: {
      artists: list.map(([artist_name, listen_count]) => ({ artist_name, listen_count })),
      total_artist_count: extra.total ?? list.length,
      last_updated: extra.updated ?? 1758000000,
    },
  };
}

function lbActivity(total) {
  return {
    payload: {
      listening_activity: [
        { from_ts: Date.UTC(YEAR - 1, 5, 1) / 1000, listen_count: 999999, time_range: "June 2025" },
        { from_ts: Date.UTC(YEAR, 0, 1) / 1000, listen_count: Math.floor(total / 2), time_range: "January 2026" },
        { from_ts: Date.UTC(YEAR, 1, 1) / 1000, listen_count: total - Math.floor(total / 2), time_range: "February 2026" },
      ],
      last_updated: 1758000000,
    },
  };
}

function lbDaily(byHour) {
  return { payload: { daily_activity: { Monday: Object.entries(byHour).map(([hour, listen_count]) => ({ hour: Number(hour), listen_count })) } } };
}

function lbEra(byYear) {
  return { payload: { era_activity: Object.entries(byYear).map(([year, listen_count]) => ({ year: Number(year), listen_count })) } };
}

function member(name, { artists, listens, night = 0, day = 100, era = { 2015: 100 }, total, song } = {}) {
  return extractMember(
    name,
    {
      artists: lbArtists(artists || [["A", 10]], { total }),
      recordings: song ? { payload: { recordings: [{ track_name: song[0], artist_name: song[1], listen_count: song[2] }] } } : null,
      activity: lbActivity(listens ?? 100),
      daily: lbDaily({ 2: night, 14: day }),
      era: lbEra(era),
    },
    YEAR
  );
}

describe("Group Recap", () => {
  it("reads names from a link or a typed list", () => {
    expect(parseGroupNames("alice, Bob  carol;@dave alice ALICE")).toEqual({ names: ["alice", "Bob", "carol", "dave"], extra: 0, invalid: [] });
    expect(parseGroupNames("a b c d e f g h").names).toHaveLength(6);
    expect(parseGroupNames("a b c d e f g h").extra).toBe(2);
    expect(parseGroupNames("ok, not/valid").invalid).toEqual(["not/valid"]);
  });

  it("builds a member from ListenBrainz stats, counting only this year's activity", () => {
    const m = member("alice", { artists: [["Neon Coast", 60], ["The Lanterns", 20]], listens: 200, night: 30, day: 70, era: { 1983: 50, 1984: 40, 2020: 10 }, total: 45, song: ["Night Drive", "Neon Coast", 40] });
    expect(m.status).toBe("ok");
    expect(m.listens).toBe(200);
    expect(m.nightShare).toBeCloseTo(0.3);
    expect(m.top5Share).toBeCloseTo(0.4);
    expect(m.totalArtists).toBe(45);
    expect(m.topSong).toEqual({ title: "Night Drive", artist: "Neon Coast", plays: 40 });
    expect(m.earAge).toBeGreaterThan(55);
    expect(m.lastUpdated).toBe(1758000000);
  });

  it("marks a member with no stats at all", () => {
    expect(extractMember("ghost", {}, YEAR).status).toBe("no_stats");
  });

  it("hands each badge to the leader, and skips ties across everyone", () => {
    const a = member("a", { listens: 500, night: 50, day: 50, era: { 1975: 10 }, total: 300 });
    const b = member("b", { listens: 100, night: 5, day: 95, era: { 2024: 10 }, total: 300 });
    const badges = Object.fromEntries(groupBadges([a, b]).map((x) => [x.id, x.winners]));
    expect(badges.listens).toEqual(["a"]);
    expect(badges.night).toEqual(["a"]);
    expect(badges.oldest).toEqual(["a"]);
    expect(badges.youngest).toEqual(["b"]);
    expect(badges.wide).toBeUndefined();
  });

  it("finds shared artists, most shared first", () => {
    const a = member("a", { artists: [["X", 30], ["Y", 10], ["Z", 5]] });
    const b = member("b", { artists: [["x", 3], ["Y", 40]] });
    const c = member("c", { artists: [["Y", 2]] });
    const shared = sharedArtists([a, b, c]);
    expect(shared.map((s) => s.name)).toEqual(["Y", "X"]);
    expect(shared[0].fans.map((f) => f.name)).toEqual(["b", "a", "c"]);
  });

  it("asks only questions with one right answer, the same ones for the same group", () => {
    const a = member("a", { artists: [["X", 30]], listens: 300, night: 40, day: 60, song: ["S1", "X", 12] });
    const b = member("b", { artists: [["Y", 30]], listens: 100, night: 10, day: 90, song: ["S2", "Y", 9] });
    const c = member("c", { artists: [["Y", 20]], listens: 100, night: 10, day: 90 });
    const quiz = groupQuiz([a, b, c], "2026");
    expect(quiz.length).toBeGreaterThan(2);
    for (const q of quiz) {
      expect(q.options).toEqual(["a", "b", "c"]);
      expect(q.options).toContain(q.answer);
    }
    // b and c share their number one, so only a's can be asked.
    expect(quiz.filter((q) => q.id.startsWith("first:")).map((q) => q.answer)).toEqual(["a"]);
    // Most listens is a tie between nobody: a leads.
    expect(quiz.find((q) => q.id === "listens")?.answer).toBe("a");
    expect(groupQuiz([a, b, c], "2026")).toEqual(quiz);
  });
});

describe("Where you listened", () => {
  it("names services the way people know them", () => {
    expect(serviceName("spotify.com")).toBe("Spotify");
    expect(serviceName("https://www.music.youtube.com/")).toBe("YouTube Music");
    expect(serviceName("bandcamp")).toBe("Bandcamp");
    expect(serviceName("my-navidrome.example")).toBe("my-navidrome.example");
  });

  it("leads with services when enough listens name one, else with players", () => {
    const base = { totals: { listens: 100 }, services: [["spotify.com", 30], ["Spotify", 10], ["bandcamp.com", 5]], clients: [["Pano Scrobbler", 80]], servicesTagged: 45, clientsTagged: 80 };
    const w = whereYouListened(base);
    expect(w.lead).toBe("services");
    expect(w.services[0]).toMatchObject({ name: "Spotify", plays: 40 });
    expect(w.serviceCoverage).toBeCloseTo(0.45);
    expect(whereYouListened({ ...base, servicesTagged: 10 }).lead).toBe("clients");
    expect(whereYouListened({ ...base, servicesTagged: 10, clientsTagged: 5 }).lead).toBeNull();
  });

  it("is counted by the year model from each listen's service and player", () => {
    const tuple = (ts, service, client) => {
      const t = new Array(LISTEN_FIELDS.length).fill("");
      t[F.TS] = ts;
      t[F.TRACK] = "Song";
      t[F.ARTIST] = "Artist";
      t[F.DURATION_MS] = 200000;
      t[F.CAA_ID] = 0;
      t[F.ARTISTS] = 0;
      t[F.SERVICE] = service;
      t[F.CLIENT] = client;
      return t;
    };
    const model = buildYearModel([tuple(jan(2), "spotify.com", "Pano"), tuple(jan(3), "spotify.com", ""), tuple(jan(4), "", "Pano")], {
      tz: "UTC",
      startTs: jan(1),
      endTs: jan(10),
      year: YEAR,
    });
    expect(model.services).toEqual([["spotify.com", 2]]);
    expect(model.clients).toEqual([["Pano", 2]]);
    expect(model.servicesTagged).toBe(2);
  });
});

describe("Year in a Title", () => {
  it("names decades", () => {
    expect(decadeWord(1983)).toBe("Eighties");
    expect(decadeWord(2014)).toBe("2010s");
    expect(decadeWord(NaN)).toBe("");
  });

  it("makes a stable title from the genre, the time of day and the era", () => {
    const facts = { genre: "synth-pop", club: "night", medianYear: 1983, year: YEAR, seed: "Marcelo1989" };
    const t = yearTitle(facts);
    expect(t?.title).toBeTruthy();
    expect(yearTitle(facts)?.title).toBe(t?.title);
    const all = new Set(["a", "b", "c", "d", "e", "f", "g", "h"].map((seed) => yearTitle({ ...facts, seed })?.title));
    expect(all.size).toBeGreaterThan(1);
    for (const title of all) expect(title).toMatch(/Synth-Pop|Eighties|Midnight/);
  });

  it("needs a genre and a time of day", () => {
    expect(yearTitle({ genre: "", club: "night", medianYear: 1990, year: YEAR })).toBeNull();
    expect(yearTitle({ genre: "jazz", club: "", medianYear: 1990, year: YEAR })).toBeNull();
  });
});
