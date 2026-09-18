import { describe, expect, it } from "vitest";

import { entriesFromPhoto, entriesFromReading, type MealReading } from "@/lib/logging";
import type { AiFoodAnalysis } from "@/lib/schemas";

/*
 * What a model reading — or the lack of one — becomes on the phone. The rows
 * must be the ones the website's logFoodAction and logFoodPhotoAction write.
 */

let n = 0;
const ctx = () => ({ owner: "me", date: "2026-09-18", now: "2026-09-18T12:00:00.000Z", newId: () => `id-${++n}` });

const karahi = {
  name: "Chicken Karahi", emoji: "🍛", meal: "dinner" as const, estimatedQuantity: "1 plate",
  calories: 620.4, protein: 42.26, carbs: 14, fat: 44, fiber: 3, sugar: 5, confidence: "medium" as const,
  assumptions: ["Restaurant portion assumed."], alternatives: [],
};
const analysis = (foods = [karahi]): AiFoodAnalysis => ({ foods, assumptions: ["Ghee assumed."], note: "" });

describe("a typed meal", () => {
  it("uses the model's reading, rounded and noted as the website does", () => {
    const out = entriesFromReading(" chicken karahi ", { ok: true, analysis: analysis(), notes: ["Used your saved numbers for Naan."] }, ctx());
    if ("error" in out) throw new Error(out.error);
    expect(out.notice).toBeNull();
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0]).toMatchObject({
      name: "Chicken Karahi", calories: 620, protein: 42.3, source: "ai", raw_input: "chicken karahi",
      assumptions: ["Restaurant portion assumed.", "Ghee assumed.", "Used your saved numbers for Naan."],
    });
  });

  it("a model that found no food logs nothing and says why", () => {
    const nothing = { ...karahi, name: "Nothing recognised", calories: 0, protein: 0, carbs: 0, fat: 0 };
    expect(entriesFromReading("hello", { ok: true, analysis: analysis([nothing]), notes: [] }, ctx())).toEqual({
      error: "No food could be identified in that. Try naming the dish and rough amount.",
    });
  });

  it("no signal: the food table guesses, and says it did", () => {
    const out = entriesFromReading("a banana", { unreachable: true }, ctx());
    if ("error" in out) throw new Error(out.error);
    expect(out.rows[0]).toMatchObject({ name: "Banana", source: "estimator" });
    expect(out.notice).toMatch(/^Guessed this one offline/);
  });

  it("no key at all: guesses quietly — the GUESS tag already says so", () => {
    const out = entriesFromReading("a banana", { ok: false, fallback: true, keyIssue: "missing", message: "" }, ctx());
    expect(out).toMatchObject({ notice: null, rows: [{ source: "estimator" }] });
  });

  it("a refused key: guesses, and says to check the key", () => {
    const out = entriesFromReading("a banana", { ok: false, fallback: true, keyIssue: "refused", message: "" }, ctx());
    expect(out).toMatchObject({ notice: expect.stringMatching(/refused your Gemini key/), rows: [{ source: "estimator" }] });
  });

  it("over the daily allowance: nothing is logged, and the reason is shown", () => {
    const reading: MealReading = { ok: false, fallback: false, message: "That is 80 food logs today, which is the daily limit. It resets tomorrow." };
    expect(entriesFromReading("a banana", reading, ctx())).toEqual({ error: reading.message });
  });
});

describe("a photographed meal", () => {
  it("logs the model's reading, marked as a photo with its note", () => {
    const out = entriesFromPhoto({ ok: true, analysis: analysis(), notes: [] }, " extra raita ", ctx());
    expect(out).toMatchObject({ notice: null, rows: [{ raw_input: "photo: extra raita", source: "ai" }] });
    const bare = entriesFromPhoto({ ok: true, analysis: analysis(), notes: [] }, undefined, ctx());
    expect(bare).toMatchObject({ rows: [{ raw_input: "photo" }] });
  });

  it("has no offline guess: no signal is an error, not a made-up plate", () => {
    expect(entriesFromPhoto({ unreachable: true }, undefined, ctx())).toMatchObject({ error: expect.stringMatching(/needs a connection/) });
  });

  it("passes the function's message through", () => {
    const reading: MealReading = { ok: false, fallback: true, keyIssue: "missing", message: "Reading photos needs a Gemini key." };
    expect(entriesFromPhoto(reading, undefined, ctx())).toEqual({ error: "Reading photos needs a Gemini key." });
  });
});
