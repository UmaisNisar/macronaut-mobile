import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AiFoodAnalysis as AppAnalysis } from "@/lib/schemas";

import { FOOD_PHOTO_SYSTEM, FOOD_SCHEMA, FOOD_SYSTEM } from "../../supabase/functions/_shared/prompts.ts";
import {
  DAILY_LIMITS,
  usageDate,
  type Correction,
  type Settings,
  type Store,
} from "../../supabase/functions/_shared/access.ts";
import { readMeal } from "../../supabase/functions/_shared/read-meal.ts";
import { AiFoodAnalysis as FnAnalysis } from "../../supabase/functions/_shared/schema.ts";
import { openKey, vaultKey } from "../../supabase/functions/_shared/vault.ts";

/*
 * The read-meal function, run in Node. Everything around Gemini is real; the
 * network is a stub that answers the way Google does.
 */

/** The website's sealKey (src/lib/ai/key-vault.ts), verbatim in effect. */
function sealLikeTheWebsite(plain: string, userId: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", createHash("sha256").update(secret).digest(), iv);
  cipher.setAAD(Buffer.from(userId));
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const b64 = (b: Buffer) => b.toString("base64url");
  return ["v1", b64(iv), b64(cipher.getAuthTag()), b64(body)].join(".");
}

describe("opening keys the website saved", () => {
  const secret = "a long random deployment secret";
  const user = "3b0d6f1e-0000-4000-8000-000000000001";

  it("opens what the website sealed, for the same person", async () => {
    // Lengths chosen so the base64url pieces land on every padding case.
    for (const plain of ["example-gemini-key-0000000000000000000000", "a", "ab", "abc"]) {
      expect(await openKey(sealLikeTheWebsite(plain, user, secret), user, await vaultKey(secret))).toBe(plain);
    }
  });

  it("will not open a key copied into someone else's row", async () => {
    const sealed = sealLikeTheWebsite("AIzaSyExample", user, secret);
    expect(await openKey(sealed, "someone-else", await vaultKey(secret))).toBeNull();
  });

  it("gives nothing, not a crash, for a different secret or a mangled value", async () => {
    const sealed = sealLikeTheWebsite("AIzaSyExample", user, secret);
    expect(await openKey(sealed, user, await vaultKey("another secret"))).toBeNull();
    expect(await openKey("v2" + sealed.slice(2), user, await vaultKey(secret))).toBeNull();
    expect(await openKey("not.a.key", user, await vaultKey(secret))).toBeNull();
  });
});

describe("the function checks readings exactly as the app does", () => {
  const item = {
    name: "Chicken Karahi",
    emoji: "🍛",
    meal: "dinner",
    estimatedQuantity: "1 plate",
    calories: 620,
    protein: 42,
    carbs: 14,
    fat: 44,
    fiber: 3,
    sugar: 5,
    confidence: "medium",
    assumptions: [],
    alternatives: [],
  };
  const cases: unknown[] = [
    { foods: [item], assumptions: [], note: "" },
    { foods: [{ ...item, meal: "brunch", confidence: "sure" }] },
    { foods: [{ name: "Tea", calories: 30, protein: 1, carbs: 5, fat: 1 }] },
    { foods: [{ ...item, calories: -5 }] },
    { foods: [] },
    { foods: [{ ...item, alternatives: [item, item, item] }] },
    { foods: [item], note: "x".repeat(401) },
  ];

  it.each(cases.map((c, i) => [i, c]))("case %i", (_i, c) => {
    const fn = FnAnalysis.safeParse(c);
    const app = AppAnalysis.safeParse(c);
    expect(fn.success).toBe(app.success);
    if (fn.success && app.success) expect(fn.data).toEqual(app.data);
  });
});

const WEBSITE_PROMPTS = "C:/Users/umais/source/repos/macronaut/src/lib/ai/prompts.ts";

describe.skipIf(!existsSync(WEBSITE_PROMPTS))("the prompts are still the website's", () => {
  // Evaluated from the website's own source, so a reworded prompt there fails here.
  const source = existsSync(WEBSITE_PROMPTS) ? readFileSync(WEBSITE_PROMPTS, "utf8") : "";
  const literal = (name: string) => {
    const start = source.indexOf(`export const ${name}`);
    const open = source.indexOf("`", start);
    const close = source.indexOf("`;", open);
    return source.slice(open + 1, close).replace("${FOOD_SYSTEM}", FOOD_SYSTEM);
  };

  it("text and photo instructions match word for word", () => {
    expect(FOOD_SYSTEM).toBe(literal("FOOD_SYSTEM"));
    expect(FOOD_PHOTO_SYSTEM).toBe(literal("FOOD_PHOTO_SYSTEM"));
  });

  it("the answer schema matches", () => {
    const start = source.indexOf("export const FOOD_SCHEMA");
    const body = source.slice(source.indexOf("{", start), source.indexOf("\n};", start) + 2);
    expect(FOOD_SCHEMA).toEqual(new Function(`return (${body});`)());
  });
});

/* ------------------------------------------------------------------ */

const OWNER = { id: "owner-id", email: "Owner@Example.com" };
const STRANGER = { id: "stranger-id", email: "someone@example.com" };
const SECRET = "deployment secret";

async function settings(over: Partial<Settings> = {}): Promise<Settings> {
  return {
    vault: await vaultKey(SECRET),
    serverKey: "server-key",
    priority: ["owner@example.com"],
    shareServerKey: false,
    models: ["model-a", "model-b"],
    globalDailyLimit: 400,
    ...over,
  };
}

function fakeStore(over: { sealed?: string; counts?: { user: number; global: number }; corrections?: Correction[] } = {}) {
  const bumps: string[] = [];
  const errors: string[] = [];
  const store: Store = {
    savedKey: async () => (over.sealed ? { sealed: over.sealed, hint: "0000" } : null),
    bumpUsage: async (kind) => {
      bumps.push(kind);
      return over.counts ?? { user: 1, global: 1 };
    },
    corrections: async () => over.corrections ?? [],
    recordError: async (kind) => {
      errors.push(kind);
    },
  };
  return { store, bumps, errors };
}

const food = (over: Record<string, unknown> = {}) => ({
  name: "Banana",
  emoji: "🍌",
  meal: "snack",
  estimatedQuantity: "1 medium",
  calories: 105,
  protein: 1.3,
  carbs: 27,
  fat: 0.4,
  fiber: 3.1,
  sugar: 14,
  confidence: "high",
  assumptions: [],
  alternatives: [],
  ...over,
});

type Call = { model: string; key: string | null; body: { contents: { parts: object[] }[] } };

/** Google, as seen by the function: one queued answer per request. */
function gemini(...answers: (Response | object)[]) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({
        model: decodeURIComponent(url.split("/models/")[1].split(":")[0]),
        key: new Headers(init.headers).get("x-goog-api-key"),
        body: JSON.parse(String(init.body)),
      });
      const next = answers.shift() ?? new Response("gone", { status: 500 });
      if (next instanceof Response) return next;
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(next) }] } }] }));
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

const text = (t: string) => ({ kind: "text" as const, text: t, today: new Date().toISOString().slice(0, 10) });

describe("reading a typed meal", () => {
  it("serves the owner on the server's key, and counts it", async () => {
    const calls = gemini({ foods: [food()], assumptions: [], note: "" });
    const { store, bumps } = fakeStore();
    const reply = await readMeal(text("a banana"), OWNER, store, await settings());
    expect(reply).toMatchObject({ ok: true, analysis: { foods: [{ name: "Banana", calories: 105 }] } });
    expect(calls.map((c) => [c.model, c.key])).toEqual([["model-a", "server-key"]]);
    expect(bumps).toEqual(["food"]);
  });

  it("a saved key wins over the server's, even for the owner", async () => {
    const calls = gemini({ foods: [food()] });
    const { store } = fakeStore({ sealed: sealLikeTheWebsite("own-key", OWNER.id, SECRET) });
    await readMeal(text("a banana"), OWNER, store, await settings());
    expect(calls[0].key).toBe("own-key");
  });

  it("without a key, says so and leaves the guessing to the phone — still counted, as on the website", async () => {
    const calls = gemini();
    const { store, bumps } = fakeStore();
    const reply = await readMeal(text("a banana"), STRANGER, store, await settings());
    expect(reply).toMatchObject({ ok: false, fallback: true, keyIssue: "missing" });
    expect(calls).toHaveLength(0);
    expect(bumps).toEqual(["food"]);
  });

  it("a saved key the secret cannot open counts as no key", async () => {
    gemini();
    const { store } = fakeStore({ sealed: sealLikeTheWebsite("own-key", STRANGER.id, "old secret") });
    expect(await readMeal(text("a banana"), STRANGER, store, await settings())).toMatchObject({ keyIssue: "missing" });
  });

  it("over the daily allowance, refuses and logs nothing", async () => {
    const calls = gemini();
    const { store } = fakeStore({ counts: { user: DAILY_LIMITS.food + 1, global: 1 } });
    const reply = await readMeal(text("a banana"), OWNER, store, await settings());
    expect(reply).toEqual({
      ok: false,
      fallback: false,
      message: "That is 80 food logs today, which is the daily limit. It resets tomorrow.",
    });
    expect(calls).toHaveLength(0);
  });

  it("the shared ceiling guards only the server's key, and never the owner", async () => {
    const over = { counts: { user: 1, global: 401 } };
    gemini({ foods: [food()] }, { foods: [food()] });
    const shared = await settings({ shareServerKey: true });
    expect(await readMeal(text("a banana"), STRANGER, fakeStore(over).store, shared)).toMatchObject({
      ok: false,
      fallback: false,
    });
    expect(await readMeal(text("a banana"), OWNER, fakeStore(over).store, shared)).toMatchObject({ ok: true });
    const own = fakeStore({ ...over, sealed: sealLikeTheWebsite("own-key", STRANGER.id, SECRET) });
    expect(await readMeal(text("a banana"), STRANGER, own.store, shared)).toMatchObject({ ok: true });
  });

  it("a refused key stops at once rather than walking the model chain", async () => {
    const calls = gemini(new Response('{"error":{"status":"INVALID_ARGUMENT","message":"API key not valid."}}', { status: 400 }));
    const { store, errors } = fakeStore();
    const reply = await readMeal(text("a banana"), OWNER, store, await settings());
    expect(reply).toMatchObject({ ok: false, fallback: true, keyIssue: "refused" });
    expect(calls).toHaveLength(1);
    expect(errors).toEqual(["ai-fallback"]);
  });

  it("a model out of quota hands over to the next one", async () => {
    const calls = gemini(new Response("quota", { status: 429 }), { foods: [food()] });
    const reply = await readMeal(text("a banana"), OWNER, fakeStore().store, await settings());
    expect(reply).toMatchObject({ ok: true });
    expect(calls.map((c) => c.model)).toEqual(["model-a", "model-b"]);
  });

  it("an answer that fails the schema is retried, not saved", async () => {
    const calls = gemini({ foods: [food({ calories: -1 })] }, { foods: [food()] });
    expect(await readMeal(text("a banana"), OWNER, fakeStore().store, await settings())).toMatchObject({ ok: true });
    expect(calls).toHaveLength(2);
  });

  it("trusts the macros when the calories disagree wildly, and says so", async () => {
    gemini({ foods: [food({ calories: 400 })], assumptions: [] });
    const reply = await readMeal(text("a banana"), OWNER, fakeStore().store, await settings());
    if (!reply.ok) throw new Error("expected a reading");
    expect(reply.analysis.foods[0].calories).toBe(Math.round(1.3 * 4 + 27 * 4 + 0.4 * 9));
    expect(reply.analysis.assumptions).toEqual(["Calorie figures for 1 item were rebalanced against their macros."]);
  });

  it("uses the numbers the person saved for a food, by exact name", async () => {
    gemini({ foods: [food(), food({ name: "Banana Bread", calories: 300, protein: 5, carbs: 50, fat: 9 })] });
    const corrections: Correction[] = [
      { nameKey: "banana", name: "Banana", calories: 90, protein: 1, carbs: 23, fat: 0.3, fiber: 2.6, sugar: 12 },
    ];
    const reply = await readMeal(text("banana and banana bread"), OWNER, fakeStore({ corrections }).store, await settings());
    if (!reply.ok) throw new Error("expected a reading");
    expect(reply.analysis.foods.map((f) => [f.name, f.calories, f.confidence])).toEqual([
      ["Banana", 90, "high"],
      ["Banana Bread", 300, "high"],
    ]);
    expect(reply.notes).toEqual(["Used your saved numbers for Banana."]);
  });

  it("passes the model's 'nothing recognised' through for the phone to explain", async () => {
    gemini({ foods: [food({ name: "Nothing recognised", calories: 0, protein: 0, carbs: 0, fat: 0, confidence: "low" })] });
    const reply = await readMeal(text("hello there"), OWNER, fakeStore().store, await settings());
    expect(reply).toMatchObject({ ok: true, analysis: { foods: [{ name: "Nothing recognised" }] } });
  });
});

describe("reading a photo", () => {
  const photo = { kind: "photo" as const, imageBase64: "x".repeat(64), mimeType: "image/jpeg" as const, today: "2026-09-18" };

  it("sends the picture first and the note after, and counts it as a photo", async () => {
    const calls = gemini({ foods: [food()] });
    const { store, bumps } = fakeStore();
    const reply = await readMeal({ ...photo, note: "half eaten" }, OWNER, store, await settings(), new Date("2026-09-18T12:00:00Z"));
    expect(reply).toMatchObject({ ok: true });
    expect(bumps).toEqual(["photo"]);
    const parts = calls[0].body.contents[0].parts;
    expect(parts[0]).toEqual({ inlineData: { mimeType: "image/jpeg", data: photo.imageBase64 } });
    expect(parts[1]).toEqual({ text: 'Identify everything edible in this photo. The person adds: "half eaten"' });
  });

  it("with no key, explains — and counts nothing, since nothing was called", async () => {
    gemini();
    const { store, bumps } = fakeStore();
    const reply = await readMeal(photo, STRANGER, store, await settings());
    expect(reply).toMatchObject({ ok: false, fallback: true, keyIssue: "missing" });
    expect(bumps).toEqual([]);
  });

  it("a photo the model cannot read comes back as a message to show", async () => {
    gemini(new Response("down", { status: 503 }));
    const { store, errors } = fakeStore();
    const reply = await readMeal(photo, OWNER, store, await settings({ models: ["model-a"] }));
    expect(reply).toMatchObject({ ok: false, message: "That photo could not be read. Try again, or type what you ate." });
    expect(errors).toEqual(["ai-photo-failed"]);
  });
});

describe("which day the allowance is counted against", () => {
  const now = new Date("2026-09-18T02:00:00Z");
  it("believes the phone within a day either side", () => {
    expect(usageDate("2026-09-17", now)).toBe("2026-09-17");
    expect(usageDate("2026-09-19", now)).toBe("2026-09-19");
  });
  it("falls back to the server's date for anything further off", () => {
    expect(usageDate("2026-09-25", now)).toBe("2026-09-18");
    expect(usageDate("2026-13-45", now)).toBe("2026-09-18");
  });
});
