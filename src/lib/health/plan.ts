import type { Iso } from "@/lib/date";
import type { DailyLog } from "@/lib/schemas";

/**
 * What goes between Macronaut and Apple Health or Health Connect — the rules,
 * kept apart from the two platforms' libraries so they can be tested.
 *
 * In: weigh-ins, from a smart scale or anything else that writes weight.
 * One per day, the latest that day, never over a weigh-in you entered
 * yourself: your own number is the one you meant.
 *
 * Out: each day's calories and protein, one record per day that is replaced
 * as the day changes, so Health adds up the same total the app shows rather
 * than a pile of meal-by-meal duplicates.
 */

export type HealthWeight = { at: Date; kg: number };
export type WeighInFromHealth = { date: Iso; kg: number };

export function weighInsToImport(
  samples: HealthWeight[],
  input: { have: ReadonlySet<Iso>; today: Iso; dateOf: (at: Date) => Iso },
): WeighInFromHealth[] {
  const latest = new Map<Iso, HealthWeight>();
  for (const s of samples) {
    // A reading outside what a person can weigh is a scale's mistake.
    if (!Number.isFinite(s.kg) || s.kg < 25 || s.kg > 400) continue;
    const date = input.dateOf(s.at);
    if (date > input.today || input.have.has(date)) continue;
    const kept = latest.get(date);
    if (!kept || s.at.getTime() > kept.at.getTime()) latest.set(date, s);
  }
  return [...latest.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, s]) => ({ date, kg: Math.round(s.kg * 100) / 100 }));
}

export type SharedDay = { date: Iso; kcal: number; protein: number };

/** How a day was last written, so an unchanged day is not written again. */
export const shareSignature = (d: SharedDay) => `${d.kcal}|${d.protein}`;

/**
 * Days whose totals differ from what was last written: logged days, and days
 * written before that have since been emptied (so Health drops to zero with
 * the app, not keeping a meal that was removed).
 */
export function daysToShare(days: DailyLog[], written: Readonly<Record<string, string>>, since: Iso): SharedDay[] {
  return days
    .filter((d) => d.logDate >= since && (d.entryCount > 0 || written[d.logDate] !== undefined))
    .map((d) => ({ date: d.logDate, kcal: Math.round(d.totals.calories), protein: Math.round(d.totals.protein * 10) / 10 }))
    .filter((d) => written[d.date] !== shareSignature(d));
}
