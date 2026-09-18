import { describe, expect, it } from "vitest";

import { recallFromHistory } from "@/lib/ai/remembered";
import { toFood, type Row } from "@/lib/data/rows";
import { entriesFromReading } from "@/lib/logging";
import type { FoodEntry } from "@/lib/schemas";

/*
 * Offline, your own history before the food table: an exact earlier log
 * comes back whole, a named food comes back by name, and the rest is
 * guessed as before.
 */

const ME = "user-me";
const TODAY = "2026-09-18";
const AT = "2026-09-18T19:00:00.000Z";
let n = 0;
const ctx = () => ({ owner: ME, date: TODAY, now: AT, newId: () => `new-${(n += 1)}` });

function past(over: Partial<Row>): FoodEntry {
  return toFood({
    id: `old-${(n += 1)}`, user_id: ME, log_date: "2026-09-10", meal: "lunch", name: "Chicken Biryani",
    quantity: "1 plate", emoji: "🍛", calories: 720, protein: 38, carbs: 88, fat: 24, fiber: 4, sugar: 6,
    confidence: "medium", assumptions: [], alternatives: [], raw_input: "chicken biryani", source: "ai",
    created_at: "2026-09-10T12:00:00.000Z",
    ...over,
  });
}

const biryani = past({});
const breakfast = [
  past({ id: "b1", meal: "breakfast", name: "Scrambled Eggs", calories: 234, raw_input: "my usual breakfast: eggs on toast", created_at: "2026-09-11T08:00:00.000Z", log_date: "2026-09-11" }),
  past({ id: "b2", meal: "breakfast", name: "Sourdough Toast", calories: 160, raw_input: "my usual breakfast: eggs on toast", created_at: "2026-09-11T08:00:00.001Z", log_date: "2026-09-11" }),
];
const oldGuess = past({ id: "g1", name: "Porridge", calories: 250, raw_input: "porridge", source: "estimator" });
const myPorridge = past({ id: "p1", name: "Porridge", calories: 180, raw_input: "porridge", source: "manual", created_at: "2026-09-12T08:00:00.000Z" });

describe("recalling earlier meals", () => {
  it("brings back a whole earlier log for the same words", () => {
    const got = recallFromHistory("My usual breakfast: eggs on toast!", [biryani, ...breakfast]);
    expect(got.found.map((f) => f.entry.id)).toEqual(["b1", "b2"]);
    expect(got.rest).toBe("");
  });

  it("matches a part of the sentence by the food's name, and leaves the rest", () => {
    const got = recallFromHistory("a chicken biryani and a mango lassi", [biryani]);
    expect(got.found.map((f) => f.entry.name)).toEqual(["Chicken Biryani"]);
    expect(got.rest).toBe("a mango lassi");
  });

  it("files it under the meal you say, or where it went before", () => {
    expect(recallFromHistory("chicken biryani for dinner", [biryani]).found[0].meal).toBe("dinner");
    expect(recallFromHistory("chicken biryani", [biryani]).found[0].meal).toBe("lunch");
  });

  it("never repeats an earlier guess, and prefers the newest real reading", () => {
    expect(recallFromHistory("porridge", [oldGuess]).found).toEqual([]);
    expect(recallFromHistory("porridge", [oldGuess, myPorridge]).found[0].entry.id).toBe("p1");
  });

  it("does not stretch to near misses", () => {
    expect(recallFromHistory("chicken", [biryani]).found).toEqual([]);
    expect(recallFromHistory("two chicken biryanis", [biryani]).found).toEqual([]);
  });
});

describe("logging offline with a history", () => {
  const offline = { unreachable: true } as const;

  it("copies your own numbers as new meals today, with what you typed", () => {
    const logged = entriesFromReading("chicken biryani", offline, ctx(), [biryani]);
    if ("error" in logged) throw new Error(logged.error);
    expect(logged.rows).toHaveLength(1);
    expect(logged.rows[0]).toMatchObject({ log_date: TODAY, calories: 720, source: "ai", raw_input: "chicken biryani", meal: "lunch" });
    expect(logged.rows[0].id).not.toBe(biryani.id);
    expect(logged.notice).toMatch(/your own numbers for Chicken Biryani/);
  });

  it("guesses what it does not know, and says both", () => {
    const logged = entriesFromReading("chicken biryani and a banana", offline, ctx(), [biryani]);
    if ("error" in logged) throw new Error(logged.error);
    expect(logged.rows.map((r) => [r.name, r.source])).toEqual([
      ["Chicken Biryani", "ai"],
      [expect.stringMatching(/banana/i), "estimator"],
    ]);
    expect(logged.rows.every((r) => r.raw_input === "chicken biryani and a banana")).toBe(true);
    expect(new Set(logged.rows.map((r) => r.created_at)).size).toBe(2);
    expect(logged.notice).toMatch(/guessed the rest/);
  });

  it("is the food table as before when nothing matches", () => {
    const logged = entriesFromReading("a banana", offline, ctx(), [biryani]);
    if ("error" in logged) throw new Error(logged.error);
    expect(logged.rows[0].source).toBe("estimator");
    expect(logged.notice).toMatch(/Guessed this one offline/);
  });

  it("leaves a real reading alone", () => {
    const reading = {
      ok: true as const,
      notes: [],
      analysis: {
        foods: [{ name: "Biryani", emoji: "🍛", meal: "dinner" as const, estimatedQuantity: "1 plate", calories: 700, protein: 30, carbs: 80, fat: 25, fiber: 3, sugar: 5, confidence: "high" as const, assumptions: [], alternatives: [] }],
        assumptions: [],
        note: "",
      },
    };
    const logged = entriesFromReading("chicken biryani", reading, ctx(), [biryani]);
    if ("error" in logged) throw new Error(logged.error);
    expect(logged.rows[0]).toMatchObject({ name: "Biryani", calories: 700 });
  });
});
