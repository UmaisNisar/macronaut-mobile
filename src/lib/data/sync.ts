import type { Db } from "@/lib/db/driver";
import { ack, applyPull, applyRange, markFailed, pendingOps, readGoals, readProfile, type Window } from "@/lib/db/local";
import { toFood, type Row } from "@/lib/data/rows";
import { addDays, endOfMonth, startOfMonth, type Iso } from "@/lib/date";
import { dailyColumns, rollUp, targetsForDate } from "@/lib/rollup";

/**
 * Bringing the server's rows down to the phone.
 *
 * The phone keeps the last six weeks of meals and days — enough for Today, the
 * week budget, a month on the calendar and the trends — and re-pulls that
 * whole window each time. It is tens of kilobytes, and asking for all of it is
 * what lets `applyPull` notice a meal deleted on the website.
 *
 * The network is passed in rather than imported, so this runs in the tests
 * against a fake server as readily as on a phone against Supabase.
 */

export const SYNC_DAYS = 42;
/** Days' rollups reach further: Journey sets 60 days against the 60 before. */
export const DAILY_DAYS = 120;

/** What the phone needs from the server; `data/api.ts` answers it for real. */
export type Remote = {
  profile(): Promise<Row | null>;
  goals(): Promise<Row[]>;
  weights(): Promise<Row[]>;
  food(start: Iso, end: Iso): Promise<Row[]>;
  daily(start: Iso, end: Iso): Promise<Row[]>;
  /** Insert a meal; one that is already there is left as it is. */
  insertFood(row: Row): Promise<void>;
  /** Change columns of a meal; one that is no longer there is left gone. */
  updateFood(id: string, columns: Row): Promise<void>;
  /** Remember what a food really is, one row per food per person. */
  saveCorrection(row: Row): Promise<void>;
  deleteFood(id: string): Promise<void>;
  /** Write a day's rollup, keeping any coach note already on it. */
  upsertDay(row: Row): Promise<void>;
  achievements(): Promise<Row[]>;
  /** Put a coach note on a day's row, if the server has that row. */
  setCoach(date: Iso, columns: Row): Promise<void>;
  /** Record a badge; one already recorded keeps its original date. */
  unlock(row: Row): Promise<void>;
  /** Meals whose name contains `term`, newest first. */
  searchFood(term: string, limit: number): Promise<Row[]>;
  /** A weigh-in by its date: one per person per day, so this replaces any other. */
  upsertWeight(row: Row): Promise<void>;
  deleteWeight(date: Iso): Promise<void>;
  setWeightCoach(date: Iso, coach: unknown): Promise<void>;
  patchProfile(columns: Row): Promise<void>;
  /** Create or replace the profile: setting an account up. */
  saveProfile(row: Row): Promise<void>;
  /** A plan by the day it starts; one per day, so this replaces any other. */
  upsertGoal(row: Row): Promise<void>;
  reports(): Promise<Row[]>;
  /** A period review; one per period, so this replaces the last. */
  saveReport(row: Row): Promise<void>;
};

/**
 * A failed request, and whether trying again could ever help. The network
 * dropping, a token needing a refresh, the server being busy: try again. The
 * server rejecting the data itself: it will reject it again, forever, and
 * must not hold up everything queued behind it.
 */
export class RemoteError extends Error {
  constructor(
    message: string,
    readonly permanent: boolean,
  ) {
    super(message);
  }
}

/** Which HTTP failures are the data's fault rather than the moment's. */
export function isPermanent(status: number): boolean {
  return status >= 400 && status < 500 && ![401, 408, 425, 429].includes(status);
}

/**
 * How long to wait before trying again after the `attempt`-th failure in a
 * row: 1.5s, 5s, 15s, 45s, then every two minutes. A dropped request on a train
 * should not leave the phone saying "offline" until the app is reopened, and
 * a phone with no signal at all should not spend its battery asking.
 */
export function retryDelayMs(attempt: number): number {
  // The first retry is quick: most first failures are a blip — a token a
  // moment too new for the database, a request cut by switching networks —
  // and a brand-new sign-in should not sit on "can't reach" for seconds.
  if (attempt <= 1) return 1_500;
  return Math.min(120_000, 5_000 * 3 ** Math.max(0, attempt - 2));
}

export function syncWindow(today: Iso): Window {
  return { start: addDays(today, -(SYNC_DAYS - 1)), end: today };
}

/**
 * One sync. If any request fails, nothing is written: the phone keeps the
 * complete picture it had rather than a mix of old and new, and the error is
 * the caller's cue to say it is offline.
 */
export async function pull(
  db: Db,
  remote: Remote,
  owner: string,
  today: Iso,
  now: string = new Date().toISOString(),
): Promise<boolean> {
  const window = syncWindow(today);
  const dailyWindow = { start: addDays(today, -(DAILY_DAYS - 1)), end: today };
  const [profile, goals, weights, food, daily, achievements, reports] = await Promise.all([
    remote.profile(),
    remote.goals(),
    remote.weights(),
    remote.food(window.start, window.end),
    remote.daily(dailyWindow.start, dailyWindow.end),
    remote.achievements(),
    remote.reports(),
  ]);
  return applyPull(db, { profile, goals, weights, window, dailyWindow, food, daily, achievements, reports }, owner, now);
}

/** The days the calendar shows for a month: the month, and a week either side. */
export function monthRange(month: Iso, today: Iso): Window {
  const end = addDays(endOfMonth(month), 7);
  return { start: addDays(startOfMonth(month), -7), end: end > today ? today : end };
}

/**
 * An older month, fetched on demand: the Journal opening one from before the
 * sync window. Kept on the phone afterwards, so the next visit is instant.
 */
export async function fetchMonth(
  db: Db,
  remote: Remote,
  owner: string,
  month: Iso,
  today: Iso,
  now: string = new Date().toISOString(),
): Promise<boolean> {
  const range = monthRange(month, today);
  const [food, daily] = await Promise.all([remote.food(range.start, range.end), remote.daily(range.start, range.end)]);
  return applyRange(db, owner, range, month, food, daily, now);
}

/**
 * Send what the phone has written, oldest first. Each write is taken off the
 * queue only once the server has it, so a connection lost halfway resumes
 * where it stopped. Sending one twice is harmless: meals carry their own ids
 * and a delete of something already gone does nothing.
 *
 * A `recompute_day` rebuilds that date's `daily_logs` row from the meals the
 * server now holds — not the phone's — because the website may have added
 * one the phone has not pulled yet, and the row has to describe them all.
 */
export async function push(
  db: Db,
  remote: Remote,
  owner: string,
  now: string = new Date().toISOString(),
  /** Told about each write the server refused for good, which is set aside. */
  onRefused?: (op: string, message: string) => void,
): Promise<number> {
  let sent = 0;
  for (const op of await pendingOps(db)) {
    try {
      if (op.op === "add_food" && op.payload) {
        await remote.insertFood(op.payload);
      } else if (op.op === "update_food" && op.payload) {
        await remote.updateFood(op.ref, op.payload);
      } else if (op.op === "save_correction" && op.payload) {
        await remote.saveCorrection(op.payload);
      } else if (op.op === "delete_food") {
        await remote.deleteFood(op.ref);
      } else if (op.op === "recompute_day") {
        const [profile, goals, rows] = await Promise.all([
          readProfile(db),
          readGoals(db),
          remote.food(op.ref, op.ref),
        ]);
        if (!profile) throw new RemoteError("No profile on this phone to work the day out from.", false);
        const targets = targetsForDate(goals, profile, op.ref);
        const rollup = rollUp(rows.map(toFood), targets);
        await remote.upsertDay(dailyColumns(owner, op.ref, targets, rollup, now));
      } else if (op.op === "set_coach" && op.payload) {
        const { coach, coach_generated_at, coach_signature } = op.payload;
        await remote.setCoach(op.ref, { coach, coach_generated_at, coach_signature });
      } else if (op.op === "unlock" && op.payload) {
        await remote.unlock(op.payload);
      } else if (op.op === "upsert_weight" && op.payload) {
        await remote.upsertWeight(op.payload);
      } else if (op.op === "delete_weight") {
        await remote.deleteWeight(op.ref);
      } else if (op.op === "set_weight_coach" && op.payload) {
        await remote.setWeightCoach(op.ref, op.payload.coach);
      } else if (op.op === "patch_profile" && op.payload) {
        await remote.patchProfile(op.payload);
      } else if (op.op === "upsert_goal" && op.payload) {
        await remote.upsertGoal(op.payload);
      } else if (op.op === "save_report" && op.payload) {
        await remote.saveReport(op.payload);
      }
      await ack(db, op.seq);
      sent += 1;
    } catch (e) {
      if (e instanceof RemoteError && e.permanent) {
        await markFailed(db, op.seq, e.message);
        onRefused?.(op.op, e.message);
        continue;
      }
      throw e;
    }
  }
  return sent;
}
