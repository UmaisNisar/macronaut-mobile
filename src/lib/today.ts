import { coachContext, coachIsStale, coachSignature } from "@/lib/coach";
import { dailyTemplate, type DailyCoachContext } from "@/lib/coach-template";
import type { Db } from "@/lib/db/driver";
import {
  outboxState,
  readDaily,
  readFood,
  readGoals,
  readProfile,
  readWeights,
  type OutboxState,
} from "@/lib/db/local";
import { rankFrequentFoods, type FrequentFood } from "@/lib/db/store";
import { addDays, type Iso } from "@/lib/date";
import { rollUp, sumMacros, targetsForDate } from "@/lib/rollup";
import {
  achievableWeeklyLoss,
  computeJourney,
  scoreDay,
  type Journey,
  type STATUS_META,
} from "@/lib/nutrition";
import { weekBudget, weightStats } from "@/lib/insights";
import type {
  AiCoachNote,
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

/** Today, plus what only the phone knows: its queue, and what to repeat. */
export type TodayScreen = TodayModel & {
  outbox: OutboxState;
  /** One-tap repeats, most eaten first — twelve, as on the website. */
  frequent: FrequentFood[];
  /** The meals `frequent` points at, to copy from. */
  recent: Map<string, FoodEntry>;
  coach: DayCoach;
};

/**
 * The coach, as a day stands. `note` is the one kept on the day's row, which
 * may describe an earlier version of the day (`stale`); `context` and
 * `signature` are what a new one would be written from and filed under, and
 * `template` is the note the website writes without a model — shown when the
 * phone has no signal to ask for a better one.
 */
export type DayCoach =
  | { hasEntries: false }
  | {
      hasEntries: true;
      note: AiCoachNote | null;
      stale: boolean;
      signature: string;
      context: DailyCoachContext;
      template: AiCoachNote;
    };

export function buildToday(input: {
  profile: Profile;
  goals: GoalSnapshot[];
  entries: FoodEntry[];
  days: DailyLog[];
  weights: WeightLog[];
  today: Iso;
}): TodayModel {
  const { profile, goals, entries, days, weights, today } = input;
  const targets = targetsForDate(goals, profile, today);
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
export async function loadToday(db: Db, today: Iso): Promise<TodayScreen | null> {
  const [profile, goals, recentEntries, allDays, weights, outbox] = await Promise.all([
    readProfile(db),
    readGoals(db),
    readFood(db, addDays(today, -41), today),
    readDaily(db, addDays(today, -60), today),
    readWeights(db),
    outboxState(db),
  ]);
  if (!profile) return null;
  const entries = recentEntries.filter((e) => e.logDate === today);
  const days = allDays.filter((d) => d.logDate >= addDays(today, -13));
  return {
    ...buildToday({ profile, goals, entries, days, weights, today }),
    outbox,
    frequent: rankFrequentFoods([...recentEntries].reverse(), 12),
    recent: new Map(recentEntries.map((e) => [e.id, e])),
    coach: dayCoach({ date: today, profile, entries, days: allDays, weights, today, targets: targetsForDate(goals, profile, today) }),
  };
}

/**
 * A day as its `daily_logs` row has it, which the phone keeps current as
 * meals are logged — or, for meals that arrived without one, rolled up from
 * the meals the way the row would be. Null for a day with nothing on it.
 */
export function dayFrom(input: {
  date: Iso;
  profile: Profile;
  entries: FoodEntry[];
  days: DailyLog[];
  targets: Targets;
}): DailyLog | null {
  const row = input.days.find((d) => d.logDate === input.date);
  if (row) return row;
  if (!input.entries.length) return null;
  return {
    id: `local-${input.date}`,
    userId: input.profile.id,
    logDate: input.date,
    targets: input.targets,
    ...rollUp(input.entries, input.targets),
    coach: null,
    coachGeneratedAt: null,
    coachSignature: null,
  };
}

/** The coach for a day; `entries` are that day's meals. */
export function dayCoach(input: {
  date: Iso;
  profile: Profile;
  entries: FoodEntry[];
  days: DailyLog[];
  weights: WeightLog[];
  today: Iso;
  targets: Targets;
}): DayCoach {
  const day = dayFrom(input);
  if (!day || day.entryCount === 0) return { hasEntries: false };
  const context = coachContext({ ...input, day });
  return {
    hasEntries: true,
    note: day.coach,
    stale: coachIsStale(day),
    signature: coachSignature(day.totals, day.entryCount),
    context,
    template: dailyTemplate(context),
  };
}
