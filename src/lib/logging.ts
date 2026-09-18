import { estimateFromText } from "@/lib/ai/estimator";
import type { Row } from "@/lib/data/rows";
import type { Iso } from "@/lib/date";
import { resolveFoodEmoji } from "@/lib/food-emoji";
import { round } from "@/lib/nutrition";
import type { FoodEntry } from "@/lib/schemas";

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
 * Meals from what someone typed, read by the offline food table — the path
 * the website takes when there is no AI to ask. Null when nothing in the
 * text could be taken as food.
 */
export function entriesFromText(text: string, ctx: NewRowContext): Row[] | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const analysis = estimateFromText(trimmed);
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
    assumptions: [...f.assumptions, ...analysis.assumptions],
    alternatives: f.alternatives,
    raw_input: trimmed,
    source: "estimator",
    created_at: after(ctx.now, i),
  }));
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
