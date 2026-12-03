import { describe, it, expect } from "vitest";
import { listenToTuple } from "../shared/listen-format.js";
import { periodWindow } from "../shared/stats/time.js";
import { buildYearModel } from "../shared/stats/year.js";
import { matchKey, knownArtists, newArtistStats, topDiscoveries, playedIndex } from "../shared/stats/discovery.js";
import { areaToCountry, countryStats, countryFlag, countryName } from "../shared/stats/countries.js";
import { scoreListenerTypes, pickListenerType } from "../shared/stats/listener-type.js";
import { familyOfTag, familyShares, sceneHours, weightedMedian, scoreScenes, pickScene } from "../shared/stats/scene.js";
import { genreSpread, scoreGenreClock, scoreGenres } from "../shared/stats/genres.js";
import { extractYearReport, rewindChange, slimReport } from "../shared/stats/rewind.js";
import { extractSimilarUsers, extractStatsArtists, extractStatsRecordings, tasteTwin, missedSongs } from "../shared/stats/social.js";
import { makeListen } from "./helpers.js";

const ts = (y, m, d, h = 0, mi = 0) => Date.UTC(y, m - 1, d, h, mi) / 1000;
const tuple = (when, i) => listenToTuple(makeListen(when, i));
const win = () => {
  const w = periodWindow("year", "2026", "UTC");
  return { tz: "UTC", startTs: w.startTs, endTs: ts(2026, 12, 3), year: 2026 };
};

describe("year model additions", () => {
  const tuples = [
    tuple(ts(2026, 1, 1, 0, 14), 0),
    tuple(ts(2026, 1, 1, 8), 0),
    tuple(ts(2026, 1, 3, 13), 1),
    tuple(ts(2026, 3, 3, 23), 2),
    tuple(ts(2026, 12, 2, 19), 4),
  ];
  const m = buildYearModel(tuples, win());

  it("keeps listens per day from 1 January", () => {
    expect(m.dayStart).toBe("2026-01-01");
    expect(m.daily.length).toBe(336); // 1 Jan to 2 Dec
    expect(m.daily[0]).toBe(2);
    expect(m.daily[2]).toBe(1);
    expect(m.daily[335]).toBe(1);
    expect(m.daily.reduce((a, b) => a + b, 0)).toBe(5);
  });

  it("splits each recording's plays into four blocks of the day", () => {
    const rec1 = m.recordings.find((r) => r.mbid === "rec-1");
    expect(rec1.blocks).toEqual([1, 1, 0, 0]);
    expect(m.recordings.find((r) => r.mbid === "rec-3").blocks).toEqual([0, 0, 0, 1]);
  });

  it("keeps a compact list of every artist", () => {
    expect(m.artistList.map((a) => a[0])).toEqual(["Neon Coast", "The Lanterns"]);
    expect(m.artistList[0][1]).toBe("mbid-Neon Coast");
    expect(m.artistList[0][2]).toBe(3);
    expect(m.artistListComplete).toBe(true);
  });
});

describe("new artists and discoveries", () => {
  const model = {
    totals: { listens: 100, artists: 4 },
    artistListComplete: true,
    artistList: [
      ["Neon Coast", "m1", 50, 1],
      ["The Lanterns", "", 30, 2],
      ["Mara Quell", "m3", 15, 3],
      ["Beyoncé", "", 5, 4],
    ],
    tracks: [
      { key: "a", title: "Night Drive", artist: "Neon Coast", plays: 40 },
      { key: "b", title: "Paper Boats", artist: "The Lanterns", plays: 25 },
      { key: "c", title: "Low Tide", artist: "Mara Quell", plays: 10 },
    ],
    recordings: [
      { mbid: "r9", title: "Halo", artist: "Beyoncé", plays: 5 },
      { mbid: "r3", title: "Low Tide", artist: "Mara Quell", plays: 10 },
    ],
  };

  it("matches names across sources", () => {
    expect(matchKey("Beyoncé (Live)")).toBe("beyonce");
    expect(matchKey("Simon & Garfunkel")).toBe("simon and garfunkel");
  });

  it("counts artists missing from past reports as new", () => {
    const known = knownArtists([{ name: "neon coast", mbid: "" }], [{ name: "Someone", mbid: "m3" }]);
    const stats = newArtistStats(model, known);
    expect(stats.count).toBe(2); // The Lanterns, Beyoncé
    expect(stats.share).toBeCloseTo(0.5);
    expect(stats.listenShare).toBeCloseTo(0.35);
    expect(stats.top.map((a) => a.name)).toEqual(["The Lanterns", "Beyoncé"]);
    const songs = topDiscoveries(model, stats);
    expect(songs.map((s) => s.title)).toEqual(["Paper Boats", "Halo"]);
  });

  it("tells played songs by MBID or by title and artist", () => {
    const played = playedIndex([{ title: "Night Drive", artist: "Neon Coast" }, { mbid: "r9" }]);
    expect(played.has({ title: "night drive!", artist: "NEON COAST" })).toBe(true);
    expect(played.has({ mbid: "r9", title: "x" })).toBe(true);
    expect(played.has({ title: "Paper Boats", artist: "The Lanterns" })).toBe(false);
  });
});

describe("countries", () => {
  it("places countries, nations, states and cities, and skips ambiguous names", () => {
    expect(areaToCountry("United States")).toBe("US");
    expect(areaToCountry("England")).toBe("GB");
    expect(areaToCountry("Los Angeles")).toBe("US");
    expect(areaToCountry("Saint Vincent and The Grenadines")).toBe("VC");
    expect(areaToCountry("Türkiye")).toBe("TR");
    expect(areaToCountry("Turkey")).toBe("TR");
    expect(areaToCountry("Tokyo")).toBe("JP");
    expect(areaToCountry("Georgia")).toBe(null);
    expect(areaToCountry("Atlantis")).toBe(null);
    expect(countryFlag("SE")).toBe("🇸🇪");
    expect(countryName("KR")).toBe("South Korea");
  });

  it("adds up listens and artists per country", () => {
    const recs = [
      { mbid: "r1", plays: 10, artist: "A", artistMbid: "a" },
      { mbid: "r2", plays: 5, artist: "B", artistMbid: "b" },
      { mbid: "r3", plays: 3, artist: "C", artistMbid: "c" },
      { mbid: "r4", plays: 2, artist: "D", artistMbid: "d" },
      { mbid: "r5", plays: 9, artist: "E", artistMbid: "e" },
    ];
    const stats = countryStats(recs, { a: "Sweden", b: "Stockholm", c: "Lagos", d: "", e: "Nowhere" });
    expect(stats.countries.map((c) => [c.code, c.plays, c.artists])).toEqual([
      ["SE", 15, 2],
      ["NG", 3, 1],
    ]);
    expect(stats.countries[0].top).toEqual(["A", "B"]);
    expect(stats.noArea).toBe(1);
    expect(stats.unplaced).toBe(1);
    expect(stats.unplacedAreas).toEqual(["Nowhere"]);
    expect(stats.countries[0].share).toBeCloseTo(15 / 18);
  });
});

describe("Listener Type", () => {
  const base = {
    top5Share: 0.3,
    topArtists: [
      { name: "A", share: 0.08 },
      { name: "B", share: 0.05 },
    ],
    newListenShare: 0.1,
    countries: 5,
    placedArtists: 40,
    genreSpread: { topShare: 0.3, topName: "Rock", count: 9 },
    popularity: { deep: 2, rated: 40 },
  };

  it("finds a loyal listener", () => {
    const t = pickListenerType(scoreListenerTypes({ ...base, top5Share: 0.65 }));
    expect(t.id).toBe("loyalist");
    expect(t.line).toBe("65% of your listens came from 5 artists");
  });

  it("finds an explorer and skips the score without history", () => {
    expect(pickListenerType(scoreListenerTypes({ ...base, newListenShare: 0.48 })).id).toBe("explorer");
    const scored = scoreListenerTypes({ ...base, newListenShare: null });
    expect(scored.find((t) => t.id === "explorer").score).toBe(null);
  });

  it("finds two artists neck and neck", () => {
    const t = pickListenerType(
      scoreListenerTypes({ ...base, topArtists: [{ name: "A", share: 0.2 }, { name: "B", share: 0.19 }] })
    );
    expect(t.id).toBe("double");
    expect(t.line).toBe("A and B, neck and neck all year");
  });

  it("finds globetrotters, shapeshifters and crate diggers", () => {
    expect(pickListenerType(scoreListenerTypes({ ...base, countries: 22 })).id).toBe("globetrotter");
    expect(pickListenerType(scoreListenerTypes({ ...base, genreSpread: { topShare: 0.08, topName: "Jazz", count: 14 } })).id).toBe(
      "shapeshifter"
    );
    const crate = pickListenerType(scoreListenerTypes({ ...base, popularity: { deep: 30, rated: 40 } }));
    expect(crate.id).toBe("crate");
    expect(crate.line).toBe("30 of your top 40 songs have under 50 listeners on ListenBrainz");
  });

  it("lets loved songs break a near tie", () => {
    const inputs = { ...base, top5Share: 0.6, newListenShare: 0.1, countries: 20 };
    const scored = scoreListenerTypes(inputs);
    expect(pickListenerType(scored).id).toBe("loyalist");
    const withLoved = scoreListenerTypes({ ...inputs, loved: { globetrotter: 5, loyalist: 1 } });
    const pick = pickListenerType(withLoved);
    expect(pick.id).toBe("globetrotter");
    expect(pick.tieBroken).toBe(true);
  });

  it("returns null when nothing scores", () => {
    const t = pickListenerType(
      scoreListenerTypes({ top5Share: 0.1, topArtists: [], newListenShare: null, countries: null, placedArtists: 0, genreSpread: null, popularity: null })
    );
    expect(t).toBe(null);
  });
});

describe("Your Scene", () => {
  it("sorts tags into families", () => {
    expect(familyOfTag("Synth-Pop")).toBe("electronic");
    expect(familyOfTag("post-punk")).toBe("punk");
    expect(familyOfTag("drum and bass")).toBe("dance");
    expect(familyOfTag("hip hop")).toBe("hiphop");
    expect(familyOfTag("indie rock")).toBe("rock");
    expect(familyOfTag("bossa nova")).toBe("jazz");
    expect(familyOfTag("seen live")).toBe("");
    const shares = familyShares([
      { key: "techno", weight: 3 },
      { key: "house", weight: 1 },
      { key: "jazz", weight: 4 },
      { key: "favourites", weight: 10 },
    ]);
    expect(shares).toEqual({ dance: 0.5, jazz: 0.5 });
  });

  it("wraps hours past midnight and takes weighted medians", () => {
    expect(sceneHours([22, 4])).toEqual([22, 23, 0, 1, 2, 3]);
    expect(sceneHours([18, 24])).toEqual([18, 19, 20, 21, 22, 23]);
    expect(weightedMedian([{ value: 1990, plays: 1 }, { value: 2000, plays: 5 }, { value: 2010, plays: 1 }])).toBe(2000);
    expect(weightedMedian([])).toBe(null);
  });

  it("picks the warehouse for late-night techno", () => {
    const hours = new Array(24).fill(1);
    for (const h of [23, 0, 1, 2, 3, 4]) hours[h] = 20;
    const scored = scoreScenes({ families: { dance: 0.7, electronic: 0.2, pop: 0.1 }, hours, medianYear: 2015, medianBpm: 128 });
    const scene = pickScene(scored);
    expect(scene.id).toBe("warehouse");
    expect(scene.parts.tempo).toBe(1);
  });

  it("stays quiet when two scenes are close", () => {
    const hours = new Array(24).fill(1);
    const scored = scoreScenes({ families: { folk: 0.5, reggae: 0.5 }, hours, medianYear: null, medianBpm: null });
    expect(scored[0].score).toBeGreaterThan(0);
    const close = scoreScenes({ families: { rock: 0.2, jazz: 0.2, pop: 0.2, folk: 0.2, dance: 0.2 }, hours, medianYear: null, medianBpm: null });
    expect(pickScene(close)).toBe(null);
  });
});

describe("genre spread and clock", () => {
  const metadata = {
    r1: { tag: { recording: [{ tag: "techno", count: 3, genre_mbid: "g1" }], artist: [], release_group: [] } },
    r2: { tag: { recording: [{ tag: "jazz", count: 3, genre_mbid: "g2" }], artist: [], release_group: [] } },
  };
  const recs = [
    { mbid: "r1", plays: 10, blocks: [8, 0, 0, 2], title: "One", artist: "A" },
    { mbid: "r2", plays: 6, blocks: [0, 6, 0, 0], title: "Two", artist: "B" },
  ];

  it("measures how spread out genres are", () => {
    const spread = genreSpread(scoreGenres(recs, metadata, { limit: 50 }));
    expect(spread.topName).toBe("Techno");
    expect(spread.topShare).toBeCloseTo(10 / 16);
    expect(spread.count).toBe(2);
    expect(genreSpread([])).toBe(null);
  });

  it("scores each block of the day on its own plays", () => {
    const clock = scoreGenreClock(recs, metadata);
    expect(clock.map((b) => b.genres[0]?.name || "")).toEqual(["Techno", "Jazz", "", "Techno"]);
    expect(clock.map((b) => b.listens)).toEqual([8, 6, 0, 2]);
  });
});

describe("Rewind", () => {
  const report = (year, extra = {}) => ({
    payload: {
      data: {
        total_listen_count: 1000,
        top_artists: [{ artist_name: "Neon Coast", artist_mbid: "m1", listen_count: 90 }],
        top_recordings: [{ track_name: "Night Drive", artist_name: "Neon Coast", recording_mbid: "r1", listen_count: 40 }],
        top_genres: [{ genre: "synth-pop", genre_count: 10 }],
        most_listened_year: { 1985: 50, 1986: 60, 1987: 40, 2020: 5 },
        ...extra,
      },
    },
  });

  it("reads a past report", () => {
    const r = extractYearReport(report(2023), 2023);
    expect(r.hasData).toBe(true);
    expect(r.listens).toBe(1000);
    expect(r.topArtist).toEqual({ name: "Neon Coast", mbid: "m1", plays: 90 });
    expect(r.topSong.title).toBe("Night Drive");
    expect(r.topGenre).toBe("Synth-Pop");
    expect(r.ear.from).toBeLessThanOrEqual(1985);
    expect(r.ear.to).toBeGreaterThanOrEqual(1987);
    const slim = slimReport(r);
    expect(slim.topArtists.length).toBe(1);
    expect("artists" in slim).toBe(false);
    expect(extractYearReport({ payload: { data: {} } }, 2022).hasData).toBe(false);
  });

  it("names the biggest change", () => {
    const y = (year, listens, age, artist, genre) => ({ year, listens, ear: age ? { age } : null, topArtist: { name: artist }, topGenre: genre });
    expect(rewindChange([y(2023, 1000, 30, "A", "Rock"), y(2026, 4000, 31, "B", "Rock")]).line).toBe(
      "You played 4.0 times as much music as in 2023."
    );
    expect(rewindChange([y(2023, 1000, 30, "A", "Rock"), y(2026, 1100, 42, "B", "Rock")]).line).toBe(
      "Your Ear Age went from 30 in 2023 to 42 in 2026."
    );
    expect(rewindChange([y(2022, 1000, 30, "A", "Rock"), y(2023, 1000, 30, "A", "Rock"), y(2024, 1000, 30, "A", "Rock"), y(2026, 1000, 31, "B", "Rock")]).line).toBe(
      "A was your number 1 in 3 of 4 years."
    );
    expect(rewindChange([y(2025, 1000, 30, "A", "Rock"), y(2026, 1000, 31, "A", "Jazz")]).line).toBe(
      "Your top genre went from Rock in 2025 to Jazz in 2026."
    );
    expect(rewindChange([y(2026, 1000, 30, "A", "Rock")])).toBe(null);
  });
});

describe("Taste Twin and missed songs", () => {
  it("reads similar users in both shapes", () => {
    expect(extractSimilarUsers({ payload: [{ user_name: "b", similarity: 0.4 }, { user_name: "a", similarity: 0.9 }] })).toEqual([
      { name: "a", similarity: 0.9 },
      { name: "b", similarity: 0.4 },
    ]);
    expect(extractSimilarUsers({ x: 0.2, y: 0.5 }).map((u) => u.name)).toEqual(["y", "x"]);
  });

  it("finds shared artists and a song to try", () => {
    const artists = extractStatsArtists({ payload: { last_updated: 5, artists: [{ artist_name: "the lanterns", listen_count: 20 }] } });
    const songs = extractStatsRecordings({
      payload: {
        recordings: [
          { track_name: "Night Drive", artist_name: "Neon Coast", listen_count: 9 },
          { track_name: "Fresh", artist_name: "Someone", listen_count: 5, recording_mbid: "x1" },
        ],
      },
    });
    expect(artists.lastUpdated).toBe(5);
    const played = playedIndex([{ title: "Night Drive", artist: "Neon Coast" }]);
    const twin = tasteTwin(
      { name: "pal", similarity: 0.8 },
      [{ name: "Neon Coast", plays: 50 }, { name: "The Lanterns", plays: 30 }],
      artists.items,
      songs.items,
      played
    );
    expect(twin.shared).toEqual([{ name: "The Lanterns", yourPlays: 30, theirPlays: 20 }]);
    expect(twin.song.title).toBe("Fresh");
  });

  it("ranks missed songs by how many buddies share them", () => {
    const played = playedIndex([{ title: "Known", artist: "X" }]);
    const missed = missedSongs(
      [
        { name: "a", songs: [{ title: "Solo", artist: "Y", plays: 50 }, { title: "Shared", artist: "Z", plays: 3 }, { title: "Known", artist: "X", plays: 9 }] },
        { name: "b", songs: [{ title: "shared", artist: "z", plays: 4 }] },
      ],
      played
    );
    expect(missed.map((m) => [m.title, m.buddies.length, m.plays])).toEqual([
      ["Shared", 2, 7],
      ["Solo", 1, 50],
    ]);
  });
});
