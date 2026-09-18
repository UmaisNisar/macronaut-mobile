import { describe, expect, it } from "vitest";

import { fakeServer } from "../helpers/fake-server";
import { memoryDb } from "../helpers/node-db";
import type { Row } from "@/lib/data/rows";
import { fetchMonth, monthRange, pull } from "@/lib/data/sync";
import { claim, isCovered, logFoods, readCoverage, readDaily, readFood, searchFood } from "@/lib/db/local";
import { entriesFromText } from "@/lib/logging";

/*
 * Older days on the phone: what it may show without asking, fetching a month
 * from before the sync window, and searching what it holds.
 */

const ME = "user-me";
const TARGETS = { bmr: 1876, tdee: 2580, calories: 2126, deficit: 454, protein: 155, carbs: 233, fat: 62, fiber: 30, sugar: 53, deficitClamped: false };
const profileRow: Row = {
  id: ME, email: "me@example.com", display_name: "Mobile Check", age: 31, gender: "male",
  height_cm: "175.0", starting_weight_kg: "98.4", current_weight_kg: "95.4",
  target_weight_kg: "82.0", weekly_loss_kg: "0.50", activity_level: "light", units: "metric",
  onboarded_at: "2026-01-01T09:00:00+00:00", created_at: "2026-01-01T09:00:00+00:00",
};
const goalRow: Row = {
  id: "g1", user_id: ME, effective_from: "2026-01-01", age: 31, gender: "male", height_cm: "175.0",
  weight_kg: "98.4", target_weight_kg: "82.0", weekly_loss_kg: "0.50", activity_level: "light",
  targets: TARGETS, created_at: "2026-01-01T08:00:00+00:00",
};
const meal = (id: string, date: string, name: string, kcal = 300): Row => ({
  id, user_id: ME, log_date: date, meal: "lunch", name, quantity: "1 serving", emoji: "🍽️",
  calories: kcal, protein: 10, carbs: 30, fat: 10, fiber: 2, sugar: 3, confidence: "high",
  assumptions: [], alternatives: [], raw_input: name, source: "ai", created_at: `${date}T12:00:00+00:00`,
});
const dayRow = (date: string, kcal: number): Row => ({
  id: `d-${date}`, user_id: ME, log_date: date, bmr: 1876, tdee: 2580, deficit: 454, deficit_clamped: false,
  calorie_target: 2126, protein_target: 155, carb_target: 233, fat_target: 62, fiber_target: 30, sugar_target: 53,
  total_calories: kcal, total_protein: 10, total_carbs: 30, total_fat: 10, total_fiber: 2, total_sugar: 3,
  entry_count: 1, score: 40, status: "under", coach: null, coach_generated_at: null, coach_signature: null,
  updated_at: `${date}T20:00:00+00:00`,
});

const TODAY = "2026-09-18";
const AT = "2026-09-18T12:00:00.000Z";

async function phone(food: Row[] = [], daily: Row[] = []) {
  const { db } = await memoryDb();
  await claim(db, ME);
  const server = fakeServer({ profile: profileRow, goals: [goalRow], food, daily });
  return { db, server };
}

describe("what the phone holds", () => {
  it("covers the sync window after a pull, and nothing before it", async () => {
    const { db, server } = await phone();
    expect(isCovered(await readCoverage(db), TODAY)).toBe(false);
    await pull(db, server.remote, ME, TODAY, AT);
    const c = await readCoverage(db);
    expect(c.from).toBe("2026-08-08");
    expect(isCovered(c, "2026-08-08")).toBe(true);
    expect(isCovered(c, "2026-08-07")).toBe(false);
  });

  it("keeps days it pulled before as the window moves on", async () => {
    const { db, server } = await phone();
    await pull(db, server.remote, ME, TODAY, AT);
    await pull(db, server.remote, ME, "2026-09-25", AT);
    expect((await readCoverage(db)).from).toBe("2026-08-08");
  });

  it("stops claiming old days after a gap it never synced across", async () => {
    const { db, server } = await phone();
    await pull(db, server.remote, ME, TODAY, AT);
    // Two months without a sync: the days in between were never fetched.
    await pull(db, server.remote, ME, "2026-11-30", AT);
    const c = await readCoverage(db);
    expect(c.from).toBe("2026-10-20");
    expect(isCovered(c, "2026-09-18")).toBe(false);
  });
});

describe("fetching an older month", () => {
  const old = [meal("m1", "2026-06-10", "Chicken Karahi", 700), meal("m2", "2026-06-30", "Porridge"), meal("m3", "2026-07-06", "Dal")];
  const oldDays = [dayRow("2026-06-10", 700), dayRow("2026-06-30", 300), dayRow("2026-07-06", 300)];

  it("brings the month and a week either side, and remembers the month", async () => {
    const { db, server } = await phone(old, oldDays);
    await pull(db, server.remote, ME, TODAY, AT);
    expect(monthRange("2026-06-15", TODAY)).toEqual({ start: "2026-05-25", end: "2026-07-07" });

    await fetchMonth(db, server.remote, ME, "2026-06-15", TODAY, AT);
    expect((await readFood(db, "2026-05-01", "2026-07-31")).map((f) => f.name)).toEqual(["Chicken Karahi", "Porridge", "Dal"]);
    expect((await readDaily(db, "2026-06-01", "2026-06-30")).map((d) => d.logDate)).toEqual(["2026-06-10", "2026-06-30"]);
    const c = await readCoverage(db);
    expect(isCovered(c, "2026-06-01")).toBe(true);
    // July's edge days came along for the calendar, but July is not claimed.
    expect(isCovered(c, "2026-07-06")).toBe(false);
  });

  it("replaces the month exactly, so a meal deleted on the website goes", async () => {
    const { db, server } = await phone(old, oldDays);
    await pull(db, server.remote, ME, TODAY, AT);
    await fetchMonth(db, server.remote, ME, "2026-06-15", TODAY, AT);
    server.food.delete("m2");
    await fetchMonth(db, server.remote, ME, "2026-06-15", TODAY, AT);
    expect((await readFood(db, "2026-06-01", "2026-06-30")).map((f) => f.id)).toEqual(["m1"]);
  });

  it("keeps a meal backfilled on the phone that has not been sent yet", async () => {
    const { db, server } = await phone(old, oldDays);
    await pull(db, server.remote, ME, TODAY, AT);
    server.state.offline = true;
    let n = 0;
    const rows = entriesFromText("a banana", { owner: ME, date: "2026-06-12", now: AT, newId: () => `new-${++n}` })!;
    await logFoods(db, rows, AT);
    server.state.offline = false;
    await fetchMonth(db, server.remote, ME, "2026-06-15", TODAY, AT);
    expect((await readFood(db, "2026-06-12", "2026-06-12")).map((f) => f.name)).toEqual(["Banana"]);
    expect((await readDaily(db, "2026-06-12", "2026-06-12"))[0].entryCount).toBe(1);
  });
});

describe("searching", () => {
  it("finds meals by name, newest first, ignoring case", async () => {
    const { db, server } = await phone(
      [meal("a", "2026-09-01", "Chicken Karahi"), meal("b", "2026-09-10", "Grilled chicken"), meal("c", "2026-09-12", "Dal")],
    );
    await pull(db, server.remote, ME, TODAY, AT);
    expect((await searchFood(db, "CHICKEN", 25)).map((f) => f.id)).toEqual(["b", "a"]);
  });

  it("treats % and _ as letters, not wildcards", async () => {
    const { db, server } = await phone([meal("a", "2026-09-01", "100% juice"), meal("b", "2026-09-02", "Juice")]);
    await pull(db, server.remote, ME, TODAY, AT);
    expect((await searchFood(db, "100%", 25)).map((f) => f.id)).toEqual(["a"]);
    expect(await searchFood(db, "_uice", 25)).toEqual([]);
  });
});

describe("the Journal", () => {
  it("says a month is missing until it has been fetched, then shows its day", async () => {
    const { loadJournal } = await import("@/lib/journal");
    const { db, server } = await phone([meal("m1", "2026-06-10", "Chicken Karahi", 700)], [dayRow("2026-06-10", 700)]);
    await pull(db, server.remote, ME, TODAY, AT);

    // The day's rollup comes with the 120-day pull; its meals do not.
    let j = (await loadJournal(db, { selected: "2026-06-10", month: "2026-06-10", today: TODAY }))!;
    expect(j.missing).toBe(true);
    expect(j.day.entryCount).toBe(1);
    expect(j.entries).toEqual([]);

    await fetchMonth(db, server.remote, ME, "2026-06-10", TODAY, AT);
    j = (await loadJournal(db, { selected: "2026-06-10", month: "2026-06-10", today: TODAY }))!;
    expect(j.missing).toBe(false);
    expect(j.day).toMatchObject({ entryCount: 1, status: "under" });
    expect(j.entries.map((e) => e.name)).toEqual(["Chicken Karahi"]);
    expect(j.monthDays.map((d) => d.logDate)).toEqual(["2026-06-10"]);
    expect(j.coach).toMatchObject({ hasEntries: true, stale: true });
  });

  it("today is never missing, and an empty day has the plan's targets", async () => {
    const { loadJournal } = await import("@/lib/journal");
    const { db, server } = await phone();
    await pull(db, server.remote, ME, TODAY, AT);
    const j = (await loadJournal(db, { selected: TODAY, month: TODAY, today: TODAY }))!;
    expect(j.missing).toBe(false);
    expect(j.day).toMatchObject({ entryCount: 0, status: "unlogged", targets: { calories: 2126 } });
    expect(j.jumps.map((x) => x.iso)).toEqual(["2026-09-18", "2026-09-17", "2026-09-07", "2026-09-04", "2026-08-19"]);
  });
});
