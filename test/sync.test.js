import { describe, it, expect } from "vitest";
import { createTestContext, randomListens, makeListen, cachedTuples, sortedTs } from "./helpers.js";
import { syncStep, runCron, loadUser, deleteUser, getStatus, evictForSpace } from "../server/sync.js";
import { BusyError } from "../server/errors.js";
import { getRollup } from "../server/rollups.js";

const DAY = 86400;
const ts = (y, m, d, h = 0) => Date.UTC(y, m - 1, d, h) / 1000;

async function syncUntilReady(ctx, name, from, maxSteps = 50) {
  let status;
  for (let i = 0; i < maxSteps; i++) {
    status = await syncStep(ctx, name, { from });
    if (status.ready) return { status, steps: i + 1 };
  }
  throw new Error(`not ready after ${maxSteps} steps: ${JSON.stringify(status)}`);
}

describe("first sync", () => {
  it("caches every listen from the requested start, month by month", async () => {
    const { ctx, db, fakeLb } = await createTestContext();
    const listens = randomListens(ts(2025, 6, 1), ts(2026, 12, 3, 9), 2500);
    fakeLb.addUser("Marcelo1989", listens);

    const from = ts(2026, 1, 1);
    const { status } = await syncUntilReady(ctx, "marcelo1989", from);

    expect(status.user).toBe("Marcelo1989");
    expect(status.ready).toBe(true);
    // From Dec 2025 so the earliest time zones still see all of 1 January.
    expect(status.coveredFrom).toBe(ts(2025, 12, 1));
    const expected = sortedTs(listens.filter((l) => l.listened_at >= ts(2025, 12, 1)));
    const cached = await cachedTuples(db, "marcelo1989");
    expect(sortedTs(cached)).toEqual(expected);
    expect(status.months.map((m) => m.month)).toEqual([
      "2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06",
      "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12",
    ]);
    // 3 Dec 10:00 UTC: November ended less than 62 hours ago, so it is not final yet.
    expect(status.finalThrough).toBe("2026-10");
    expect(status.months.find((m) => m.month === "2026-10").final).toBe(true);
    expect(status.months.find((m) => m.month === "2026-11").final).toBe(false);
  });

  it("does not store anything for an unknown user", async () => {
    const { ctx, db } = await createTestContext();
    await expect(syncStep(ctx, "nobody", { from: ts(2026, 1, 1) })).rejects.toMatchObject({ status: 404 });
    const { rows } = await db.query("SELECT count(*)::int AS n FROM users");
    expect(rows[0].n).toBe(0);
  });

  it("resumes across steps when the time budget runs out", async () => {
    const { ctx, db, fakeLb } = await createTestContext({ config: { stepBudgetMs: 6000 } });
    const listens = randomListens(ts(2025, 12, 1), ts(2026, 12, 3, 9), 3000, 11);
    fakeLb.addUser("steady", listens);
    const { steps } = await syncUntilReady(ctx, "steady", ts(2026, 1, 1));
    expect(steps).toBeGreaterThan(3);
    expect(sortedTs(await cachedTuples(db, "steady"))).toEqual(sortedTs(listens));
  });

  it("keeps listens that share a second across a page boundary", async () => {
    const { ctx, db, fakeLb } = await createTestContext();
    const base = ts(2026, 6, 15, 12);
    const listens = [];
    for (let i = 0; i < 95; i++) listens.push(makeListen(base + 1000 + i, i));
    for (let i = 0; i < 30; i++) listens.push(makeListen(base, i)); // 30 listens in one second
    for (let i = 0; i < 80; i++) listens.push(makeListen(base - 1000 - i, i));
    fakeLb.addUser("burst", listens);
    await syncUntilReady(ctx, "burst", ts(2026, 1, 1));
    const cached = await cachedTuples(db, "burst");
    expect(cached.length).toBe(listens.length);
    expect(sortedTs(cached)).toEqual(sortedTs(listens));
  });

  it("handles a user with no listens", async () => {
    const { ctx, fakeLb } = await createTestContext();
    fakeLb.addUser("quiet", []);
    const { status } = await syncUntilReady(ctx, "quiet", ts(2026, 1, 1));
    expect(status.months).toEqual([]);
  });
});

describe("keeping up to date", () => {
  it("picks up new listens and late listens with older timestamps", async () => {
    const { ctx, db, clock, fakeLb } = await createTestContext();
    const listens = randomListens(ts(2026, 1, 1), ts(2026, 12, 3, 9), 800, 3);
    fakeLb.addUser("fresh", listens);
    await syncUntilReady(ctx, "fresh", ts(2026, 1, 1));

    clock.advance(3 * 3600 * 1000);
    const newer = [makeListen(ts(2026, 12, 3, 12), 1), makeListen(ts(2026, 12, 3, 12) + 200, 2)];
    const late = [makeListen(ts(2026, 12, 2, 1), 3)]; // offline listen submitted a day late
    fakeLb.add("fresh", [...newer, ...late]);

    const before = fakeLb.listensCalls;
    const { status } = await syncUntilReady(ctx, "fresh", ts(2026, 1, 1));
    expect(fakeLb.listensCalls - before).toBeLessThanOrEqual(2);
    expect(status.ready).toBe(true);
    expect(sortedTs(await cachedTuples(db, "fresh"))).toEqual(sortedTs(fakeLb.all("fresh")));
  });

  it("does not call ListenBrainz again within the refresh interval", async () => {
    const { ctx, fakeLb } = await createTestContext();
    fakeLb.addUser("calm", randomListens(ts(2026, 1, 1), ts(2026, 12, 3), 300, 5));
    await syncUntilReady(ctx, "calm", ts(2026, 1, 1));
    const before = fakeLb.calls;
    const { status } = await syncUntilReady(ctx, "calm", ts(2026, 1, 1));
    expect(status.ready).toBe(true);
    expect(fakeLb.calls).toBe(before);
  });

  it("re-reads a month in full once it becomes final", async () => {
    const { ctx, db, clock, fakeLb } = await createTestContext();
    fakeLb.addUser("late", randomListens(ts(2026, 1, 1), ts(2026, 12, 3, 9), 600, 9));
    await syncUntilReady(ctx, "late", ts(2026, 1, 1));

    // A week later a scrobbler finally submits a listen from 10 November:
    // older than the 72-hour overlap, so only the finalization pass sees it.
    clock.set(Date.UTC(2026, 11, 3, 13));
    fakeLb.add("late", [makeListen(ts(2026, 11, 10, 8), 4)]);
    clock.set(Date.UTC(2026, 11, 4, 0));
    await runCron(ctx);

    const user = await loadUser(db, "late");
    expect(user.finalThrough).toBe("2026-11");
    expect(sortedTs(await cachedTuples(db, "late"))).toEqual(sortedTs(fakeLb.all("late")));
  });
});

describe("changes to old listens", () => {
  it("notices an import into an old month and re-checks the cache", async () => {
    const { ctx, db, clock, fakeLb } = await createTestContext();
    fakeLb.addUser("importer", randomListens(ts(2025, 12, 1), ts(2026, 12, 3, 9), 900, 21));
    await syncUntilReady(ctx, "importer", ts(2026, 1, 1));
    // The first refresh after a backfill sets the count baseline.
    clock.advance(10 * 60 * 1000);
    await syncUntilReady(ctx, "importer", ts(2026, 1, 1));
    const rollupBefore = await getRollup(ctx, "importer", { period: "month", start: "2026-03", tz: "UTC" });
    expect(rollupBefore.final).toBe(true);

    fakeLb.add("importer", randomListens(ts(2026, 3, 1), ts(2026, 3, 31), 40, 99));
    clock.advance(10 * 60 * 1000);
    await syncUntilReady(ctx, "importer", ts(2026, 1, 1));
    expect((await loadUser(db, "importer")).dirty).toBe(false); // seen once: wait for confirmation
    clock.advance(10 * 60 * 1000);
    await syncUntilReady(ctx, "importer", ts(2026, 1, 1));
    expect((await loadUser(db, "importer")).dirty).toBe(true);

    await runCron(ctx);
    const user = await loadUser(db, "importer");
    expect(user.dirty).toBe(false);
    expect(sortedTs(await cachedTuples(db, "importer"))).toEqual(sortedTs(fakeLb.all("importer")));
    const rollupAfter = await getRollup(ctx, "importer", { period: "month", start: "2026-03", tz: "UTC" });
    expect(rollupAfter.rollup.listens).toBe(rollupBefore.rollup.listens + 40);
  });

  it("removes listens deleted from ListenBrainz", async () => {
    const { ctx, db, clock, fakeLb } = await createTestContext();
    fakeLb.addUser("tidy", randomListens(ts(2026, 1, 1), ts(2026, 12, 3, 9), 500, 31));
    await syncUntilReady(ctx, "tidy", ts(2026, 1, 1));
    clock.advance(10 * 60 * 1000);
    await syncUntilReady(ctx, "tidy", ts(2026, 1, 1));

    fakeLb.remove("tidy", (l) => l.listened_at >= ts(2026, 4, 1) && l.listened_at < ts(2026, 4, 8));
    for (let i = 0; i < 2; i++) {
      clock.advance(10 * 60 * 1000);
      await syncUntilReady(ctx, "tidy", ts(2026, 1, 1));
    }
    await runCron(ctx);
    expect(sortedTs(await cachedTuples(db, "tidy"))).toEqual(sortedTs(fakeLb.all("tidy")));
  });
});

describe("leases, coverage and deletion", () => {
  it("lets only one request sync a user at a time", async () => {
    const { ctx, fakeLb } = await createTestContext();
    fakeLb.addUser("twins", randomListens(ts(2026, 1, 1), ts(2026, 12, 3), 400, 2));
    const [a, b] = await Promise.all([
      syncStep(ctx, "twins", { from: ts(2026, 1, 1) }),
      syncStep(ctx, "twins", { from: ts(2026, 1, 1) }),
    ]);
    expect([a.busy, b.busy].filter(Boolean).length).toBe(1);
  });

  it("extends coverage further back when asked for an older year", async () => {
    const { ctx, db, fakeLb } = await createTestContext();
    const listens = randomListens(ts(2024, 1, 1), ts(2026, 12, 3), 1500, 4);
    fakeLb.addUser("historian", listens);
    await syncUntilReady(ctx, "historian", ts(2026, 1, 1));
    const { status } = await syncUntilReady(ctx, "historian", ts(2025, 1, 1));
    expect(status.coveredFrom).toBe(ts(2024, 12, 1));
    expect(sortedTs(await cachedTuples(db, "historian"))).toEqual(
      sortedTs(listens.filter((l) => l.listened_at >= ts(2024, 12, 1)))
    );
  });

  it("stops at the start of a user's history", async () => {
    const { ctx, fakeLb } = await createTestContext();
    fakeLb.addUser("newbie", randomListens(ts(2026, 9, 10), ts(2026, 12, 3), 200, 8));
    const { status } = await syncUntilReady(ctx, "newbie", ts(2020, 1, 1));
    expect(status.ready).toBe(true);
    expect(status.historyFrom).toBeGreaterThanOrEqual(ts(2026, 9, 10));
  });

  it("forgets a user and every cached listen", async () => {
    const { ctx, db, fakeLb } = await createTestContext();
    fakeLb.addUser("leaver", randomListens(ts(2026, 1, 1), ts(2026, 12, 3), 300, 6));
    await syncUntilReady(ctx, "leaver", ts(2026, 1, 1));
    expect(await deleteUser(db, "leaver")).toBe(true);
    const { rows } = await db.query("SELECT count(*)::int AS n FROM listen_chunks");
    expect(rows[0].n).toBe(0);
    expect(await getStatus(ctx, "leaver")).toBeNull();
  });

  it("cron deletes users who have not visited in the retention period", async () => {
    const { ctx, db, clock, fakeLb } = await createTestContext();
    fakeLb.addUser("gone", randomListens(ts(2026, 1, 1), ts(2026, 12, 3), 100, 6));
    await syncUntilReady(ctx, "gone", ts(2026, 1, 1));
    clock.advance(181 * DAY * 1000);
    const summary = await runCron(ctx);
    expect(summary.expired).toBe(1);
    expect(await loadUser(db, "gone")).toBeNull();
  });
});

describe("busy server and storage budget", () => {
  it("remembers a first visit that hit a busy ListenBrainz and fills it in from cron", async () => {
    const { ctx, db, fakeLb } = await createTestContext();
    const listens = randomListens(ts(2026, 1, 1), ts(2026, 12, 3), 400, 12);
    fakeLb.addUser("Patient", listens);
    const busyCtx = {
      ...ctx,
      lb: { ...ctx.lb, getListenCount: async () => { throw new BusyError(9000); } },
    };
    await expect(syncStep(busyCtx, "Patient", { from: ts(2026, 1, 1) })).rejects.toMatchObject({ code: "busy" });
    expect((await loadUser(db, "patient")).syncedTo).toBeNull();

    await runCron(ctx);
    const user = await loadUser(db, "patient");
    expect(user.displayName).toBe("Patient");
    expect(user.coveredFrom).toBe(ts(2025, 12, 1));
    expect(sortedTs(await cachedTuples(db, "patient"))).toEqual(sortedTs(listens));
  });

  it("forgets the least recently seen users when over the storage budget", async () => {
    const { ctx, db, clock, fakeLb } = await createTestContext();
    for (const [i, name] of ["old", "middle", "recent"].entries()) {
      fakeLb.addUser(name, randomListens(ts(2026, 1, 1), ts(2026, 12, 3), 300, 40 + i));
      await syncUntilReady(ctx, name, ts(2026, 1, 1));
      clock.advance(3600 * 1000);
    }
    const { rows } = await db.query("SELECT SUM(octet_length(data))::float8 AS b FROM listen_chunks");
    const total = Number(rows[0].b);
    const evicted = await evictForSpace({ ...ctx, config: { ...ctx.config, storageBudgetMb: (total * 0.6) / 1048576 } });
    expect(evicted).toBe(2);
    expect(await loadUser(db, "old")).toBeNull();
    expect(await loadUser(db, "middle")).toBeNull();
    expect(await loadUser(db, "recent")).not.toBeNull();
  });
});
