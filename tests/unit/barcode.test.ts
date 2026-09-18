import { describe, expect, it } from "vitest";

import { entriesFromBarcode } from "@/lib/logging";
import { AiFoodAnalysis } from "@/lib/schemas";

import { DAILY_LIMITS, type Correction, type Settings, type Store } from "../../supabase/functions/_shared/access.ts";
import { lookupBarcode, servingGrams } from "../../supabase/functions/_shared/barcode.ts";
import { readMeal } from "../../supabase/functions/_shared/read-meal.ts";
import { vaultKey } from "../../supabase/functions/_shared/vault.ts";

/*
 * Barcodes, by the website's logBarcodeAction: Open Food Facts' label figures
 * scaled to a serving, the daily food allowance, the person's corrections —
 * and on the phone, meals filed as typed-in rather than estimated.
 */

const NUTELLA = {
  status: 1,
  product: {
    product_name: "Nutella",
    brands: "Ferrero, Nutella",
    serving_size: "15 g",
    nutriments: { "energy-kcal_100g": 539, proteins_100g: 6.3, carbohydrates_100g: 57.5, fat_100g: 30.9, fiber_100g: 0, sugars_100g: 56.3 },
  },
};

const answer = (body: unknown, ok = true) =>
  (async () => new Response(JSON.stringify(body), { status: ok ? 200 : 503 })) as unknown as typeof fetch;

describe("reading a label", () => {
  it("scales the per-100g figures to the serving and names the brand", async () => {
    const found = await lookupBarcode("3017620422003", answer(NUTELLA));
    expect(found).toEqual({
      ok: true,
      brand: "Ferrero",
      food: expect.objectContaining({
        name: "Ferrero Nutella",
        emoji: "🏷️",
        estimatedQuantity: "15 g",
        calories: 81,
        protein: 0.9,
        carbs: 8.6,
        fat: 4.6,
        sugar: 8.4,
        confidence: "high",
      }),
    });
  });

  it("does not say the brand twice", async () => {
    const found = await lookupBarcode("3017620422003", answer({ ...NUTELLA, product: { ...NUTELLA.product, brands: "Nutella, Ferrero" } }));
    expect(found).toMatchObject({ ok: true, food: { name: "Nutella" } });
  });

  it("says 100 g rather than inventing a portion", () => {
    expect(servingGrams(undefined)).toEqual({ grams: 100, label: "100 g" });
    expect(servingGrams("1 bar (45g)")).toEqual({ grams: 45, label: "1 bar (45g)" });
    expect(servingGrams("a handful")).toEqual({ grams: 100, label: "100 g" });
  });

  it("gives the website's reasons when it cannot", async () => {
    expect(await lookupBarcode("12", answer(NUTELLA))).toEqual({ ok: false, reason: "That does not look like a barcode." });
    expect(await lookupBarcode("3017620422003", answer({ status: 0 }))).toMatchObject({ ok: false, reason: expect.stringMatching(/not in the database/) });
    expect(
      await lookupBarcode("3017620422003", answer({ status: 1, product: { product_name: "Water", nutriments: {} } })),
    ).toMatchObject({ ok: false, reason: expect.stringMatching(/no nutrition data/) });
    expect(await lookupBarcode("3017620422003", answer({}, false))).toMatchObject({ ok: false, reason: "The food database did not respond." });
  });
});

function fakeStore(over: { counts?: { user: number; global: number }; corrections?: Correction[] } = {}) {
  const bumps: string[] = [];
  const store: Store = {
    savedKey: async () => null,
    bumpUsage: async (kind) => {
      bumps.push(kind);
      return over.counts ?? { user: 1, global: 1 };
    },
    corrections: async () => over.corrections ?? [],
    recordError: async () => {},
  };
  return { store, bumps };
}

async function settings(): Promise<Settings> {
  return { vault: await vaultKey("secret"), serverKey: "", priority: [], shareServerKey: false, models: ["m"], globalDailyLimit: 400 };
}

const USER = { id: "u1", email: "u@example.com" };
const TODAY = "2026-09-18";

describe("the read-meal function, for a barcode", () => {
  it("needs no Gemini key, counts against the day's food allowance, and applies saved corrections", async () => {
    const { store, bumps } = fakeStore({
      corrections: [{ nameKey: "ferrero nutella", name: "Ferrero Nutella", calories: 100, protein: 1, carbs: 10, fat: 6, fiber: 0, sugar: 10 }],
    });
    const reply = await readMeal({ kind: "barcode", code: "3017620422003", today: TODAY }, USER, store, await settings(), new Date(), answer(NUTELLA));
    expect(bumps).toEqual(["food"]);
    expect(reply).toMatchObject({
      ok: true,
      analysis: { foods: [{ name: "Ferrero Nutella", calories: 100 }], assumptions: ["Nutrition read from the product label via Open Food Facts."] },
      notes: ["Used your saved numbers for Ferrero Nutella."],
    });
  });

  it("is refused over the allowance, before any lookup", async () => {
    const { store } = fakeStore({ counts: { user: DAILY_LIMITS.food + 1, global: 1 } });
    let asked = false;
    const reply = await readMeal({ kind: "barcode", code: "3017620422003", today: TODAY }, USER, store, await settings(), new Date(), (async () => {
      asked = true;
      return new Response("{}");
    }) as unknown as typeof fetch);
    expect(reply).toMatchObject({ ok: false, fallback: false });
    expect(asked).toBe(false);
  });

  it("passes on why a product could not be found", async () => {
    const { store } = fakeStore();
    const reply = await readMeal({ kind: "barcode", code: "3017620422003", today: TODAY }, USER, store, await settings(), new Date(), answer({ status: 0 }));
    expect(reply).toEqual({ ok: false, fallback: false, message: "That barcode is not in the database yet. Try describing it instead." });
  });
});

describe("a barcode on the phone", () => {
  const ctx = { owner: "u1", date: TODAY, now: "2026-09-18T12:00:00.000Z", newId: () => "id-1" };

  it("is logged as the website logs it: filed as manual, with the label note", async () => {
    const found = await lookupBarcode("3017620422003", answer(NUTELLA));
    if (!found.ok) throw new Error("lookup failed");
    const analysis = AiFoodAnalysis.parse({ foods: [found.food], assumptions: ["Nutrition read from the product label via Open Food Facts."] });
    const logged = entriesFromBarcode("3017620422003", { ok: true, analysis, notes: [] }, ctx);
    expect(logged).toMatchObject({
      rows: [{ name: "Ferrero Nutella", source: "manual", raw_input: "barcode 3017620422003", assumptions: ["Nutrition read from the product label via Open Food Facts."], calories: 81 }],
    });
  });

  it("says a lookup needs signal, and passes on a refusal", () => {
    expect(entriesFromBarcode("1234567", { unreachable: true }, ctx)).toMatchObject({ error: expect.stringMatching(/needs a connection/) });
    expect(entriesFromBarcode("1234567", { ok: false, fallback: false, message: "Not in the database." }, ctx)).toEqual({ error: "Not in the database." });
  });
});
