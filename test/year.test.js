import { describe, it, expect } from "vitest";
import { listenToTuple, F } from "../shared/listen-format.js";
import { periodWindow } from "../shared/stats/time.js";
import { buildYearModel, artistLeads, formatLocalStamp, longestStreak, peakIndex } from "../shared/stats/year.js";
import { earAge, releaseYearCounts, releaseYearOf, compareEars, EAR_AGE_MIN, EAR_AGE_MAX } from "../shared/stats/ear-age.js";
import { scoreGenres, withPercents, kidsFlags, isKidsTag, normalizeTagKey, formatGenreLabel } from "../shared/stats/genres.js";
import { makeListen } from "./helpers.js";

const ts = (y, m, d, h = 0, mi = 0) => Date.UTC(y, m - 1, d, h, mi) / 1000;
const tuple = (when, i) => listenToTuple(makeListen(when, i));

function yearWindow(tz) {
  const w = periodWindow("year", "2026", tz);
  return { tz, startTs: w.startTs, endTs: ts(2026, 12, 3), year: 2026 };
}

describe("buildYearModel", () => {
  // Track indexes from test/helpers.js:
  // 0 Night Drive / Neon Coast (210 s), 1 Paper Boats / The Lanterns (185 s),
  // 2 Static Bloom / Neon Coast (no length), 3 Low Tide / Mara Quell (no MBIDs),
  // 4 Glass Garden / The Lanterns.
  const tuples = [
    tuple(ts(2025, 12, 31, 23, 50), 1), // before the year (UTC)
    tuple(ts(2026, 1, 1, 0, 14), 0),
    tuple(ts(2026, 1, 2, 10), 0),
    tuple(ts(2026, 1, 3, 10), 0),
    tuple(ts(2026, 3, 3, 23), 2),
    tuple(ts(2026, 3, 4, 9), 1),
    tuple(ts(2026, 3, 5, 9), 3),
    tuple(ts(2026, 12, 2, 9), 4),
    tuple(ts(2026, 12, 9, 9), 4), // after endTs
  ];

  it("counts only listens inside the window and keeps totals", () => {
    const m = buildYearModel(tuples, yearWindow("UTC"));
    expect(m.totals.listens).toBe(7);
    expect(m.totals.artists).toBe(3);
    expect(m.totals.tracks).toBe(5);
    expect(m.totals.albums).toBe(2);
    expect(m.totals.activeDays).toBe(7);
    // Static Bloom has no length, so that one listen is estimated at 3.5 min.
    const knownMs = 3 * 210000 + 185000 + 240000 + 199000;
    expect(m.totals.ms).toBe(knownMs + 210000);
    expect(m.totals.estimatedShare).toBeCloseTo(210000 / (knownMs + 210000));
  });

  it("finds the first spin in local time", () => {
    const utc = buildYearModel(tuples, yearWindow("UTC"));
    expect(utc.firstSpin.title).toBe("Night Drive");
    expect(formatLocalStamp(utc.firstSpin.local)).toBe("Jan 1, 00:14");

    // In New York the 31 Dec 23:50 UTC listen is still 2025, and 1 Jan 00:14 UTC
    // is 31 Dec 19:14 local, so the first spin moves to 2 Jan.
    const ny = buildYearModel(tuples, yearWindow("America/New_York"));
    expect(ny.firstSpin.title).toBe("Night Drive");
    expect(formatLocalStamp(ny.firstSpin.local)).toBe("Jan 2, 05:00");
  });

  it("keeps per-item months, days, streaks and peaks", () => {
    const m = buildYearModel(tuples, yearWindow("UTC"));
    const [top] = m.artists;
    expect(top.name).toBe("Neon Coast");
    expect(top.plays).toBe(4);
    expect(top.days).toBe(4);
    expect(top.streak.days).toBe(3);
    expect(top.streak.from).toBe("2026-01-01");
    expect(top.peakMonth).toBe(0);
    expect(top.months[2]).toBe(1);
    expect(top.topTrack).toMatchObject({ title: "Night Drive", plays: 3 });
    expect(top.share).toBeCloseTo(4 / 7);

    const song = m.tracks[0];
    expect(song.title).toBe("Night Drive");
    expect(song.release).toBe("Afterglow");
    expect(song.firstTs).toBe(ts(2026, 1, 1, 0, 14));
    expect(m.obsession).toMatchObject({ title: "Night Drive", days: 3 });
  });

  it("keeps weekdays, hours, club and the recording pool", () => {
    const m = buildYearModel(tuples, yearWindow("UTC"));
    expect(m.weekdays.reduce((a, b) => a + b, 0)).toBe(7);
    expect(m.months[0]).toBe(3);
    expect(m.club.id).toBe("morning");
    expect(m.recordings[0]).toMatchObject({ mbid: "rec-1", plays: 3, title: "Night Drive" });
    // The listen without MBIDs isn't in the pool.
    expect(m.recordings.some((r) => r.title === "Low Tide")).toBe(false);
  });

  it("drops excluded listens and counts them", () => {
    const m = buildYearModel(tuples, { ...yearWindow("UTC"), exclude: (t) => t[F.ARTIST] === "The Lanterns" });
    expect(m.totals.listens).toBe(5);
    expect(m.totals.excluded).toBe(2);
    expect(m.artists.map((a) => a.name)).not.toContain("The Lanterns");
  });

  it("returns an empty but valid model with no listens", () => {
    const m = buildYearModel([], yearWindow("UTC"));
    expect(m.totals.listens).toBe(0);
    expect(m.firstSpin).toBeNull();
    expect(m.club).toBeNull();
    expect(m.busiestWeekday).toBeNull();
    expect(m.artists).toEqual([]);
  });

  it("limits top lists to topN", () => {
    const many = [];
    for (let i = 0; i < 80; i++) {
      const t = tuple(ts(2026, 2, 1, 0, i), 0);
      t[F.ARTIST] = `Artist ${i}`;
      t[F.TRACK] = `Song ${i}`;
      many.push(t);
    }
    const m = buildYearModel(many, { ...yearWindow("UTC"), topN: 50 });
    expect(m.artists).toHaveLength(50);
    expect(m.tracks).toHaveLength(50);
    expect(m.totals.artists).toBe(80);
  });
});

describe("year helpers", () => {
  it("finds streaks and peaks", () => {
    expect(longestStreak([1, 2, 3, 7, 8]).days).toBe(3);
    expect(longestStreak([]).days).toBe(0);
    expect(peakIndex([0, 3, 3, 1])).toBe(1);
    expect(peakIndex([0, 0])).toBe(-1);
  });

  it("gives each artist card the stat it wins outright", () => {
    const base = { months: new Array(12).fill(0), peakMonth: 0, topTrack: { plays: 1 }, streak: { days: 1 } };
    const artists = [
      { ...base, plays: 100, minutes: 300, days: 40, firstTs: 50 },
      { ...base, plays: 80, minutes: 400, days: 30, firstTs: 60 },
      { ...base, plays: 60, minutes: 200, days: 50, firstTs: 70 },
      { ...base, plays: 40, minutes: 100, days: 10, firstTs: 10 },
      { ...base, plays: 20, minutes: 50, days: 5, firstTs: 90 },
    ];
    expect(artistLeads(artists)).toEqual(["plays", "minutes", "days", "firstPlay", null]);
  });
});

describe("Ear Age", () => {
  it("reads release years", () => {
    expect(releaseYearOf("1999-05-01")).toBe(1999);
    expect(releaseYearOf("2004")).toBe(2004);
    expect(releaseYearOf("")).toBeNull();
    expect(releaseYearOf(undefined)).toBeNull();
  });

  it("uses the 5-year window with the most listens", () => {
    // Most listens in 1996-2000, middle 1998: 2026 - 1998 + 18 = 46.
    const r = earAge({ 1996: 10, 1997: 10, 1998: 30, 1999: 10, 2000: 10, 2020: 40 }, 2026);
    expect(r.from).toBe(1996);
    expect(r.to).toBe(2000);
    expect(r.age).toBe(46);
    expect(r.peakYear).toBe(2020);
  });

  it("keeps windows inside the past and clamps to 13-80", () => {
    // Only this year's releases: the newest window is 2022-2026, middle 2024.
    expect(earAge({ 2026: 5 }, 2026)).toMatchObject({ from: 2022, to: 2026, age: 20 });
    expect(earAge({ 1930: 5 }, 2026).age).toBe(EAR_AGE_MAX);
    expect(EAR_AGE_MIN).toBe(13);
  });

  it("ignores years after the reference year and returns null with no data", () => {
    expect(earAge({}, 2026)).toBeNull();
    expect(earAge({ 2030: 4 }, 2026)).toBeNull();
  });

  it("weights years by plays and compares with last year", () => {
    const { counts, covered, total } = releaseYearCounts(
      [{ mbid: "a", plays: 5 }, { mbid: "b", plays: 3 }, { mbid: "c", plays: 2 }],
      { a: 2010, b: 2010 }
    );
    expect(counts).toEqual({ 2010: 8 });
    expect(covered).toBe(8);
    expect(total).toBe(10);
    expect(compareEars({ age: 30 }, { age: 25 })).toBe("older");
    expect(compareEars({ age: 20 }, { age: 25 })).toBe("younger");
    expect(compareEars({ age: 20 }, null)).toBeNull();
  });
});

describe("genres", () => {
  const metadata = {
    r1: {
      tag: {
        recording: [{ tag: "synth-pop", count: 3, genre_mbid: "g1" }],
        artist: [{ tag: "pop", count: 9, genre_mbid: "g2" }, { tag: "seen live", count: 20 }],
        release_group: [],
      },
    },
    r2: { tag: { recording: [{ tag: "Pop", count: 1, genre_mbid: "g2" }], artist: [], release_group: [] } },
    r3: {
      tag: { recording: [], release_group: [{ tag: "Lullaby", count: 2 }], artist: [] },
      artist: { artists: [{ artist_mbid: "a3" }] },
    },
    r4: {
      tag: {
        recording: [],
        release_group: [],
        artist: [
          { tag: "children’s music", count: 8, artist_mbid: "a4" },
          { tag: "folk", count: 2, artist_mbid: "a4" },
        ],
      },
    },
    r5: {
      tag: {
        recording: [],
        release_group: [],
        artist: [
          { tag: "rock", count: 9 },
          { tag: "indie", count: 8 },
          { tag: "punk", count: 7 },
          { tag: "children's music", count: 1 },
        ],
      },
      artist: { artists: [{ artist_mbid: "a5" }] },
    },
  };
  const recordings = [
    { mbid: "r1", plays: 10, title: "One", artist: "A" },
    { mbid: "r2", plays: 4, title: "Two", artist: "B" },
  ];

  it("scores official genres and remembers the most played song for each", () => {
    const genres = scoreGenres(recordings, metadata, { officialOnly: true });
    expect(genres.map((g) => g.name)).toEqual(["Pop", "Synth-Pop"]);
    expect(genres[0].topRecording).toMatchObject({ mbid: "r1", title: "One" });
    expect(genres.reduce((s, g) => s + g.pct, 0)).toBe(100);
    const all = scoreGenres(recordings, metadata, { officialOnly: false });
    expect(all.map((g) => g.key)).toContain("seen live");
  });

  it("splits percentages so they add to 100", () => {
    const out = withPercents([{ weight: 1 }, { weight: 1 }, { weight: 1 }]);
    expect(out.map((o) => o.pct).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("flags kids' music by recording, release group and strong artist tags", () => {
    expect(isKidsTag("Children's Music")).toBe(true);
    expect(isKidsTag("lullaby")).toBe(true);
    expect(isKidsTag("pop")).toBe(false);
    const flags = kidsFlags(metadata);
    expect([...flags.recordings].sort()).toEqual(["r3", "r4"]);
    expect([...flags.artists]).toEqual(["a4"]);
  });

  it("normalizes and labels tags", () => {
    expect(normalizeTagKey("Hip-Hop")).toBe("hip hop");
    expect(formatGenreLabel("r&b")).toBe("R&B");
    expect(formatGenreLabel("drum and bass")).toBe("Drum And Bass");
  });
});
