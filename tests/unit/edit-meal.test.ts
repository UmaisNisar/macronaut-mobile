import { describe, expect, it } from "vitest";

import { fakeServer } from "../helpers/fake-server";
import { memoryDb } from "../helpers/node-db";
import type { Row } from "@/lib/data/rows";
import { pull, push } from "@/lib/data/sync";
import { claim, logFoods, outboxState, pendingOps, readDaily, readFood, updateFood } from "@/lib/db/local";
import { correctionRow, editedColumns, entriesFromText } from "@/lib/logging";

/*
 * The pencil: a meal's numbers set by hand, on the phone first, and a
 * food_corrections row so the next reading of that food uses them — the
 * website's updateFoodAction and saveFoodCorrection.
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

async function phone() {
  const { db } = await memoryDb();
  await claim(db, ME);
  const server = fakeServer({ profile: profileRow, goals: [goalRow], food: [] });
  await pull(db, server.remote, ME, TODAY, AT);
  return { db, server };
}

const porridge = { name: "My Porridge", quantity: "1 bowl", meal: "breakfast" as const, calories: 180.4, protein: 6.26, carbs: 30.04, fat: 3.95, fiber: 4, sugar: 2.11 };

describe("what an edit changes", () => {
  it("rounds like a log, and makes the meal yours and certain", () => {
    expect(editedColumns(porridge)).toEqual({
      name: "My Porridge", quantity: "1 bowl", meal: "breakfast",
      calories: 180, protein: 6.3, carbs: 30, fat: 4, fiber: 4, sugar: 2.1,
      source: "manual", confidence: "high",
    });
  });

  it("remembers the food by the website's key", () => {
    const row = correctionRow(ME, editedColumns({ ...porridge, name: "  My   Porridge " }), AT);
    expect(row).toMatchObject({ user_id: ME, name_key: "my porridge", calories: 180, protein: 6.3, updated_at: AT });
    expect(row).not.toHaveProperty("meal");
  });
});

describe("editing on the phone", () => {
  it("changes the meal at once and queues the change with what it taught", async () => {
    const { db } = await phone();
    const [guess] = entriesFromText("porridge", ctx())!;
    await logFoods(db, [guess], AT);
    const columns = editedColumns(porridge);

    expect(await updateFood(db, guess.id, columns, LATER, correctionRow(ME, columns, LATER))).toBe(true);
    expect((await readFood(db, TODAY, TODAY))[0]).toMatchObject({ id: guess.id, name: "My Porridge", calories: 180, source: "manual", confidence: "high" });
    expect((await readDaily(db, TODAY, TODAY))[0].totals.calories).toBe(180);
    expect((await pendingOps(db)).map((o) => o.op)).toEqual(["add_food", "update_food", "save_correction", "recompute_day"]);
    // The edit is one change to the person; the correction rides along with it.
    expect((await outboxState(db)).changes).toBe(2);
  });

  it("keeps only the latest correction for a food still waiting to go", async () => {
    const { db } = await phone();
    const [a] = entriesFromText("porridge", ctx())!;
    await logFoods(db, [a], AT);
    const first = editedColumns(porridge);
    await updateFood(db, a.id, first, AT, correctionRow(ME, first, AT));
    const second = editedColumns({ ...porridge, calories: 200 });
    await updateFood(db, a.id, second, LATER, correctionRow(ME, second, LATER));
    const corrections = (await pendingOps(db)).filter((o) => o.op === "save_correction");
    expect(corrections).toHaveLength(1);
    expect(corrections[0].payload).toMatchObject({ calories: 200 });
  });

  it("reaches the server: the meal changed where it sits, and the correction saved", async () => {
    const { db, server } = await phone();
    const [guess] = entriesFromText("porridge", ctx())!;
    await logFoods(db, [guess], AT);
    await push(db, server.remote, ME, AT);
    const columns = editedColumns(porridge);
    await updateFood(db, guess.id, columns, LATER, correctionRow(ME, columns, LATER));
    await push(db, server.remote, ME, LATER);

    expect(server.food.get(guess.id)).toMatchObject({ name: "My Porridge", calories: 180, source: "manual", created_at: guess.created_at });
    expect(server.corrections.get("my porridge")).toMatchObject({ user_id: ME, calories: 180 });
    expect(server.daily.get(TODAY)).toMatchObject({ total_calories: 180, entry_count: 1 });
    expect(await pendingOps(db)).toEqual([]);
  });

  it("moves a meal under another heading and nothing else", async () => {
    const { db, server } = await phone();
    const [row] = entriesFromText("a banana", ctx())!;
    await logFoods(db, [row], AT);
    await updateFood(db, row.id, { meal: "dinner" }, LATER);
    const [moved] = await readFood(db, TODAY, TODAY);
    expect(moved).toMatchObject({ meal: "dinner", name: row.name, calories: row.calories, source: row.source });
    await push(db, server.remote, ME, LATER);
    expect(server.food.get(row.id)).toMatchObject({ meal: "dinner", source: row.source });
    expect(server.corrections.size).toBe(0);
  });
});
