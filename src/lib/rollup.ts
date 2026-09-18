import type { Row } from "@/lib/data/rows";
import type { Iso } from "@/lib/date";
import { computeTargets, round, scoreDay } from "@/lib/nutrition";
import type { DayStatus, FoodEntry, GoalSnapshot, Macros, Profile, Targets } from "@/lib/schemas";

/**
 * The day rollup — what a `daily_logs` row says about a date — worked out
 * exactly as the website's `server/core.ts` does it.
 *
 * Both apps write that row, and the website reads it for Today, History and
 * every chart, so the phone must produce the same numbers from the same meals
 * or the two would disagree about your own day. Copied, not reinterpreted.
 */

/**
 * The plan that was in force on `dateIso`. Editing today's goals must never
 * rewrite what last month's numbers meant, so history reads from snapshots;
 * before the first one, the earliest plan is the closest truth there is.
 */
export function targetsForDate(goals: GoalSnapshot[], profile: Profile, dateIso: Iso): Targets {
  let chosen: GoalSnapshot | null = null;
  for (const g of goals) {
    if (g.effectiveFrom <= dateIso) chosen = g;
    else break;
  }
  if (!chosen && goals.length) chosen = goals[0];
  if (chosen) {
    // Snapshots written before sugar existed carry no ceiling; derive it from
    // the calorie figure already in the snapshot.
    const t = chosen.targets;
    return t.sugar > 0 ? t : { ...t, sugar: Math.round((t.calories * 0.1) / 4) };
  }
  return computeTargets({
    age: profile.age,
    gender: profile.gender,
    heightCm: profile.heightCm,
    weightKg: profile.currentWeightKg,
    targetWeightKg: profile.targetWeightKg,
    weeklyLossKg: profile.weeklyLossKg,
    activityLevel: profile.activityLevel,
  });
}

export function sumMacros(entries: FoodEntry[]): Macros {
  return entries.reduce<Macros>(
    (a, e) => ({
      calories: a.calories + e.calories,
      protein: a.protein + e.protein,
      carbs: a.carbs + e.carbs,
      fat: a.fat + e.fat,
      fiber: a.fiber + e.fiber,
      sugar: a.sugar + e.sugar,
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0 },
  );
}

export type Rollup = { totals: Macros; entryCount: number; score: number; status: DayStatus };

/** A day's meals, summed and scored the way `recomputeDay` does. */
export function rollUp(entries: FoodEntry[], targets: Targets): Rollup {
  const raw = sumMacros(entries);
  const totals: Macros = {
    calories: round(raw.calories),
    protein: round(raw.protein, 1),
    carbs: round(raw.carbs, 1),
    fat: round(raw.fat, 1),
    fiber: round(raw.fiber, 1),
    sugar: round(raw.sugar, 1),
  };
  const { score, status } = scoreDay({ totals, targets, entryCount: entries.length });
  return { totals, entryCount: entries.length, score, status };
}

/**
 * The `daily_logs` columns for a rollup, as the website's `fromDaily` writes
 * them — minus the coach note. Leaving those columns out means an upsert
 * keeps whatever note is there, which is what `recomputeDay` does on
 * purpose: the website sees the note's signature no longer matches and
 * offers a fresh one.
 */
export function dailyColumns(owner: string, dateIso: Iso, targets: Targets, r: Rollup, now: string): Row {
  return {
    user_id: owner,
    log_date: dateIso,
    bmr: Math.round(targets.bmr),
    tdee: Math.round(targets.tdee),
    deficit: Math.round(targets.deficit),
    deficit_clamped: targets.deficitClamped,
    calorie_target: Math.round(targets.calories),
    protein_target: Math.round(targets.protein),
    carb_target: Math.round(targets.carbs),
    fat_target: Math.round(targets.fat),
    fiber_target: Math.round(targets.fiber),
    total_calories: r.totals.calories,
    total_protein: r.totals.protein,
    total_carbs: r.totals.carbs,
    total_fat: r.totals.fat,
    total_fiber: r.totals.fiber,
    total_sugar: r.totals.sugar,
    entry_count: r.entryCount,
    score: Math.round(r.score),
    status: r.status,
    updated_at: now,
  };
}
