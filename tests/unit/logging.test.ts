import { describe, expect, it } from "vitest";

import { fakeServer } from "../helpers/fake-server";
import { memoryDb } from "../helpers/node-db";
import { toDaily, toFood, type Row } from "@/lib/data/rows";
import { pull, push, isPermanent } from "@/lib/data/sync";
import {
  applyPull,
  claim,
  deleteFood,
  discardFailed,
  logFoods,
  outboxState,
  pendingOps,
  readAchievements,
  readDaily,
  readFood,
  readReport,
  saveCoach,
  saveReport,
  unlockAchievements,
} from "@/lib/db/local";
import { entriesFromText, repeatEntry } from "@/lib/logging";
import { dailyColumns, rollUp, targetsForDate } from "@/lib/rollup";
import { toGoal, toProfile } from "@/lib/data/rows";
import { syncWindow } from "@/lib/data/sync";

/*
 * Logging on the phone: written locally first, queued, and carried to the
 * server in order — and the day's rollup kept the way the website keeps it.
 */

const ME = "user-me";
const TODAY = "2026-09-18";
const AT = "2026-09-18T12:00:00.000Z";

const TARGETS = {
  bmr: 1876, tdee: 2580, calories: 2126, deficit: 454,
  protein: 155, carbs: 233, fat: 62, fiber: 30, sugar: 53, deficitClamped: false,
};

const profileRow: Row = {
  id: ME, email: "me@example.com", display_name: "Mobile Check", age: 31, gender: "male",
  height_cm: "175.0", starting_weight_kg: "98.4", current_weight_kg: "95.4",
  target_weight_kg: "82.0", weekly_loss_kg: "0.50", activity_level: "light", units: "metric",
  onboarded_at: "2026-08-20T09:00:00+00:00", created_at: "2026-08-20T09:00:00+00:00",
};
const goalRow = (id: string, from: string, targets: Record<string, unknown> = TARGETS): Row => ({
  id, user_id: ME, effective_from: from, age: 31, gender: "male", height_cm: "175.0",
  weight_kg: "98.4", target_weight_kg: "82.0", weekly_loss_kg: "0.50", activity_level: "light",
  targets, created_at: `${from}T08:00:00+00:00`,
});

let n = 0;
const ctx = (over: Partial<{ now: string; date: string }> = {}) => ({
  owner: ME,
  date: over.date ?? TODAY,
  now: over.now ?? AT,
  newId: () => `id-${(n += 1)}`,
});

/** A phone that has synced once, with the server's copy of the account. */
async function phone(serverFood: Row[] = []) {
  const { db } = await memoryDb();
  await claim(db, ME);
  const server = fakeServer({ profile: profileRow, goals: [goalRow("g1", "2026-08-20")], food: serverFood });
  await pull(db, server.remote, ME, TODAY, AT);
  return { db, server };
}

describe("the website's rules, as the phone applies them", () => {
  it("uses the earliest plan for days before it, as the website does", () => {
    const goals = [goalRow("g1", "2026-09-01"), goalRow("g2", "2026-09-10", { ...TARGETS, calories: 1900 })].map(toGoal);
    const profile = toProfile(profileRow);
    expect(targetsForDate(goals, profile, "2026-08-15").calories).toBe(2126); // before any plan
    expect(targetsForDate(goals, profile, "2026-09-05").calories).toBe(2126);
    expect(targetsForDate(goals, profile, "2026-09-12").calories).toBe(1900);
  });

  it("derives a sugar ceiling for plans saved before sugar existed", () => {
    const old = toGoal(goalRow("g0", "2026-08-01", { ...TARGETS, sugar: 0 }));
    expect(targetsForDate([old], toProfile(profileRow), TODAY).sugar).toBe(Math.round((2126 * 0.1) / 4));
  });

  it("rounds a day's totals the way recomputeDay does", () => {
    const eggs = toFood({ ...entriesFromText("three scrambled eggs", ctx())![0] });
    const r = rollUp([eggs, eggs], TARGETS);
    expect(r.entryCount).toBe(2);
    expect(Number.isInteger(r.totals.calories)).toBe(true);
    expect(r.totals.protein).toBe(Math.round(eggs.protein * 2 * 10) / 10);
    const cols = dailyColumns(ME, TODAY, TARGETS, r, AT);
    expect(cols).toMatchObject({ user_id: ME, log_date: TODAY, calorie_target: 2126, entry_count: 2 });
    // The coach note is not ours to overwrite.
    expect(cols).not.toHaveProperty("coach");
  });
});

describe("turning text into meals", () => {
  it("reads the food table like the website's offline path", () => {
    const rows = entriesFromText("two boiled eggs and a banana", ctx())!;
    expect(rows.map((r) => r.name)).toEqual(expect.arrayContaining([expect.stringMatching(/egg/i), expect.stringMatching(/banana/i)]));
    for (const r of rows) {
      expect(r.source).toBe("estimator");
      expect(r.user_id).toBe(ME);
      expect(r.log_date).toBe(TODAY);
      expect(Number.isInteger(r.calories)).toBe(true);
      expect(r.raw_input).toBe("two boiled eggs and a banana");
    }
    // Each row its own id, and a time that keeps them in the order typed.
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    expect(rows.map((r) => r.created_at)).toEqual([...rows.map((r) => r.created_at)].sort());
  });

  it("logs nothing for nothing", () => {
    expect(entriesFromText("   ", ctx())).toBeNull();
  });

  it("repeats a meal as a copy with a new id and today's date", () => {
    const eggs = toFood(entriesFromText("three scrambled eggs", ctx({ date: "2026-09-10" }))![0]);
    const again = repeatEntry(eggs, ctx());
    expect(again.id).not.toBe(eggs.id);
    expect(again).toMatchObject({ log_date: TODAY, name: eggs.name, calories: eggs.calories, meal: eggs.meal });
  });
});

describe("writing on the phone", () => {
  it("shows a meal at once, and queues it with the day's rebuild", async () => {
    const { db } = await phone();
    const rows = entriesFromText("a banana", ctx())!;
    await logFoods(db, rows, AT);

    expect((await readFood(db, TODAY, TODAY)).map((f) => f.id)).toEqual(rows.map((r) => r.id));
    const [day] = await readDaily(db, TODAY, TODAY);
    expect(day.totals.calories).toBe(rows[0].calories);
    expect(day.entryCount).toBe(1);

    const ops = await pendingOps(db);
    expect(ops.map((o) => o.op)).toEqual(["add_food", "recompute_day"]);
    const state = await outboxState(db);
    expect(state.unsynced.has(rows[0].id)).toBe(true);
    // One meal is one change to the person, though it is two jobs in the queue.
    expect(state).toMatchObject({ waiting: 2, changes: 1 });
  });

  it("keeps one rebuild per day, after the latest write", async () => {
    const { db } = await phone();
    await logFoods(db, entriesFromText("a banana", ctx())!, AT);
    await logFoods(db, entriesFromText("an apple", ctx())!, AT);
    expect((await pendingOps(db)).map((o) => o.op)).toEqual(["add_food", "add_food", "recompute_day"]);
  });

  it("deletes at once, and still tells the server", async () => {
    const { db } = await phone();
    const [banana] = entriesFromText("a banana", ctx())!;
    await logFoods(db, [banana], AT);
    await deleteFood(db, banana.id, TODAY, AT);

    expect(await readFood(db, TODAY, TODAY)).toEqual([]);
    expect((await readDaily(db, TODAY, TODAY))[0].entryCount).toBe(0);
    expect((await pendingOps(db)).map((o) => o.op)).toEqual(["add_food", "delete_food", "recompute_day"]);
  });
});

describe("pushing to the server", () => {
  it("sends meals in order, then writes the day from what the server holds", async () => {
    const { db, server } = await phone();
    const rows = entriesFromText("two boiled eggs and a banana", ctx())!;
    await logFoods(db, rows, AT);

    expect(await push(db, server.remote, ME, AT)).toBe(rows.length + 1);
    expect([...server.food.keys()]).toEqual(rows.map((r) => r.id));
    const day = toDaily(server.daily.get(TODAY)!);
    expect(day.entryCount).toBe(rows.length);
    expect(day.totals.calories).toBe(rows.reduce((a, r) => a + r.calories, 0));
    expect(await pendingOps(db)).toEqual([]);
    expect((await outboxState(db)).unsynced.size).toBe(0);
  });

  it("counts a meal logged on the website in the day it writes", async () => {
    const website = { ...entriesFromText("a bowl of oatmeal", ctx())![0], id: "from-web" };
    const { db, server } = await phone([website]);
    await logFoods(db, entriesFromText("a banana", ctx())!, AT);
    await push(db, server.remote, ME, AT);
    expect(toDaily(server.daily.get(TODAY)!).entryCount).toBe(2);
  });

  it("keeps a coach note already on the day", async () => {
    const { db, server } = await phone();
    server.daily.set(TODAY, { id: "d1", user_id: ME, log_date: TODAY, coach: { headline: "Nice" }, coach_signature: "abc" });
    await logFoods(db, entriesFromText("a banana", ctx())!, AT);
    await push(db, server.remote, ME, AT);
    expect(server.daily.get(TODAY)).toMatchObject({ coach: { headline: "Nice" }, coach_signature: "abc", entry_count: 1 });
  });

  it("stops where the connection dropped, and resumes there without doubling", async () => {
    const { db, server } = await phone();
    const rows = entriesFromText("two boiled eggs and a banana", ctx())!;
    await logFoods(db, rows, AT);

    // The first insert lands, then the signal goes.
    let calls = 0;
    const flaky = {
      ...server.remote,
      insertFood: async (row: Row) => {
        calls += 1;
        if (calls === 2) throw new Error("Network request failed");
        return server.remote.insertFood(row);
      },
    };
    await expect(push(db, flaky, ME, AT)).rejects.toThrow("Network");
    expect(server.food.size).toBe(1);
    expect((await pendingOps(db)).length).toBe(rows.length); // the rest, plus the rebuild

    await push(db, server.remote, ME, AT);
    expect(server.food.size).toBe(rows.length);
    expect(await pendingOps(db)).toEqual([]);
  });

  it("does not let a meal the server refuses block the rest", async () => {
    const { db, server } = await phone();
    const [bad] = entriesFromText("a banana", ctx())!;
    const [good] = entriesFromText("an apple", ctx())!;
    server.state.reject.add(bad.name);
    await logFoods(db, [bad], AT);
    await logFoods(db, [good], AT);

    await push(db, server.remote, ME, AT);
    expect([...server.food.keys()]).toEqual([good.id]);
    const state = await outboxState(db);
    expect(state.refused.get(bad.id)).toMatch(/check constraint/);
    expect(state.waiting).toBe(0);

    // Giving up on it takes it off the phone too.
    await discardFailed(db, AT);
    expect((await readFood(db, TODAY, TODAY)).map((f) => f.id)).toEqual([good.id]);
    expect((await outboxState(db)).refused.size).toBe(0);
  });

  it("classifies failures: the data's fault, or the moment's", () => {
    expect([400, 403, 404, 409, 422].every(isPermanent)).toBe(true);
    expect([0, 401, 408, 429, 500, 503].some(isPermanent)).toBe(false);
  });
});

describe("pulling while writes wait", () => {
  it("keeps an unsent meal through a pull that has never heard of it", async () => {
    const { db, server } = await phone();
    const [banana] = entriesFromText("a banana", ctx())!;
    await logFoods(db, [banana], AT);

    // The server's picture does not include the banana yet.
    const window = syncWindow(TODAY);
    await applyPull(
      db,
      { profile: profileRow, goals: [goalRow("g1", "2026-08-20")], weights: [], window, food: [], daily: [], achievements: [] },
      ME,
      AT,
    );
    expect((await readFood(db, TODAY, TODAY)).map((f) => f.id)).toEqual([banana.id]);
    expect((await readDaily(db, TODAY, TODAY))[0].entryCount).toBe(1);

    // And once it is sent, the next pull agrees with the phone.
    await push(db, server.remote, ME, AT);
    await pull(db, server.remote, ME, TODAY, AT);
    expect((await readFood(db, TODAY, TODAY)).map((f) => f.id)).toEqual([banana.id]);
  });

  it("keeps an unsent delete through a pull that still has the meal", async () => {
    const website = { ...entriesFromText("a banana", ctx())![0], id: "on-server" };
    const { db, server } = await phone([website]);
    server.state.offline = true;
    await deleteFood(db, "on-server", TODAY, AT);

    await applyPull(
      db,
      { profile: profileRow, goals: [], weights: [], window: syncWindow(TODAY), food: [website], daily: [], achievements: [] },
      ME,
      AT,
    );
    expect(await readFood(db, TODAY, TODAY)).toEqual([]);
  });
});

describe("coach notes and badges travel like meals", () => {
  const note = { headline: "Dialled in today", message: "Good day.", tone: "celebrate" as const, nextMove: "" };

  it("a note is on the day at once, survives a pull, and lands on the server's row", async () => {
    const { db, server } = await phone();
    await logFoods(db, entriesFromText("a banana", ctx())!, AT);
    server.state.offline = true;
    await saveCoach(db, TODAY, note, "sig-1", AT);
    expect((await readDaily(db, TODAY, TODAY))[0]).toMatchObject({ coach: note, coachSignature: "sig-1" });

    // A pull from a server that has neither the meal nor the note keeps both.
    server.state.offline = false;
    await pull(db, server.remote, ME, TODAY, AT);
    expect((await readDaily(db, TODAY, TODAY))[0]).toMatchObject({ coach: note, entryCount: 1 });

    await push(db, server.remote, ME, AT);
    expect(server.daily.get(TODAY)).toMatchObject({ coach: note, coach_signature: "sig-1", entry_count: 1 });
    // And a later rebuild of the day keeps it, as the website's does.
    await logFoods(db, entriesFromText("an apple", ctx())!, AT);
    await push(db, server.remote, ME, AT);
    expect(server.daily.get(TODAY)).toMatchObject({ coach: note, entry_count: 2 });
  });

  it("only the newest unsent note for a day is sent", async () => {
    const { db, server } = await phone();
    await logFoods(db, entriesFromText("a banana", ctx())!, AT);
    await saveCoach(db, TODAY, note, "sig-1", AT);
    await saveCoach(db, TODAY, { ...note, headline: "Second" }, "sig-2", AT);
    expect((await pendingOps(db)).filter((o) => o.op === "set_coach")).toHaveLength(1);
    await push(db, server.remote, ME, AT);
    expect(server.daily.get(TODAY)).toMatchObject({ coach: { headline: "Second" }, coach_signature: "sig-2" });
  });

  it("notes and badges are not counted as changes someone would lose by signing out", async () => {
    const { db } = await phone();
    await logFoods(db, entriesFromText("a banana", ctx())!, AT);
    await saveCoach(db, TODAY, note, "sig-1", AT);
    await unlockAchievements(db, ME, ["ignition"], TODAY, AT);
    const state = await outboxState(db);
    expect([state.changes, state.waiting]).toEqual([1, 4]);
  });

  it("a badge is held on the phone, kept through a pull, and recorded once on the server", async () => {
    const { db, server } = await phone();
    server.state.offline = true;
    await unlockAchievements(db, ME, ["ignition"], TODAY, AT);
    server.state.offline = false;
    await pull(db, server.remote, ME, TODAY, AT);
    expect(await readAchievements(db)).toEqual([{ key: "ignition", unlockedOn: TODAY }]);

    server.achievements.set("streak-3", { user_id: ME, key: "streak-3", unlocked_on: "2026-09-01" });
    await unlockAchievements(db, ME, ["ignition"], TODAY, AT); // again: harmless
    await push(db, server.remote, ME, AT);
    await pull(db, server.remote, ME, TODAY, AT);
    expect([...server.achievements.keys()].sort()).toEqual(["ignition", "streak-3"]);
    expect((await readAchievements(db)).map((a) => a.key)).toEqual(["streak-3", "ignition"]);
  });
});

describe("a note for a day whose meals came without a row", () => {
  it("builds the row, here and on the server, ahead of the note", async () => {
    const meal = { ...entriesFromText("a banana", ctx())![0], id: "from-elsewhere" };
    const { db, server } = await phone([meal]);
    expect(await readDaily(db, TODAY, TODAY)).toEqual([]);
    await saveCoach(db, TODAY, { headline: "h", message: "m", tone: "steady", nextMove: "" }, "sig", AT);
    expect((await readDaily(db, TODAY, TODAY))[0]).toMatchObject({ entryCount: 1, coachSignature: "sig" });
    expect((await pendingOps(db)).map((o) => o.op)).toEqual(["recompute_day", "set_coach"]);
    await push(db, server.remote, ME, AT);
    expect(server.daily.get(TODAY)).toMatchObject({ entry_count: 1, coach_signature: "sig" });
  });
});

describe("recaps travel like everything else", () => {
  const report = { title: "Steady as it goes", summary: "Fine.", wins: ["a"], improvements: ["b"], mission: "c", grade: "B" as const };

  it("a recap is on the phone at once, survives a pull, and replaces the period's last one on the server", async () => {
    const { db, server } = await phone();
    server.state.offline = true;
    await saveReport(db, { owner: ME, period: "7d", periodStart: "2026-09-12", periodEnd: TODAY, signature: "sig", report }, AT);
    expect(await readReport(db, "7d", "sig")).toEqual(report);
    expect(await readReport(db, "7d", "other")).toBeNull();
    server.state.offline = false;
    await pull(db, server.remote, ME, TODAY, AT);
    expect(await readReport(db, "7d", "sig")).toEqual(report);
    await push(db, server.remote, ME, AT);
    expect(server.reports.get("7d")).toMatchObject({ user_id: ME, signature: "sig", report, period_start: "2026-09-12" });
    await pull(db, server.remote, ME, TODAY, AT);
    expect(await readReport(db, "7d", "sig")).toEqual(report);
  });
});
