import { detectMeal, normalise, splitClauses } from "@/lib/ai/estimator";
import type { FoodEntry, MealSlot } from "@/lib/schemas";

/**
 * Offline, your own history before the food table.
 *
 * With no signal the website — and until now the phone — guessed every meal
 * from a table of about 130 generic foods. But most of what anyone logs they
 * have logged before, read properly by the model or set right by hand, and
 * that reading is on the phone already. "Chicken biryani" guessed as a
 * generic 600 kcal plate is worse than the 720 kcal plate Momo read last
 * Tuesday, which you may even have corrected.
 *
 * Matching is deliberately literal: the same words as a whole earlier log, or
 * a part of the sentence that is exactly a food's name or its earlier
 * wording, give or take "a", "an", "some", "my" or "one". Anything looser
 * would pick the wrong dish, which is worse than a rough guess; what is not
 * matched is left for the table.
 */

export type Recalled = {
  /** Earlier meals to copy, with the meal slot they now go under. */
  found: { entry: FoodEntry; meal: MealSlot }[];
  /** What is left for the food table, or "" when nothing is. */
  rest: string;
};

const FILLER = /^(?:a|an|some|my|the|one|1|usual|my usual)\s+/;
const key = (text: string) => normalise(text).replace(/[.,;+&-]/g, " ").replace(/\s+/g, " ").replace(FILLER, "").trim();

/** Only readings worth repeating: never an earlier guess. */
const readings = (history: FoodEntry[]) =>
  history.filter((e) => e.source !== "estimator").sort((a, b) => b.createdAt.localeCompare(a.createdAt));

/** One logging action: the meals written together from the same words. */
function sameLog(entry: FoodEntry, history: FoodEntry[]): FoodEntry[] {
  const at = new Date(entry.createdAt).getTime();
  return history
    .filter((e) => e.rawInput === entry.rawInput && e.logDate === entry.logDate && Math.abs(new Date(e.createdAt).getTime() - at) < 60_000)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function recallFromHistory(text: string, history: FoodEntry[]): Recalled {
  const typed = key(text);
  const known = readings(history);
  if (!typed || !known.length) return { found: [], rest: text };

  // The same words as a whole earlier log: that log again, every item of it.
  const whole = known.find((e) => key(e.rawInput) === typed);
  if (whole) {
    const cue = detectMeal(normalise(text), null);
    return { found: sameLog(whole, known).map((entry) => ({ entry, meal: cue ?? entry.meal })), rest: "" };
  }

  // Otherwise part by part, each against a food's name or earlier wording.
  const found: Recalled["found"] = [];
  const rest: string[] = [];
  const used = new Set<string>();
  let carried: MealSlot | null = null;
  for (const clause of splitClauses(normalise(text))) {
    carried = detectMeal(clause, carried);
    const part = key(clause.replace(/\b(?:for|at)\s+(?:breakfast|lunch|dinner|supper)\b/g, ""));
    const match = known.find(
      (e) => !used.has(e.id) && (key(e.name) === part || (key(e.rawInput) === part && sameLog(e, known).length === 1)),
    );
    if (match) {
      used.add(match.id);
      found.push({ entry: match, meal: carried ?? match.meal });
    } else {
      rest.push(clause);
    }
  }
  return { found, rest: found.length ? rest.join(", ") : text };
}
