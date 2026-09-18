import { estimateFromText } from "@/lib/ai/estimator";
import { recallFromHistory } from "@/lib/ai/remembered";
import type { Row } from "@/lib/data/rows";
import type { Iso } from "@/lib/date";
import { foodKey } from "@/lib/db/store";
import { resolveFoodEmoji } from "@/lib/food-emoji";
import { round } from "@/lib/nutrition";
import type { AiFoodAnalysis, EditFoodInput, FoodEntry } from "@/lib/schemas";

/**
 * What a meal becomes on its way into the database.
 *
 * These build `food_entries` rows the way the website's `logFoodAction` and
 * `repeatFoodAction` do — the same rounding, the same emoji rule, the same
 * order of assumptions — so a meal logged on the phone is indistinguishable
 * from one logged on the site.
 *
 * Every row is made here with its id and time already set. That is what lets
 * it live on the phone before the server has heard of it: the id the screen
 * shows is the id the server will store, and sending it twice is harmless.
 */

export type NewRowContext = {
  owner: string;
  date: Iso;
  /** ISO timestamp for the first row; later rows follow it by a millisecond. */
  now: string;
  newId: () => string;
};

const after = (iso: string, ms: number) => new Date(new Date(iso).getTime() + ms).toISOString();

/**
 * What the read-meal function answered — or that it could not be reached.
 * The shapes are the function's own (supabase/functions/_shared/read-meal.ts).
 */
export type MealReading =
  | { ok: true; analysis: AiFoodAnalysis; notes: string[] }
  | { ok: false; fallback: true; keyIssue: "missing" | "refused" | null; message: string }
  | { ok: false; fallback: false; message: string }
  | { unreachable: true };

export type Logged = { rows: Row[]; notice: string | null } | { error: string };

/** Rows from a reading, the way the website's actions build them. */
function rowsFrom(
  analysis: AiFoodAnalysis,
  extra: { rawInput: string; source: "ai" | "estimator" | "manual"; notes: string[] },
  ctx: NewRowContext,
): Row[] | null {
  // Genuinely zero-calorie items stay; only an explicit "nothing" is dropped.
  const usable = analysis.foods.filter((f) => !/^nothing/i.test(f.name.trim()));
  if (!usable.length) return null;
  return usable.map((f, i) => ({
    id: ctx.newId(),
    user_id: ctx.owner,
    log_date: ctx.date,
    meal: f.meal,
    name: f.name,
    quantity: f.estimatedQuantity,
    emoji: resolveFoodEmoji(f.name, f.emoji),
    calories: round(f.calories),
    protein: round(f.protein, 1),
    carbs: round(f.carbs, 1),
    fat: round(f.fat, 1),
    fiber: round(f.fiber, 1),
    sugar: round(f.sugar, 1),
    confidence: f.confidence,
    // This item's own notes first; anything about the whole entry follows.
    assumptions: [...f.assumptions, ...analysis.assumptions, ...extra.notes],
    alternatives: f.alternatives,
    raw_input: extra.rawInput,
    source: extra.source,
    created_at: after(ctx.now, i),
  }));
}

/**
 * Meals from what someone typed, read by the offline food table — the path
 * the website takes when there is no AI to ask. Null when nothing in the
 * text could be taken as food.
 */
export function entriesFromText(text: string, ctx: NewRowContext): Row[] | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  return rowsFrom(estimateFromText(trimmed), { rawInput: trimmed, source: "estimator", notes: [] }, ctx);
}

const NOTHING_IN_TEXT = "No food could be identified in that. Try naming the dish and rough amount.";

/**
 * A typed meal, given what the model made of it.
 *
 * The model's reading when there is one. When there is not — no key, a
 * refused key, a model that did not answer, or no signal at all — the food
 * table guesses instead, as the website's does, and `notice` says so unless
 * the reason is simply that no key was ever added (the timeline's GUESS tag
 * says that already; repeating it on every log would be nagging).
 */
export function entriesFromReading(
  text: string,
  reading: MealReading,
  ctx: NewRowContext,
  /** Meals already on the phone: offline, your own readings come before the table. */
  history: FoodEntry[] = [],
): Logged {
  const trimmed = text.trim();
  if ("unreachable" in reading || !reading.ok) {
    if (!("unreachable" in reading) && !reading.fallback) return { error: reading.message };
    const recalled = recallFromHistory(trimmed, history);
    if (recalled.found.length) {
      const copies = recalled.found.map(({ entry, meal }, i) => ({
        ...repeatEntry(entry, { ...ctx, now: after(ctx.now, i) }),
        meal,
        raw_input: trimmed,
      }));
      const guessed = recalled.rest
        ? (entriesFromText(recalled.rest, { ...ctx, now: after(ctx.now, copies.length) }) ?? []).map((r) => ({ ...r, raw_input: trimmed }))
        : [];
      const names = recalled.found.map((f) => f.entry.name).join(", ");
      return {
        rows: [...copies, ...guessed],
        notice: guessed.length
          ? `No AI just now, so Momo used your own numbers for ${names} and guessed the rest from its food table.`
          : `No AI just now, so Momo used your own numbers for ${names} from before.`,
      };
    }
    const rows = entriesFromText(trimmed, ctx);
    if (!rows) return { error: "No food could be picked out of that. Try naming the dish and a rough amount." };
    const notice =
      "unreachable" in reading
        ? "Guessed this one offline — Momo couldn’t reach the AI just now."
        : reading.keyIssue === "refused"
          ? "Google refused your Gemini key, so Momo guessed this one. Check the key in You on the website."
          : reading.keyIssue === "missing"
            ? null
            : "Guessed this one offline — the AI didn’t answer.";
    return { rows, notice };
  }
  const rows = rowsFrom(reading.analysis, { rawInput: trimmed, source: "ai", notes: reading.notes }, ctx);
  return rows ? { rows, notice: null } : { error: NOTHING_IN_TEXT };
}

/** A photographed meal. A picture has no offline fallback: better "type it" than a made-up plate. */
export function entriesFromPhoto(reading: MealReading, note: string | undefined, ctx: NewRowContext): Logged {
  if ("unreachable" in reading) {
    return { error: "Reading a photo needs a connection. Type what you ate, or try again once you’re back online." };
  }
  if (!reading.ok) return { error: reading.message };
  const trimmed = note?.trim();
  const rows = rowsFrom(
    reading.analysis,
    { rawInput: trimmed ? `photo: ${trimmed}` : "photo", source: "ai", notes: [] },
    ctx,
  );
  return rows
    ? { rows, notice: null }
    : { error: "No food could be picked out of that photo. Try a clearer shot, or type it instead." };
}

/**
 * A packaged food by its barcode: the label's numbers, from Open Food Facts
 * through the read-meal function. Filed as `manual`, as the website files
 * it — nothing about it was estimated.
 */
export function entriesFromBarcode(code: string, reading: MealReading, ctx: NewRowContext): Logged {
  if ("unreachable" in reading) return { error: "Looking a barcode up needs a connection. Try again once you’re back online." };
  if (!reading.ok) return { error: reading.message };
  const rows = rowsFrom(reading.analysis, { rawInput: `barcode ${code}`, source: "manual", notes: reading.notes }, ctx);
  return rows ? { rows, notice: null } : { error: "That barcode is not in the database yet. Try describing it instead." };
}

/**
 * How a guessed item is put to the model for a second reading — the
 * website's reanalyseFoodAction. The item on its own, with the original
 * wording as context, so one item goes in and one comes out even when the
 * sentence it came from named several foods.
 */
export function rereadText(entry: FoodEntry): string {
  return entry.rawInput && entry.rawInput !== entry.name
    ? `${entry.name}, ${entry.quantity} (from: "${entry.rawInput}")`
    : `${entry.name}, ${entry.quantity}`;
}

/**
 * The columns a second reading changes. The meal keeps its id, its place in
 * the day and its original wording; only what was guessed is replaced. A
 * reading that fell back to the food table again is no better than the
 * guess already there, so that is a message, not a change.
 */
export function rereadColumns(reading: MealReading): { columns: Row } | { error: string } {
  if ("unreachable" in reading) return { error: "A better reading needs a connection. Try again once you’re back online." };
  if (!reading.ok) {
    if (!reading.fallback) return { error: reading.message };
    if (reading.keyIssue === "missing") return { error: "A better reading needs a Gemini key. Add your free one in You, then try again." };
    if (reading.keyIssue === "refused") return { error: "Google refused your Gemini key. Check it in You, then try again." };
    return { error: "Momo’s AI still can’t be reached — it’s usually a daily limit. Try again later." };
  }
  const best = reading.analysis.foods.find((f) => !/^nothing/i.test(f.name.trim()));
  if (!best) return { error: "Momo couldn’t make sense of that one." };
  return {
    columns: {
      name: best.name,
      quantity: best.estimatedQuantity,
      emoji: resolveFoodEmoji(best.name, best.emoji),
      calories: round(best.calories),
      protein: round(best.protein, 1),
      carbs: round(best.carbs, 1),
      fat: round(best.fat, 1),
      fiber: round(best.fiber, 1),
      sugar: round(best.sugar, 1),
      confidence: best.confidence,
      assumptions: [...best.assumptions, ...reading.analysis.assumptions, ...reading.notes],
      // A real reading can offer runner-ups, which the website lets you swap to.
      alternatives: best.alternatives,
      source: "ai",
    },
  };
}

/**
 * What an edit by hand changes — the website's updateFoodAction. Numbers you
 * typed are yours, so the meal is marked `manual` and certain, and no longer
 * a guess.
 */
export function editedColumns(input: Omit<EditFoodInput, "id">): Row {
  return {
    name: input.name,
    quantity: input.quantity,
    meal: input.meal,
    calories: round(input.calories),
    protein: round(input.protein, 1),
    carbs: round(input.carbs, 1),
    fat: round(input.fat, 1),
    fiber: round(input.fiber, 1),
    sugar: round(input.sugar, 1),
    source: "manual",
    confidence: "high",
  };
}

/**
 * The `food_corrections` row an edit leaves behind, so the next time this
 * food is read it comes back with your numbers — the website's
 * saveFoodCorrection, keyed the same way.
 */
export function correctionRow(owner: string, columns: Row, at: string): Row {
  return {
    user_id: owner,
    name_key: foodKey(String(columns.name)),
    name: columns.name,
    quantity: columns.quantity,
    calories: columns.calories,
    protein: columns.protein,
    carbs: columns.carbs,
    fat: columns.fat,
    fiber: columns.fiber,
    sugar: columns.sugar,
    updated_at: at,
  };
}

/** A meal put back as it was, for undo: its own id, day and time. */
export function restoredEntry(entry: FoodEntry): Row {
  return { ...repeatEntry(entry, { owner: entry.userId, date: entry.logDate, now: entry.createdAt, newId: () => entry.id }) };
}

/** Something eaten before, logged again: a copy, with no estimate made. */
export function repeatEntry(source: FoodEntry, ctx: NewRowContext): Row {
  return {
    id: ctx.newId(),
    user_id: ctx.owner,
    log_date: ctx.date,
    meal: source.meal,
    name: source.name,
    quantity: source.quantity,
    emoji: source.emoji,
    calories: source.calories,
    protein: source.protein,
    carbs: source.carbs,
    fat: source.fat,
    fiber: source.fiber,
    sugar: source.sugar,
    confidence: source.confidence,
    assumptions: source.assumptions,
    alternatives: source.alternatives,
    raw_input: source.rawInput,
    source: source.source,
    created_at: ctx.now,
  };
}
