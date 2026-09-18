import type { Db } from "@/lib/db/driver";
import { applyPull, type Window } from "@/lib/db/local";
import type { Row } from "@/lib/data/rows";
import { addDays, type Iso } from "@/lib/date";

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

/** What the phone needs from the server; `data/api.ts` answers it for real. */
export type Remote = {
  profile(): Promise<Row | null>;
  goals(): Promise<Row[]>;
  weights(): Promise<Row[]>;
  food(start: Iso, end: Iso): Promise<Row[]>;
  daily(start: Iso, end: Iso): Promise<Row[]>;
};

/**
 * How long to wait before trying again after the `attempt`-th failure in a
 * row: 5s, 15s, 45s, then every two minutes. A dropped request on a train
 * should not leave the phone saying "offline" until the app is reopened, and
 * a phone with no signal at all should not spend its battery asking.
 */
export function retryDelayMs(attempt: number): number {
  return Math.min(120_000, 5_000 * 3 ** Math.max(0, attempt - 1));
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
  const [profile, goals, weights, food, daily] = await Promise.all([
    remote.profile(),
    remote.goals(),
    remote.weights(),
    remote.food(window.start, window.end),
    remote.daily(window.start, window.end),
  ]);
  return applyPull(db, { profile, goals, weights, window, food, daily }, owner, now);
}
