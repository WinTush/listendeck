import { describe, it, expect } from "vitest";
import { listenToTuple, tupleToListen, normalizeTuples, F } from "../shared/listen-format.js";
import { periodWindow, localParts, monthOf, monthStart, monthEnd, nextMonth, prevMonth, tzOffsetSec } from "../shared/stats/time.js";
import { buildRollup, FALLBACK_DURATION_MS } from "../shared/stats/rollup.js";
import { makeListen } from "./helpers.js";

const ts = (y, m, d, h = 0, mi = 0) => Date.UTC(y, m - 1, d, h, mi) / 1000;

describe("listen format", () => {
  it("round-trips the fields the Year in Music page reads", () => {
    const listen = makeListen(ts(2026, 3, 1, 12), 0);
    const back = tupleToListen(listenToTuple(listen));
    expect(back.listened_at).toBe(listen.listened_at);
    expect(back.track_metadata.track_name).toBe(listen.track_metadata.track_name);
    expect(back.track_metadata.artist_name).toBe(listen.track_metadata.artist_name);
    expect(back.track_metadata.release_name).toBe(listen.track_metadata.release_name);
    expect(back.track_metadata.additional_info.duration_ms).toBe(210000);
    expect(back.track_metadata.mbid_mapping.recording_mbid).toBe("rec-1");
    expect(back.track_metadata.mbid_mapping.caa_release_mbid).toBe("rel-1");
    expect(back.track_metadata.mbid_mapping.caa_id).toBe(42);
  });

  it("reads durations given in seconds and skips bad listens", () => {
    const t = listenToTuple({ listened_at: 5, track_metadata: { track_name: "a", artist_name: "b", additional_info: { duration: 200 } } });
    expect(t[F.DURATION_MS]).toBe(200000);
    expect(listenToTuple({ track_metadata: {} })).toBeNull();
  });

  it("drops duplicates and sorts newest first", () => {
    const a = listenToTuple(makeListen(10, 0));
    const b = listenToTuple(makeListen(20, 1));
    expect(normalizeTuples([a, b, a]).map((t) => t[F.TS])).toEqual([20, 10]);
  });
});

describe("time helpers", () => {
  it("does month arithmetic in UTC", () => {
    expect(monthOf(ts(2026, 12, 31, 23))).toBe("2026-12");
    expect(nextMonth("2026-12")).toBe("2027-01");
    expect(prevMonth("2026-01")).toBe("2025-12");
    expect(monthEnd("2026-02") - monthStart("2026-02")).toBe(28 * 86400);
  });

  it("finds local midnights across daylight saving changes", () => {
    const y = periodWindow("year", "2026", "America/New_York");
    expect(y.startTs).toBe(ts(2026, 1, 1, 5));
    expect(y.endTs).toBe(ts(2027, 1, 1, 5));
    const march8 = periodWindow("day", "2026-03-08", "America/New_York"); // 23-hour day
    expect(march8.endTs - march8.startTs).toBe(23 * 3600);
    const kolkata = periodWindow("month", "2026-07", "Asia/Kolkata");
    expect(kolkata.startTs).toBe(ts(2026, 6, 30, 18, 30));
    expect(periodWindow("day", "2026-02-30", "UTC")).toBeNull();
  });

  it("reads local hours and weekdays", () => {
    const p = localParts(ts(2026, 7, 1, 23, 30), "Asia/Kolkata");
    expect(p).toMatchObject({ year: 2026, month: 7, day: 2, hour: 5, weekday: 4 });
    expect(tzOffsetSec(ts(2026, 7, 1), "Europe/London")).toBe(3600);
    expect(tzOffsetSec(ts(2026, 1, 1), "Europe/London")).toBe(0);
  });
});

describe("rollups", () => {
  it("counts listens, minutes, tops and streaks in the listener's time zone", () => {
    const listens = [
      makeListen(ts(2026, 5, 1, 20), 0), // 1 May local
      makeListen(ts(2026, 5, 2, 20), 0), // 2 May
      makeListen(ts(2026, 5, 3, 20), 0), // 3 May
      makeListen(ts(2026, 5, 3, 21), 1),
      makeListen(ts(2026, 5, 3, 22), 2), // no duration -> 3.5 minutes
      makeListen(ts(2026, 6, 1, 3), 1), // 31 May in New York
      makeListen(ts(2026, 6, 1, 5), 1), // 1 June in New York: outside
    ].map(listenToTuple);
    const win = periodWindow("month", "2026-05", "America/New_York");
    const r = buildRollup(listens, { tz: "America/New_York", ...win, period: "month", start: "2026-05" });
    expect(r.listens).toBe(6);
    expect(r.minutes).toBe(Math.round((210000 * 3 + 185000 * 2 + FALLBACK_DURATION_MS) / 60000));
    expect(r.artists[0]).toMatchObject({ name: "Neon Coast", plays: 4 });
    expect(r.tracks[0]).toMatchObject({ title: "Night Drive", plays: 3, release: "Afterglow" });
    expect(r.obsession).toMatchObject({ title: "Night Drive", days: 3, from: "2026-05-01", to: "2026-05-03" });
    expect(r.longestStreak).toMatchObject({ days: 3 });
    expect(r.days["2026-05-31"]).toBe(1);
    expect(r.hours[16]).toBe(3); // 20:00 UTC is 16:00 in New York
    expect(r.services["spotify.com"]).toBe(6);
  });
});
