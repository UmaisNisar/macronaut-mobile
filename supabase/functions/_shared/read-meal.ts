import { generateJson } from "./gemini.ts";
import { FOOD_PHOTO_SYSTEM, FOOD_SCHEMA, FOOD_SYSTEM } from "./prompts.ts";
import { AiFoodAnalysis, type AiFoodItem, type ReadMealRequest } from "./schema.ts";
import { openKey } from "./vault.ts";

/**
 * Reading a meal for the phone, by the website's rules.
 *
 * The steps are `logFoodAction` and `logFoodPhotoAction` up to the point where
 * they would save anything: whose key the call goes out on, the daily
 * allowance, the model, the calorie reconciliation and the person's own saved
 * corrections. Saving is left to the phone, which writes the meal to itself
 * first and sends it up with everything else.
 *
 * The one thing that does not happen here is the offline estimator. The phone
 * carries the same table and falls back to it itself, which also covers the
 * case this function can do nothing about: no signal at all.
 */

export type Settings = {
  /** MACRONAUT_ENCRYPTION_KEY, already turned into a key. Null: saved keys cannot be opened. */
  vault: CryptoKey | null;
  /** GEMINI_API_KEY: the deployment's own key. */
  serverKey: string;
  /** MACRONAUT_AI_PRIORITY_EMAILS: who the server's key is for. */
  priority: string[];
  /** MACRONAUT_SHARE_SERVER_KEY: the server's key for everyone. */
  shareServerKey: boolean;
  models: string[];
  globalDailyLimit: number;
};

export type Correction = {
  nameKey: string;
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
};

/** The few reads and writes a reading needs, all made as the signed-in person. */
export type Store = {
  savedKey(): Promise<{ sealed: string; hint: string } | null>;
  bumpUsage(kind: "food" | "photo", date: string): Promise<{ user: number; global: number }>;
  corrections(): Promise<Correction[]>;
  recordError(kind: string, message: string, detail: string | null): Promise<void>;
};

export type Reply =
  /** A reading from the model, ready to be saved as it stands. */
  | { ok: true; analysis: AiFoodAnalysis; notes: string[] }
  /**
   * No model answer. For text the phone guesses with its food table; a photo
   * has nothing to fall back on, so `message` is shown instead.
   */
  | { ok: false; fallback: true; keyIssue: "missing" | "refused" | null; message: string }
  /** Refused outright — over the daily allowance. Nothing should be logged. */
  | { ok: false; fallback: false; message: string };

/** Same thresholds as the website's AI_DAILY_LIMITS. */
export const DAILY_LIMITS = { food: 80, photo: 25 } as const;
const FRIENDLY = { food: "food logs", photo: "photo logs" } as const;

export function isPriority(email: string | null, settings: Settings): boolean {
  if (!email) return false;
  const wanted = email.trim().toLowerCase();
  return settings.priority.some((e) => e.toLowerCase() === wanted);
}

export type Access =
  | { source: "own"; apiKey: string }
  | { source: "server"; apiKey: string }
  | { source: "none"; apiKey: null };

/** A saved key wins over the server's, even for the owner — the website's rule. */
export async function resolveAccess(
  store: Store,
  user: { id: string; email: string | null },
  settings: Settings,
): Promise<Access> {
  let stored: { sealed: string; hint: string } | null = null;
  try {
    stored = await store.savedKey();
  } catch (error) {
    console.warn("[read-meal] could not load the saved Gemini key:", error);
  }
  if (stored && settings.vault) {
    const apiKey = await openKey(stored.sealed, user.id, settings.vault);
    if (apiKey) return { source: "own", apiKey };
  }
  if (settings.serverKey && (settings.shareServerKey || isPriority(user.email, settings))) {
    return { source: "server", apiKey: settings.serverKey };
  }
  return { source: "none", apiKey: null };
}

/**
 * Count the call, then say whether it was allowed. Counted before the model
 * runs so a failing call cannot be retried for free; a broken counter lets
 * the call through rather than stopping someone logging lunch.
 */
async function withinBudget(
  store: Store,
  user: { email: string | null },
  kind: "food" | "photo",
  date: string,
  access: Access,
  settings: Settings,
): Promise<string | null> {
  let counts: { user: number; global: number };
  try {
    counts = await store.bumpUsage(kind, date);
  } catch (error) {
    console.warn("[read-meal] could not record AI usage, allowing anyway:", error);
    return null;
  }
  const limit = DAILY_LIMITS[kind];
  if (counts.user > limit) {
    return `That is ${limit} ${FRIENDLY[kind]} today, which is the daily limit. It resets tomorrow.`;
  }
  if (access.source === "server" && counts.global > settings.globalDailyLimit && !isPriority(user.email, settings)) {
    return (
      "Macronaut has used up its shared AI allowance for today. Add your " +
      "own free Gemini key in You to keep going, or try again tomorrow."
    );
  }
  return null;
}

/** When the macros and the calories disagree wildly, trust the macros. */
export function reconcile(analysis: AiFoodAnalysis): AiFoodAnalysis {
  let corrected = 0;
  const foods = analysis.foods.map((food) => {
    const fromMacros = food.protein * 4 + food.carbs * 4 + food.fat * 9;
    if (fromMacros < 20 || food.calories <= 0) return food;
    const ratio = food.calories / fromMacros;
    if (ratio > 1.35 || ratio < 0.7) {
      corrected++;
      return { ...food, calories: Math.round(fromMacros) };
    }
    return food;
  });
  const assumptions =
    corrected > 0
      ? [
          ...analysis.assumptions,
          `Calorie figures for ${corrected} item${corrected > 1 ? "s" : ""} were rebalanced against their macros.`,
        ]
      : analysis.assumptions;
  return { ...analysis, foods, assumptions };
}

export function foodKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Numbers the person has already fixed by hand beat the model's; exact names only. */
export function applyCorrections(
  foods: AiFoodItem[],
  corrections: Correction[],
): { foods: AiFoodItem[]; notes: string[] } {
  if (!corrections.length) return { foods, notes: [] };
  const byKey = new Map(corrections.map((c) => [c.nameKey, c]));
  const notes: string[] = [];
  const applied = foods.map((food) => {
    const match = byKey.get(foodKey(food.name));
    if (!match) return food;
    notes.push(`Used your saved numbers for ${match.name}.`);
    return {
      ...food,
      calories: match.calories,
      protein: match.protein,
      carbs: match.carbs,
      fat: match.fat,
      fiber: match.fiber,
      sugar: match.sugar,
      confidence: "high" as const,
    };
  });
  return { foods: applied, notes };
}

/**
 * The date the allowance is counted against. The phone says what day it is
 * where the person is; anything more than a day from the server's clock is
 * not believed, so a phone cannot spend tomorrow's allowance today.
 */
export function usageDate(claimed: string, now: Date): string {
  const utc = now.toISOString().slice(0, 10);
  const gap = Math.abs(Date.parse(`${claimed}T00:00:00Z`) - Date.parse(`${utc}T00:00:00Z`));
  return Number.isFinite(gap) && gap <= 86_400_000 ? claimed : utc;
}

export async function readMeal(
  request: ReadMealRequest,
  user: { id: string; email: string | null },
  store: Store,
  settings: Settings,
  now = new Date(),
): Promise<Reply> {
  const access = await resolveAccess(store, user, settings);
  const date = usageDate(request.today, now);

  if (request.kind === "photo") {
    // Nothing to meter when there is nothing to call.
    if (!access.apiKey) {
      return {
        ok: false,
        fallback: true,
        keyIssue: "missing",
        message: "Reading photos needs a Gemini key. Add your free one in You on the website.",
      };
    }
    const refused = await withinBudget(store, user, "photo", date, access, settings);
    if (refused) return { ok: false, fallback: false, message: refused };

    const note = request.note?.trim();
    const result = await generateJson({
      apiKey: access.apiKey,
      models: settings.models,
      system: FOOD_PHOTO_SYSTEM,
      prompt: note
        ? `Identify everything edible in this photo. The person adds: "${note}"`
        : "Identify everything edible in this photo and estimate the portions.",
      image: { data: request.imageBase64, mimeType: request.mimeType },
      schema: FOOD_SCHEMA,
      validator: AiFoodAnalysis,
      temperature: 0.25,
      maxOutputTokens: 3072,
      // Reading a plate genuinely benefits from a moment's thought.
      thinkingBudget: 512,
      timeoutMs: 45_000,
    });
    if (!result.ok) {
      const message =
        result.reason === "key"
          ? "Google refused your Gemini key, so the photo could not be read. Check the key in You on the website."
          : "That photo could not be read. Try again, or type what you ate.";
      void store.recordError("ai-photo-failed", message, result.detail).catch(() => {});
      return { ok: false, fallback: true, keyIssue: result.reason === "key" ? "refused" : null, message };
    }
    // The website does not apply corrections to photos, so neither does this.
    return { ok: true, analysis: reconcile(result.data), notes: [] };
  }

  const refused = await withinBudget(store, user, "food", date, access, settings);
  if (refused) return { ok: false, fallback: false, message: refused };

  if (!access.apiKey) {
    return { ok: false, fallback: true, keyIssue: "missing", message: "No Gemini key for this account." };
  }

  const result = await generateJson({
    apiKey: access.apiKey,
    models: settings.models,
    system: FOOD_SYSTEM,
    prompt: `Meal description:\n"""\n${request.text.trim()}\n"""`,
    schema: FOOD_SCHEMA,
    validator: AiFoodAnalysis,
    temperature: 0.25,
    maxOutputTokens: 3072,
    thinkingBudget: 0,
  });

  if (!result.ok) {
    // Falling back is by design, but with a key it means the call failed —
    // leave a trace, as the website does.
    void store
      .recordError("ai-fallback", "Food analysis fell back to the offline estimator", result.detail)
      .catch(() => {});
    return {
      ok: false,
      fallback: true,
      keyIssue: result.reason === "key" ? "refused" : null,
      message: "The model did not answer.",
    };
  }

  const analysis = reconcile(result.data);
  const usable = analysis.foods.filter((f) => !/^nothing/i.test(f.name.trim()));
  let corrections: Correction[] = [];
  try {
    corrections = await store.corrections();
  } catch (error) {
    console.warn("[read-meal] could not load corrections:", error);
  }
  const learned = applyCorrections(usable, corrections);
  // "Nothing recognised" stays in the answer, and the phone tells the person.
  return {
    ok: true,
    analysis: { ...analysis, foods: usable.length ? learned.foods : analysis.foods },
    notes: learned.notes,
  };
}
