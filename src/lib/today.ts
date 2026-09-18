import type { Db } from "@/lib/db/driver";
import { readDaily, readFood, readGoals, readProfile, readWeights } from "@/lib/db/local";
import { addDays, type Iso } from "@/lib/date";
import {
  achievableWeeklyLoss,
  computeJourney,
  computeTargets,
  scoreDay,
  type Journey,
  type STATUS_META,
} from "@/lib/nutrition";
import { weekBudget, weightStats } from "@/lib/insights";
import type {
  DailyLog,
  FoodEntry,
  GoalSnapshot,
  Macros,
  Profile,
  Targets,
  WeightLog,
} from "@/lib/schemas";

/**
 * Today, as numbers: what is left, the macros, the score, the week.
 *
 * Worked out on the device by the ported rules, from rows the phone already
 * holds — the same split the website uses, where the database stores and the
 * app decides what the numbers mean. Kept apart from the screen so the tests
 * can check the arithmetic without rendering anything.
 */

export type TodayModel = {
  profile: Profile;
  targets: Targets;
  entries: FoodEntry[];
  totals: Macros;
  score: number;
  status: keyof typeof STATUS_META;
  week: ReturnType<typeof weekBudget>;
  /** Today minus yesterday, when both days have something logged. */
  deltaVsYesterday: number | null;
  journey: Journey;
  /** How Momo greets you: the website's rule, by how the day is going. */
  mood: "curious" | "celebrating" | "caring" | "proud";
};

const EMPTY: Macros = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0 };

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
    EMPTY,
  );
}

/** The plan in force on a date — history keeps the targets it was judged by. */
export function targetsFor(
  goals: Pick<GoalSnapshot, "effectiveFrom" | "targets">[],
  profile: Profile,
  dateIso: Iso,
): Targets {
  let chosen: Targets | null = null;
  for (const g of goals) if (g.effectiveFrom <= dateIso) chosen = g.targets;
  if (chosen) return chosen;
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

export function buildToday(input: {
  profile: Profile;
  goals: GoalSnapshot[];
  entries: FoodEntry[];
  days: DailyLog[];
  weights: WeightLog[];
  today: Iso;
}): TodayModel {
  const { profile, goals, entries, days, weights, today } = input;
  const targets = targetsFor(goals, profile, today);
  const totals = sumMacros(entries);
  const { score, status } = scoreDay({ totals, targets, entryCount: entries.length });

  // Today's row may not exist yet, or may be behind the meals; the week
  // budget wants today as the meals say it is.
  const withToday: DailyLog[] = [
    ...days.filter((d) => d.logDate !== today),
    {
      id: "today",
      userId: profile.id,
      logDate: today,
      targets,
      totals,
      entryCount: entries.length,
      score,
      status,
      coach: null,
      coachGeneratedAt: null,
      coachSignature: null,
    },
  ].sort((a, b) => a.logDate.localeCompare(b.logDate));

  const yesterday = days.find((d) => d.logDate === addDays(today, -1));
  const deltaVsYesterday =
    yesterday && yesterday.entryCount > 0 && entries.length > 0
      ? Math.round(totals.calories - yesterday.totals.calories)
      : null;

  const currentKg = weightStats(weights, today).latest?.weightKg ?? profile.currentWeightKg;
  const journey = computeJourney({
    startKg: profile.startingWeightKg,
    currentKg,
    targetKg: profile.targetWeightKg,
    weeklyLossKg: achievableWeeklyLoss(targets) || profile.weeklyLossKg,
    fromIsoDate: today,
  });

  return {
    profile,
    targets,
    entries,
    totals,
    score,
    status,
    week: weekBudget(withToday, today, targets.calories),
    deltaVsYesterday,
    journey,
    mood:
      entries.length === 0
        ? "curious"
        : status === "great"
          ? "celebrating"
          : status === "over"
            ? "caring"
            : "proud",
  };
}

/** Today from the phone's copy; null when there is no profile on it yet. */
export async function loadToday(db: Db, today: Iso): Promise<TodayModel | null> {
  const [profile, goals, entries, days, weights] = await Promise.all([
    readProfile(db),
    readGoals(db),
    readFood(db, today, today),
    readDaily(db, addDays(today, -13), today),
    readWeights(db),
  ]);
  if (!profile) return null;
  return buildToday({ profile, goals, entries, days, weights, today });
}
