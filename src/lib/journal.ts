import type { Db } from "@/lib/db/driver";
import {
  isCovered,
  outboxState,
  readCoverage,
  readDaily,
  readFood,
  readGoals,
  readProfile,
  readWeights,
  type OutboxState,
} from "@/lib/db/local";
import { monthRange } from "@/lib/data/sync";
import { addDays, monthGrid, startOfWeek, type Iso } from "@/lib/date";
import { targetsForDate } from "@/lib/rollup";
import type { DailyLog, FoodEntry, Profile, Targets, WeightLog } from "@/lib/schemas";
import { dayCoach, dayFrom, type DayCoach } from "@/lib/today";

/**
 * The Journal — the website's /history — from the phone's copy.
 *
 * A day and the month around it. Anything from before the sync window is
 * shown if the phone has it, and `missing` says when it does not, so the
 * screen can fetch it rather than pass an unfetched month off as an empty one.
 */

export type JournalScreen = {
  today: Iso;
  selected: Iso;
  month: Iso;
  profile: Profile;
  targets: Targets;
  /** The selected day; an empty one when nothing was logged. */
  day: DailyLog;
  entries: FoodEntry[];
  weightOnDay: WeightLog | null;
  /** The month's calendar cells, and the rows behind them. */
  cells: Iso[];
  monthDays: DailyLog[];
  /** The month is not on the phone yet. */
  missing: boolean;
  coach: DayCoach;
  outbox: OutboxState;
  jumps: { label: string; emoji: string; iso: Iso }[];
};

export function emptyDay(userId: string, date: Iso, targets: Targets): DailyLog {
  return {
    id: `virtual-${date}`,
    userId,
    logDate: date,
    targets,
    totals: { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0 },
    entryCount: 0,
    score: 0,
    status: "unlogged",
    coach: null,
    coachGeneratedAt: null,
    coachSignature: null,
  };
}

/** The website's "Jump to" row. */
export function jumpsFrom(today: Iso): JournalScreen["jumps"] {
  return [
    { label: "Today", emoji: "🍓", iso: today },
    { label: "Yesterday", emoji: "🌙", iso: addDays(today, -1) },
    { label: "Last week", emoji: "📅", iso: addDays(startOfWeek(today), -7) },
    { label: "2 weeks ago", emoji: "🕰️", iso: addDays(today, -14) },
    { label: "A month ago", emoji: "🗓️", iso: addDays(today, -30) },
  ];
}

export async function loadJournal(
  db: Db,
  input: { selected: Iso; month: Iso; today: Iso },
): Promise<JournalScreen | null> {
  const { selected, month, today } = input;
  const range = monthRange(month, today);
  // The coach looks back two months for a streak, whatever month is showing.
  const earliest = [range.start, addDays(selected, -60)].sort()[0];
  const [profile, goals, days, entries, weights, outbox, coverage] = await Promise.all([
    readProfile(db),
    readGoals(db),
    readDaily(db, earliest, range.end > selected ? range.end : selected),
    readFood(db, selected, selected),
    readWeights(db),
    outboxState(db),
    readCoverage(db),
  ]);
  if (!profile) return null;

  const targets = targetsForDate(goals, profile, selected);
  const day = dayFrom({ date: selected, profile, entries, days, targets }) ?? emptyDay(profile.id, selected, targets);
  const cells = monthGrid(month);
  const visible = cells.filter((iso) => iso <= today && iso.slice(0, 7) === month.slice(0, 7));

  return {
    today,
    selected,
    month,
    profile,
    targets,
    day,
    entries,
    weightOnDay: weights.find((w) => w.loggedOn === selected) ?? null,
    cells,
    monthDays: days.filter((d) => d.logDate >= range.start && d.logDate <= range.end),
    missing: !visible.every((iso) => isCovered(coverage, iso)) || !isCovered(coverage, selected),
    coach: dayCoach({ date: selected, profile, entries, days, weights, today, targets }),
    outbox,
    jumps: jumpsFrom(today),
  };
}
