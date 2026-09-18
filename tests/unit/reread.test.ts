import { describe, expect, it } from "vitest";

import { fakeServer } from "../helpers/fake-server";
import { memoryDb } from "../helpers/node-db";
import { toFood, type Row } from "@/lib/data/rows";
import { pull, push, syncWindow } from "@/lib/data/sync";
import { applyPull, claim, deleteFood, logFoods, outboxState, pendingOps, readDaily, readFood, updateFood } from "@/lib/db/local";
import { entriesFromText, rereadColumns, rereadText, type MealReading } from "@/lib/logging";
import type { AiFoodAnalysis } from "@/lib/schemas";

/*
 * GUESS · RETRY: a meal the food table guessed, read again by the model and
 * changed where it sits — the website's reanalyseFoodAction, on the phone.
 */

const ME = "user-me";
const TODAY = "2026-09-18";
const AT = "2026-09-18T12:00:00.000Z";
const LATER = "2026-09-18T12:05:00.000Z";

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
const goalRow: Row = {
  id: "g1", user_id: ME, effective_from: "2026-08-20", age: 31, gender: "male", height_cm: "175.0",
  weight_kg: "98.4", target_weight_kg: "82.0", weekly_loss_kg: "0.50", activity_level: "light",
  targets: TARGETS, created_at: "2026-08-20T08:00:00+00:00",
};

let n = 0;
const ctx = () => ({ owner: ME, date: TODAY, now: AT, newId: () => `id-${(n += 1)}` });

type AiFood = AiFoodAnalysis["foods"][number];
const food = (over: Partial<AiFood> = {}): AiFood => ({
  name: "Chicken Tikka Masala",
  emoji: "🍛",
  meal: "dinner",
  estimatedQuantity: "1 bowl (350 g)",
  calories: 512.4,
  protein: 38.26,
  carbs: 22.04,
  fat: 29.95,
  fiber: 3.02,
  sugar: 8.11,
  confidence: "medium",
  assumptions: ["Restaurant portion"],
  alternatives: [],
  ...over,
});
const reading = (foods: AiFood[], assumptions: string[] = []): MealReading => ({
  ok: true,
  analysis: { foods, assumptions, note: "" } as unknown as AiFoodAnalysis,
  notes: [],
});
const columnsOf = (r: MealReading): Row => {
  const got = rereadColumns(r);
  if ("error" in got) throw new Error(got.error);
  return got.columns;
};

async function phone() {
  const { db } = await memoryDb();
  await claim(db, ME);
  const server = fakeServer({ profile: profileRow, goals: [goalRow], food: [] });
  await pull(db, server.remote, ME, TODAY, AT);
  return { db, server };
}

describe("what the model is asked", () => {
  it("names the one item, with the words it came from", () => {
    const [row] = entriesFromText("chicken tikka masala and rice", ctx())!;
    const entry = toFood(row);
    expect(rereadText(entry)).toBe(`${entry.name}, ${entry.quantity} (from: "chicken tikka masala and rice")`);
  });

  it("leaves the wording out when it says nothing the name does not", () => {
    const entry = toFood({ ...entriesFromText("banana", ctx())![0], name: "banana", raw_input: "banana" });
    expect(rereadText(entry)).toBe(`banana, ${entry.quantity}`);
  });
});

describe("what a second reading changes", () => {
  it("takes the first real item, rounded as a log is, and marks it read", () => {
    const columns = columnsOf(reading([food({ name: "nothing else" }), food()], ["Typical recipe"]));
    expect(columns).toEqual({
      name: "Chicken Tikka Masala",
      quantity: "1 bowl (350 g)",
      emoji: "🍛",
      calories: 512,
      protein: 38.3,
      carbs: 22,
      fat: 30,
      fiber: 3,
      sugar: 8.1,
      confidence: "medium",
      assumptions: ["Restaurant portion", "Typical recipe"],
      alternatives: [],
      source: "ai",
    });
  });

  it("changes nothing when the reading is no better than the guess", () => {
    const say = (r: MealReading) => {
      const got = rereadColumns(r);
      return "error" in got ? got.error : "changed";
    };
    expect(say({ unreachable: true })).toMatch(/connection/);
    expect(say({ ok: false, fallback: true, keyIssue: "missing", message: "" })).toMatch(/needs a Gemini key/);
    expect(say({ ok: false, fallback: true, keyIssue: "refused", message: "" })).toMatch(/refused your Gemini key/);
    expect(say({ ok: false, fallback: true, keyIssue: null, message: "" })).toMatch(/daily limit/);
    expect(say({ ok: false, fallback: false, message: "Out of AI for today." })).toBe("Out of AI for today.");
    expect(say(reading([food({ name: "Nothing identifiable" })]))).toMatch(/make sense/);
  });
});

describe("changing a meal where it sits", () => {
  it("rewrites it on the phone at once, keeping its id and place, and rebuilds the day", async () => {
    const { db } = await phone();
    const rows = entriesFromText("two boiled eggs and chicken tikka masala", ctx())!;
    await logFoods(db, rows, AT);
    const guessed = rows[rows.length - 1];

    expect(await updateFood(db, guessed.id, columnsOf(reading([food()])), LATER)).toBe(true);
    const after = await readFood(db, TODAY, TODAY);
    expect(after.map((f) => f.id)).toEqual(rows.map((r) => r.id));
    expect(after.at(-1)).toMatchObject({
      id: guessed.id,
      name: "Chicken Tikka Masala",
      calories: 512,
      source: "ai",
      meal: guessed.meal,
      rawInput: guessed.raw_input,
      createdAt: guessed.created_at,
    });
    const [day] = await readDaily(db, TODAY, TODAY);
    expect(day.totals.calories).toBe(after.reduce((a, f) => a + f.calories, 0));

    expect((await pendingOps(db)).map((o) => o.op)).toEqual([...rows.map(() => "add_food"), "update_food", "recompute_day"]);
    // A change not yet sent is one signing out would lose.
    const state = await outboxState(db);
    expect(state.unsynced.has(guessed.id)).toBe(true);
    expect(state.changes).toBe(rows.length + 1);
  });

  it("says so when the meal is gone, and queues nothing", async () => {
    const { db } = await phone();
    expect(await updateFood(db, "never-here", { calories: 1 }, AT)).toBe(false);
    expect(await pendingOps(db)).toEqual([]);
  });

  it("reaches the server after the meal it changes, and the server's day agrees", async () => {
    const { db, server } = await phone();
    const [guessed] = entriesFromText("chicken tikka masala", ctx())!;
    await logFoods(db, [guessed], AT);
    await push(db, server.remote, ME, AT);
    await updateFood(db, guessed.id, columnsOf(reading([food()])), LATER);
    await push(db, server.remote, ME, LATER);

    expect(server.food.get(guessed.id)).toMatchObject({ name: "Chicken Tikka Masala", calories: 512, source: "ai", created_at: guessed.created_at });
    expect(server.daily.get(TODAY)).toMatchObject({ entry_count: 1, total_calories: 512 });
    expect(await pendingOps(db)).toEqual([]);
  });

  it("lands even when the meal itself had not been sent yet", async () => {
    const { db, server } = await phone();
    const [guessed] = entriesFromText("chicken tikka masala", ctx())!;
    await logFoods(db, [guessed], AT);
    await updateFood(db, guessed.id, columnsOf(reading([food()])), LATER);
    await push(db, server.remote, ME, LATER);
    expect(server.food.get(guessed.id)).toMatchObject({ name: "Chicken Tikka Masala", source: "ai" });
  });

  it("keeps an unsent change through a pull that still has the guess", async () => {
    const { db, server } = await phone();
    const [guessed] = entriesFromText("chicken tikka masala", ctx())!;
    await logFoods(db, [guessed], AT);
    await push(db, server.remote, ME, AT);
    await updateFood(db, guessed.id, columnsOf(reading([food()])), LATER);

    await applyPull(
      db,
      { profile: profileRow, goals: [goalRow], weights: [], window: syncWindow(TODAY), food: [guessed], daily: [], achievements: [] },
      ME,
      LATER,
    );
    expect((await readFood(db, TODAY, TODAY))[0]).toMatchObject({ name: "Chicken Tikka Masala", source: "ai" });
    expect((await readDaily(db, TODAY, TODAY))[0].totals.calories).toBe(512);
  });

  it("does not bring back a meal removed before the change was sent", async () => {
    const { db, server } = await phone();
    const [guessed] = entriesFromText("chicken tikka masala", ctx())!;
    await logFoods(db, [guessed], AT);
    await push(db, server.remote, ME, AT);
    await updateFood(db, guessed.id, columnsOf(reading([food()])), LATER);
    await deleteFood(db, guessed.id, TODAY, LATER);
    await push(db, server.remote, ME, LATER);

    expect(server.food.has(guessed.id)).toBe(false);
    expect(await readFood(db, TODAY, TODAY)).toEqual([]);
  });
});
