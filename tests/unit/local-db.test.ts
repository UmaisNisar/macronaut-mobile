import { describe, expect, it } from "vitest";

import { memoryDb } from "../helpers/node-db";
import {
  applyPull,
  claim,
  forget,
  readDaily,
  readFood,
  readGoals,
  readProfile,
  readWeights,
  syncedAt,
  type Pull,
} from "@/lib/db/local";
import { migrate, SCHEMA_VERSION } from "@/lib/db/schema";
import { pull, retryDelayMs, syncWindow, SYNC_DAYS, type Remote } from "@/lib/data/sync";
import type { Row } from "@/lib/data/rows";
import { loadToday } from "@/lib/today";

/*
 * The phone's copy of the account, against real SQLite.
 *
 * The rows below are shaped the way Postgres sends them — snake_case, and
 * numerics as strings — because that is what gets stored, and the mappers
 * have to make sense of it on the way back out.
 */

const ME = "user-me";
const TODAY = "2026-09-17";
const AT = "2026-09-17T12:00:00.000Z";

const profileRow = (over: Row = {}): Row => ({
  id: ME,
  email: "me@example.com",
  display_name: "Mobile Check",
  age: 31,
  gender: "male",
  height_cm: "175.0",
  starting_weight_kg: "98.4",
  current_weight_kg: "95.4",
  target_weight_kg: "82.0",
  weekly_loss_kg: "0.50",
  activity_level: "light",
  units: "metric",
  onboarded_at: "2026-08-20T09:00:00+00:00",
  created_at: "2026-08-20T09:00:00+00:00",
  ...over,
});

const TARGETS = {
  bmr: 1876, tdee: 2580, calories: 2126, deficit: 454,
  protein: 155, carbs: 233, fat: 62, fiber: 30, sugar: 53, deficitClamped: false,
};

const goalRow = (id: string, from: string, calories = TARGETS.calories): Row => ({
  id, user_id: ME, effective_from: from, age: 31, gender: "male", height_cm: "175.0",
  weight_kg: "98.4", target_weight_kg: "82.0", weekly_loss_kg: "0.50",
  activity_level: "light", targets: { ...TARGETS, calories },
  created_at: `${from}T08:00:00+00:00`,
});

const foodRow = (id: string, day: string, name: string, calories: number, protein = 10, time = "09:00"): Row => ({
  id, user_id: ME, log_date: day, meal: "breakfast", name, quantity: "1 serving",
  emoji: "🍽️", calories: calories.toFixed(1), protein: protein.toFixed(1),
  carbs: "10.0", fat: "5.0", fiber: "1.0", sugar: "1.0", confidence: "high",
  assumptions: [], alternatives: [], raw_input: name.toLowerCase(), source: "ai",
  created_at: `${day}T${time}:00.000000+00:00`,
});

const dayRow = (id: string, day: string, calories: number): Row => ({
  id, user_id: ME, log_date: day, bmr: 1876, tdee: 2580, deficit: 454,
  deficit_clamped: false, calorie_target: 2126, protein_target: 155,
  carb_target: 233, fat_target: 62, fiber_target: 30,
  total_calories: calories.toFixed(1), total_protein: "120.0", total_carbs: "190.0",
  total_fat: "60.0", total_fiber: "22.0", total_sugar: "44.0",
  entry_count: 4, score: 72, status: "solid", coach: null,
  coach_generated_at: null, coach_signature: null, updated_at: `${day}T20:00:00+00:00`,
});

const weightRow = (id: string, day: string, kg: string): Row => ({
  id, user_id: ME, logged_on: day, weight_kg: kg, note: null, coach: null,
  created_at: `${day}T07:00:00+00:00`,
});

function snapshot(over: Partial<Pull> = {}): Pull {
  return {
    profile: profileRow(),
    goals: [goalRow("g1", "2026-08-20")],
    weights: [weightRow("w1", "2026-09-10", "96.10")],
    window: syncWindow(TODAY),
    food: [
      foodRow("f1", TODAY, "Scrambled Eggs", 234, 19, "08:00"),
      foodRow("f2", TODAY, "Chicken Biryani", 720, 38, "13:00"),
    ],
    daily: [dayRow("d1", "2026-09-16", 1990), dayRow("d2", "2026-09-15", 2080)],
    achievements: [],
    ...over,
  };
}

async function mine() {
  const { db, raw } = await memoryDb();
  await claim(db, ME);
  return { db, raw };
}

describe("the schema", () => {
  it("migrates once and records its version", async () => {
    const { db, raw } = await memoryDb();
    await migrate(db); // a second open of the app must be a no-op
    const [{ user_version }] = raw.prepare("PRAGMA user_version").all() as { user_version: number }[];
    expect(user_version).toBe(SCHEMA_VERSION);
  });
});

describe("applyPull", () => {
  it("stores Postgres rows and reads them back as app types", async () => {
    const { db } = await mine();
    expect(await applyPull(db, snapshot(), ME, AT)).toBe(true);

    const profile = await readProfile(db);
    expect(profile?.displayName).toBe("Mobile Check");
    expect(profile?.currentWeightKg).toBe(95.4); // "95.4" became a number

    const food = await readFood(db, TODAY, TODAY);
    expect(food.map((f) => f.name)).toEqual(["Scrambled Eggs", "Chicken Biryani"]);
    expect(food[0].calories).toBe(234);

    const days = await readDaily(db, "2026-09-01", TODAY);
    expect(days.map((d) => d.logDate)).toEqual(["2026-09-15", "2026-09-16"]);
    expect(days[1].totals.calories).toBe(1990);
    expect(days[1].targets.sugar).toBe(53); // derived, as the website derives it

    expect((await readGoals(db))[0].targets.calories).toBe(2126);
    expect((await readWeights(db))[0].weightKg).toBe(96.1);
    expect(await syncedAt(db)).toBe(AT);
  });

  it("drops meals deleted on the server, and picks up edits", async () => {
    const { db } = await mine();
    await applyPull(db, snapshot(), ME, AT);

    // On the website: the biryani is deleted and the eggs corrected.
    await applyPull(
      db,
      snapshot({ food: [foodRow("f1", TODAY, "Scrambled Eggs", 312, 26, "08:00")] }),
      ME,
      AT,
    );
    const food = await readFood(db, TODAY, TODAY);
    expect(food).toHaveLength(1);
    expect(food[0].calories).toBe(312);
  });

  it("keeps history older than the window it replaced", async () => {
    const { db } = await mine();
    const old = "2026-06-01";
    await applyPull(
      db,
      snapshot({
        window: { start: old, end: TODAY },
        food: [foodRow("old", old, "Porridge", 300), foodRow("f1", TODAY, "Eggs", 234)],
        daily: [dayRow("dold", old, 1800)],
      }),
      ME,
      AT,
    );
    // A normal sync only covers the last six weeks, and says nothing about June.
    await applyPull(db, snapshot(), ME, AT);

    expect((await readFood(db, old, old)).map((f) => f.name)).toEqual(["Porridge"]);
    expect(await readDaily(db, old, old)).toHaveLength(1);
  });

  it("moves a meal whose day changed, instead of leaving a copy behind", async () => {
    const { db } = await mine();
    const outside = "2026-06-01";
    await applyPull(
      db,
      snapshot({ window: { start: outside, end: TODAY }, food: [foodRow("f9", outside, "Toast", 150)] }),
      ME,
      AT,
    );
    // Same id, now logged today; June is outside the window this sync covers.
    await applyPull(db, snapshot({ food: [foodRow("f9", TODAY, "Toast", 150)] }), ME, AT);

    expect(await readFood(db, outside, outside)).toHaveLength(0);
    expect((await readFood(db, TODAY, TODAY)).map((f) => f.id)).toEqual(["f9"]);
  });

  it("replaces plans and weigh-ins whole", async () => {
    const { db } = await mine();
    await applyPull(db, snapshot(), ME, AT);
    await applyPull(
      db,
      snapshot({ goals: [goalRow("g2", "2026-09-01", 2000)], weights: [] }),
      ME,
      AT,
    );
    expect((await readGoals(db)).map((g) => g.id)).toEqual(["g2"]);
    expect(await readWeights(db)).toEqual([]);
  });

  it("writes nothing for someone who is no longer the owner", async () => {
    const { db } = await mine();
    expect(await applyPull(db, snapshot(), "someone-else", AT)).toBe(false);
    expect(await readProfile(db)).toBeNull();
    expect(await syncedAt(db)).toBeNull();
  });

  it("rolls back a half-written pull and keeps the last good copy", async () => {
    const { db } = await mine();
    await applyPull(db, snapshot(), ME, AT);

    // A row with no created_at violates NOT NULL partway through the meals.
    const broken = foodRow("f3", TODAY, "Bad Row", 100);
    delete broken.created_at;
    await expect(
      applyPull(db, snapshot({ food: [foodRow("f4", TODAY, "Apple", 95), broken] }), ME, "later"),
    ).rejects.toThrow();

    expect((await readFood(db, TODAY, TODAY)).map((f) => f.name)).toEqual([
      "Scrambled Eggs",
      "Chicken Biryani",
    ]);
    expect(await syncedAt(db)).toBe(AT);
  });

  it("never lets a read see a window half replaced", async () => {
    const { db } = await mine();
    await applyPull(db, snapshot(), ME, AT);

    const counts: number[] = [];
    const writing = applyPull(
      db,
      snapshot({
        food: [
          foodRow("n1", TODAY, "One", 100),
          foodRow("n2", TODAY, "Two", 100),
          foodRow("n3", TODAY, "Three", 100),
        ],
      }),
      ME,
      AT,
    );
    // Reads issued all through the transaction's life, one per statement the
    // driver yields on — some of them land between the DELETE and the INSERTs.
    const later = async (ticks: number) => {
      for (let i = 0; i < ticks; i += 1) await new Promise((r) => setTimeout(r, 0));
    };
    const reads = Array.from({ length: 30 }, (_, k) =>
      later(k)
        .then(() => readFood(db, TODAY, TODAY))
        .then((f) => counts.push(f.length)),
    );
    await Promise.all([writing, ...reads]);

    for (const n of counts) expect([2, 3]).toContain(n);
  });
});

describe("owners", () => {
  it("empties the phone when a different account signs in", async () => {
    const { db } = await mine();
    await applyPull(db, snapshot(), ME, AT);

    await claim(db, "user-two");
    expect(await readProfile(db)).toBeNull();
    expect(await readFood(db, TODAY, TODAY)).toEqual([]);
    expect(await syncedAt(db)).toBeNull();
  });

  it("keeps everything when the same account opens the app again", async () => {
    const { db } = await mine();
    await applyPull(db, snapshot(), ME, AT);
    await claim(db, ME);
    expect(await readFood(db, TODAY, TODAY)).toHaveLength(2);
  });

  it("leaves nothing behind on sign-out", async () => {
    const { db, raw } = await mine();
    await applyPull(db, snapshot(), ME, AT);
    await forget(db);
    for (const table of ["profile", "goal_snapshots", "food_entries", "daily_logs", "weight_logs", "meta"]) {
      const [{ n }] = raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).all() as { n: number }[];
      expect(n, table).toBe(0);
    }
  });
});

const unexpected = async (): Promise<never> => {
  throw new Error("a pull should not write");
};

describe("pull", () => {
  function fakeRemote(overrides: Partial<Remote> = {}) {
    const asked: string[] = [];
    const s = snapshot();
    const remote: Remote = {
      profile: async () => s.profile,
      goals: async () => s.goals,
      weights: async () => s.weights,
      food: async (start, end) => {
        asked.push(`food ${start}..${end}`);
        return s.food;
      },
      daily: async (start, end) => {
        asked.push(`daily ${start}..${end}`);
        return s.daily;
      },
      achievements: async () => s.achievements,
      // A pull never writes.
      insertFood: unexpected,
      updateFood: unexpected,
      saveCorrection: unexpected,
      deleteFood: unexpected,
      upsertDay: unexpected,
      setCoach: unexpected,
      unlock: unexpected,
      searchFood: unexpected,
      upsertWeight: unexpected,
      deleteWeight: unexpected,
      setWeightCoach: unexpected,
      patchProfile: unexpected,
      saveProfile: unexpected,
      upsertGoal: unexpected,
      reports: async () => [],
      saveReport: unexpected,
      ...overrides,
    };
    return { remote, asked };
  }

  it("asks for six weeks ending today", async () => {
    const { db } = await mine();
    const { remote, asked } = fakeRemote();
    await pull(db, remote, ME, TODAY, AT);

    expect(SYNC_DAYS).toBe(42);
    expect(asked).toEqual(["food 2026-08-07..2026-09-17", "daily 2026-05-21..2026-09-17"]);
    expect(await readFood(db, TODAY, TODAY)).toHaveLength(2);
  });

  it("backs off after failures, and settles at two minutes", () => {
    expect([1, 2, 3, 4, 5, 9].map(retryDelayMs)).toEqual([1_500, 5_000, 15_000, 45_000, 120_000, 120_000]);
  });

  it("changes nothing when the network fails", async () => {
    const { db } = await mine();
    await pull(db, fakeRemote().remote, ME, TODAY, AT);

    const offline = fakeRemote({
      food: async () => {
        throw new Error("Network request failed");
      },
    });
    await expect(pull(db, offline.remote, ME, TODAY, "later")).rejects.toThrow("Network");
    expect(await readFood(db, TODAY, TODAY)).toHaveLength(2);
    expect(await syncedAt(db)).toBe(AT);
  });
});

describe("Today from the phone", () => {
  it("works out the day from what is stored", async () => {
    const { db } = await mine();
    await applyPull(db, snapshot(), ME, AT);

    const today = await loadToday(db, TODAY);
    expect(today).not.toBeNull();
    expect(today!.targets.calories).toBe(2126);
    expect(today!.totals.calories).toBe(954); // 234 + 720
    expect(today!.targets.calories - today!.totals.calories).toBe(1172);
    expect(today!.totals.protein).toBe(57);
    expect(today!.entries).toHaveLength(2);
    // Mon 14th to today, Thu 17th: 1990 + 2080 logged before, 954 today.
    expect(today!.week.eaten).toBe(1990 + 2080 + 954);
  });

  it("compares with yesterday, places the journey, and picks Momo's mood", async () => {
    const { db } = await mine();
    await applyPull(db, snapshot(), ME, AT);
    const today = (await loadToday(db, TODAY))!;

    // 954 today against 1,990 logged yesterday.
    expect(today.deltaVsYesterday).toBe(954 - 1990);
    // 98.4 kg start, 82 target, and the latest weigh-in (96.1) wins over the
    // profile's 95.4: 2.3 of 16.4 kg.
    expect(today.journey.percent).toBeCloseTo(2.3 / 16.4, 5);
    expect(today.journey.remainingKg).toBeCloseTo(14.1, 5);
    // A light day, logged: proud, as the website's greeting decides.
    expect(today.status).toBe("under");
    expect(today.mood).toBe("proud");
  });

  it("has no comparison and a curious Momo on an empty day", async () => {
    const { db } = await mine();
    await applyPull(db, snapshot({ food: [] }), ME, AT);
    const today = (await loadToday(db, TODAY))!;
    expect(today.deltaVsYesterday).toBeNull();
    expect(today.mood).toBe("curious");
  });

  it("is null until a profile has arrived", async () => {
    const { db } = await mine();
    expect(await loadToday(db, TODAY)).toBeNull();
  });
});
