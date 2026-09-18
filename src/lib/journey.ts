import type { Db } from "@/lib/db/driver";
import { outboxState, readDaily, readGoals, readProfile, readWeights, type OutboxState } from "@/lib/db/local";
import { addDays, type Iso } from "@/lib/date";
import {
  buildDaySeries,
  buildInsights,
  periodPair,
  weightStats,
  type DaySeriesPoint,
  type Insight,
  type WeightStats,
} from "@/lib/insights";
import { achievableWeeklyLoss, computeJourney, type Journey } from "@/lib/nutrition";
import { targetsForDate } from "@/lib/rollup";
import type { Profile, Targets, WeightLog } from "@/lib/schemas";

/**
 * Journey — the website's /progress — from the phone's copy: where the
 * weight is headed, the line, and whether the last stretch beat the one
 * before it.
 */

export const PERIODS = [
  { key: "7", days: 7, label: "7 days" },
  { key: "14", days: 14, label: "14 days" },
  { key: "30", days: 30, label: "30 days" },
] as const;

export const RANGES = [
  { key: "30", days: 30, label: "30d" },
  { key: "90", days: 90, label: "90d" },
  { key: "all", days: 3650, label: "All" },
] as const;

export type Comparison = { label: string; now: string; before: string; delta: number; invert?: boolean };

export type JourneyScreen = {
  today: Iso;
  profile: Profile;
  targets: Targets;
  journey: Journey;
  stats: WeightStats;
  insights: Insight[];
  comparisons: Comparison[];
  series: DaySeriesPoint[];
  chart: { iso: Iso; kg: number }[];
  weights: WeightLog[];
  outbox: OutboxState;
};

export function buildJourney(input: {
  today: Iso;
  profile: Profile;
  targets: Targets;
  days: Parameters<typeof periodPair>[0];
  weights: WeightLog[];
  periodDays: number;
  rangeDays: number;
}): Omit<JourneyScreen, "outbox"> {
  const { today, profile, targets, days, weights, periodDays, rangeDays } = input;
  const stats = weightStats(weights, today);
  const currentKg = stats.latest?.weightKg ?? profile.currentWeightKg;

  // The pace the readings actually show, when they show a loss; otherwise
  // what the plan can achieve, as the website does.
  const journey = computeJourney({
    startKg: profile.startingWeightKg,
    currentKg,
    targetKg: profile.targetWeightKg,
    weeklyLossKg:
      stats.ratePerWeek && stats.ratePerWeek < -0.05
        ? Math.abs(stats.ratePerWeek)
        : achievableWeeklyLoss(targets) || profile.weeklyLossKg,
    fromIsoDate: today,
  });

  const { current, previous } = periodPair(days, today, periodDays);
  const chartFrom = addDays(today, -rangeDays);

  return {
    today,
    profile,
    targets,
    journey,
    stats,
    insights: buildInsights(current, previous, weights),
    comparisons: [
      {
        label: "🔥 Avg calories",
        now: current.avgCalories.toLocaleString(),
        before: previous.avgCalories.toLocaleString(),
        delta: current.avgCalories - previous.avgCalories,
        invert: true,
      },
      { label: "💪 Avg protein", now: `${current.avgProtein}g`, before: `${previous.avgProtein}g`, delta: current.avgProtein - previous.avgProtein },
      { label: "🌱 Avg fiber", now: `${current.avgFiber}g`, before: `${previous.avgFiber}g`, delta: current.avgFiber - previous.avgFiber },
      { label: "⭐ Avg score", now: `${current.avgScore}`, before: `${previous.avgScore}`, delta: current.avgScore - previous.avgScore },
      {
        label: "📖 Days logged",
        now: `${current.daysLogged}/${current.totalDays}`,
        before: `${previous.daysLogged}/${previous.totalDays}`,
        delta: current.daysLogged - previous.daysLogged,
      },
      {
        label: "🎯 Consistency",
        now: `${Math.round(current.consistency * 100)}%`,
        before: `${Math.round(previous.consistency * 100)}%`,
        delta: Math.round((current.consistency - previous.consistency) * 100),
      },
    ],
    series: buildDaySeries(days, today, periodDays, targets.calories),
    chart: weights.filter((w) => w.loggedOn >= chartFrom).map((w) => ({ iso: w.loggedOn, kg: w.weightKg })),
    weights,
  };
}

export async function loadJourney(
  db: Db,
  input: { today: Iso; periodDays: number; rangeDays: number },
): Promise<JourneyScreen | null> {
  const { today } = input;
  const [profile, goals, days, weights, outbox] = await Promise.all([
    readProfile(db),
    readGoals(db),
    readDaily(db, addDays(today, -120), today),
    readWeights(db),
    outboxState(db),
  ]);
  if (!profile) return null;
  const targets = targetsForDate(goals, profile, today);
  return { ...buildJourney({ ...input, profile, targets, days, weights }), outbox };
}
