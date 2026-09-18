import type { Iso } from "@/lib/date";
import type { Targets } from "@/lib/schemas";

/**
 * What the home-screen widgets show: today's calories against the target,
 * and protein. Plain numbers only — a widget draws in its own process from
 * a copy of these, with no access to the app's data.
 *
 * Nothing more personal than that: a widget sits on a home screen anyone
 * glancing at the phone can see, which is why the website's push nudge
 * never carries a number and this carries only the day's running totals,
 * which the person chose to put there.
 */

export type WidgetSnapshot = {
  /** The day these numbers are for. A widget drawn on a later day shows a fresh one. */
  date: Iso;
  eaten: number;
  target: number;
  protein: number;
  proteinTarget: number;
  meals: number;
};

export function widgetSnapshot(input: {
  today: Iso;
  totals: { calories: number; protein: number } | null;
  targets: Pick<Targets, "calories" | "protein">;
  meals: number;
}): WidgetSnapshot {
  return {
    date: input.today,
    eaten: Math.round(input.totals?.calories ?? 0),
    target: Math.round(input.targets.calories),
    protein: Math.round(input.totals?.protein ?? 0),
    proteinTarget: Math.round(input.targets.protein),
    meals: input.meals,
  };
}

/** The same targets on a day with nothing logged yet — what midnight turns a widget into. */
export function freshDay(snapshot: WidgetSnapshot, date: Iso): WidgetSnapshot {
  return { ...snapshot, date, eaten: 0, protein: 0, meals: 0 };
}

/** The snapshot as it should read on `today`: yesterday's numbers are not today's. */
export function asOf(snapshot: WidgetSnapshot, today: Iso): WidgetSnapshot {
  return snapshot.date === today ? snapshot : freshDay(snapshot, today);
}

/** The headline: how much is left, or how far over. */
export function headline(s: WidgetSnapshot): { value: number; label: "kcal left" | "kcal over" } {
  const left = s.target - s.eaten;
  return left >= 0 ? { value: left, label: "kcal left" } : { value: -left, label: "kcal over" };
}

/** How full the jar is, 0 to 1. */
export function fill(s: WidgetSnapshot): number {
  return s.target > 0 ? Math.min(1, Math.max(0, s.eaten / s.target)) : 0;
}

/** Local midnight after `now`, when a widget's day turns over. */
export function nextMidnight(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
}
