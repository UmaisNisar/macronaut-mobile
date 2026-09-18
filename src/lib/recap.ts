import { ACHIEVEMENTS } from "@/lib/achievements";
import { sha1Hex } from "@/lib/coach";
import type { ReportContext } from "@/lib/coach-template";
import type { Db } from "@/lib/db/driver";
import {
  readAchievements,
  readDaily,
  readFood,
  readGoals,
  readProfile,
  readReport,
  readWeights,
} from "@/lib/db/local";
import { addDays, type Iso } from "@/lib/date";
import {
  buildDaySeries,
  computeStreaks,
  periodPair,
  topSugarSources,
  weightStats,
  type DaySeriesPoint,
  type PeriodStats,
  type Streaks,
  type SugarSource,
} from "@/lib/insights";
import { round } from "@/lib/nutrition";
import { targetsForDate } from "@/lib/rollup";
import type { AiPeriodReport, Profile, ReportPeriod, Targets, WeightLog } from "@/lib/schemas";

/**
 * Insights — the website's /insights — from the phone's copy, and the period
 * review behind its recap.
 */

export const PERIOD_META: Record<ReportPeriod, { days: number; label: string }> = {
  "7d": { days: 7, label: "This week" },
  "14d": { days: 14, label: "2 weeks" },
  "30d": { days: 30, label: "This month" },
};

export type RecapStats = {
  daysLogged: number;
  totalDays: number;
  avgCalories: number;
  avgTarget: number;
  avgProtein: number;
  proteinDelta: number;
  calorieDelta: number;
  onTargetDays: number;
  weightDelta: number | null;
};

/**
 * The website's report fingerprint (reportContext in src/server/core.ts): a
 * review written for these numbers on this day is the same review on either
 * app, so neither writes it twice.
 */
export function reportSignature(period: ReportPeriod, today: Iso, current: PeriodStats, previous: PeriodStats): string {
  return sha1Hex(
    [
      period,
      today,
      current.daysLogged,
      current.avgCalories,
      current.avgProtein,
      current.onTargetDays,
      previous.avgCalories,
    ].join("|"),
  ).slice(0, 16);
}

export type InsightsScreen = {
  today: Iso;
  period: ReportPeriod;
  profile: Profile;
  targets: Targets;
  current: PeriodStats;
  previous: PeriodStats;
  stats: RecapStats;
  streaks: Streaks;
  latestWeight: WeightLog | null;
  series: DaySeriesPoint[];
  sugar: SugarSource[];
  unlocked: Map<string, Iso>;
  total: number;
  /** The review for these numbers, if one has been written. */
  report: AiPeriodReport | null;
  signature: string;
  /** What a new review would be written from. */
  context: ReportContext;
  periodStart: Iso;
};

export async function loadInsights(db: Db, input: { today: Iso; period: ReportPeriod }): Promise<InsightsScreen | null> {
  const { today, period } = input;
  const length = PERIOD_META[period].days;
  const start = addDays(today, -(length - 1));
  const [profile, goals, days, weights, held, entries] = await Promise.all([
    readProfile(db),
    readGoals(db),
    readDaily(db, addDays(today, -90), today),
    readWeights(db),
    readAchievements(db),
    readFood(db, start, today),
  ]);
  if (!profile) return null;

  const targets = targetsForDate(goals, profile, today);
  const { current, previous } = periodPair(days, today, length);
  const inWindow = weights.filter((w) => w.loggedOn >= start && w.loggedOn <= today);
  const weightDelta = inWindow.length >= 2 ? round(inWindow[inWindow.length - 1].weightKg - inWindow[0].weightKg, 1) : null;
  const signature = reportSignature(period, today, current, previous);

  return {
    today,
    period,
    profile,
    targets,
    current,
    previous,
    stats: {
      daysLogged: current.daysLogged,
      totalDays: current.totalDays,
      avgCalories: current.avgCalories,
      avgTarget: current.avgTarget || targets.calories,
      avgProtein: current.avgProtein,
      proteinDelta: round(current.avgProtein - previous.avgProtein),
      calorieDelta: round(current.avgCalories - previous.avgCalories),
      onTargetDays: current.onTargetDays,
      weightDelta,
    },
    streaks: computeStreaks(days, today),
    latestWeight: weightStats(weights, today).latest,
    series: buildDaySeries(days, today, length, targets.calories),
    sugar: topSugarSources(entries),
    unlocked: new Map(held.map((a) => [a.key, a.unlockedOn])),
    total: ACHIEVEMENTS.length,
    report: current.daysLogged === 0 ? null : await readReport(db, period, signature),
    signature,
    // buildPeriodReport's context: this window's days, and the weight at its ends.
    context: {
      period,
      current,
      previous,
      days: days.filter((d) => d.logDate >= start),
      weightStart: inWindow[0] ? round(inWindow[0].weightKg, 1) : null,
      weightEnd: inWindow.at(-1) ? round(inWindow.at(-1)!.weightKg, 1) : null,
      targetWeightKg: round(profile.targetWeightKg, 1),
      weeklyLossKg: profile.weeklyLossKg,
    },
    periodStart: start,
  };
}
