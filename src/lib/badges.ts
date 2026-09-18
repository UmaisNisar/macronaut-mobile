import { earnedKeys } from "@/lib/achievements";
import { addDays, lastNDays, type Iso } from "@/lib/date";
import { computeStreaks, summarisePeriod, weightStats } from "@/lib/insights";
import { computeJourney } from "@/lib/nutrition";
import type { DailyLog, Profile, WeightLog } from "@/lib/schemas";

/**
 * Which badges the record earns — the website's refreshAchievements
 * (src/server/core.ts), worked out from the phone's copy.
 *
 * The website looks back a year; the phone holds six weeks of days. Every
 * rule only ever gets easier with more history, so the shorter view can
 * unlock a badge later than the website would, never wrongly — and the
 * website, on its next log, fills in anything the phone could not see.
 */
export function earnedFrom(input: { days: DailyLog[]; weights: WeightLog[]; profile: Profile; today: Iso }): string[] {
  const { weights, profile, today } = input;
  const days = input.days.filter((d) => d.logDate >= addDays(today, -365) && d.logDate <= today);

  const streaks = computeStreaks(days, today);
  const w = weightStats(weights, today);
  const last7 = new Set(lastNDays(today, 7));
  const week = days.filter((d) => last7.has(d.logDate) && d.entryCount > 0);

  const journey = computeJourney({
    startKg: profile.startingWeightKg,
    currentKg: w.latest?.weightKg ?? profile.currentWeightKg,
    targetKg: profile.targetWeightKg,
    weeklyLossKg: profile.weeklyLossKg,
    fromIsoDate: today,
  });

  const fortnight = summarisePeriod(days, addDays(today, -13), today);

  return earnedKeys({
    streaks,
    journey,
    days,
    weightCount: weights.length,
    bestScore: days.reduce((m, d) => Math.max(m, d.score), 0),
    proteinHitsLast7: week.filter((d) => d.totals.protein >= d.targets.protein * 0.95).length,
    fiberHitsLast7: week.filter((d) => d.totals.fiber >= d.targets.fiber * 0.95).length,
    consistency14: fortnight.consistency,
  });
}
