import type { Db, RawDriver } from "@/lib/db/driver";
import { DATA_TABLES } from "@/lib/db/schema";
import {
  toDaily,
  toFood,
  toGoal,
  toProfile,
  toWeight,
  type Row,
} from "@/lib/data/rows";
import type { Iso } from "@/lib/date";
import type {
  DailyLog,
  FoodEntry,
  GoalSnapshot,
  Profile,
  WeightLog,
} from "@/lib/schemas";

/**
 * Reading and replacing the phone's copy.
 *
 * Screens only ever read from here, which is what makes them instant: a
 * SQLite query on the device takes a millisecond, where the same question
 * asked of Postgres is a round trip that can take a second on a train.
 *
 * Writing is one operation, `applyPull`, and it replaces rather than merges.
 * The shared database has no `updated_at` on meals, so the phone cannot ask
 * "what changed since last time" — but it can ask for every row in a window
 * of days and make that window match exactly. That catches edits and deletions
 * made on the website for free, which an incremental scheme would have to
 * track separately. It all happens in one transaction: a screen reading at
 * the same moment sees the old window or the new one, never half of each.
 */

export type Window = { start: Iso; end: Iso };

/** Everything one sync brings down, as Postgres rows. */
export type Pull = {
  profile: Row | null;
  goals: Row[];
  weights: Row[];
  /** The days `food` and `daily` cover — and so the days they replace. */
  window: Window;
  food: Row[];
  daily: Row[];
};

type Stored = { row: string };
const parse = (r: Stored): Row => JSON.parse(r.row) as Row;

async function getMeta(db: RawDriver, key: string): Promise<string | null> {
  const rows = await db.all<{ value: string }>(
    "SELECT value FROM meta WHERE key = ?",
    [key],
  );
  return rows[0]?.value ?? null;
}

async function setMeta(db: RawDriver, key: string, value: string): Promise<void> {
  await db.run(
    "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
    [key, value],
  );
}

async function emptyAll(db: RawDriver): Promise<void> {
  for (const table of DATA_TABLES) await db.run(`DELETE FROM ${table}`);
}

/**
 * Make the database this user's. A different account signing in on the same
 * phone must never see the last one's meals, even for a frame, so a change of
 * owner empties everything before the new owner is recorded.
 */
export async function claim(db: Db, userId: string): Promise<void> {
  await db.tx(async (t) => {
    if ((await getMeta(t, "owner")) === userId) return;
    await emptyAll(t);
    await setMeta(t, "owner", userId);
  });
}

/** Signing out takes your data off the phone with you. */
export async function forget(db: Db): Promise<void> {
  await db.tx(emptyAll);
}

/** When the phone last heard from the server; null means it never has. */
export async function syncedAt(db: Db): Promise<string | null> {
  return getMeta(db, "synced_at");
}

/**
 * Make the phone match what the server just said. `owner` is who the pull was
 * made for: if the account changed while it was in flight, the rows belong to
 * someone who is no longer signed in, and are dropped rather than written.
 * Returns whether anything was written.
 */
export async function applyPull(
  db: Db,
  pull: Pull,
  owner: string,
  at: string,
): Promise<boolean> {
  let applied = false;
  await db.tx(async (t) => {
    if ((await getMeta(t, "owner")) !== owner) return;

    await t.run("DELETE FROM profile");
    if (pull.profile) {
      await t.run("INSERT INTO profile (id, row) VALUES (?, ?)", [
        pull.profile.id,
        JSON.stringify(pull.profile),
      ]);
    }

    // Plans and weigh-ins are small and few, so they are always sent whole.
    await t.run("DELETE FROM goal_snapshots");
    for (const g of pull.goals) {
      await t.run(
        "INSERT OR REPLACE INTO goal_snapshots (id, effective_from, row) VALUES (?, ?, ?)",
        [g.id, g.effective_from, JSON.stringify(g)],
      );
    }
    await t.run("DELETE FROM weight_logs");
    for (const w of pull.weights) {
      await t.run(
        "INSERT OR REPLACE INTO weight_logs (id, logged_on, row) VALUES (?, ?, ?)",
        [w.id, w.logged_on, JSON.stringify(w)],
      );
    }

    // Meals and days are replaced inside the window only; older history the
    // phone already holds is left alone.
    const { start, end } = pull.window;
    await t.run("DELETE FROM food_entries WHERE log_date BETWEEN ? AND ?", [start, end]);
    for (const f of pull.food) {
      // OR REPLACE: a meal moved from a day outside the window into it keeps
      // its id, and must not be left behind on its old day.
      await t.run(
        "INSERT OR REPLACE INTO food_entries (id, log_date, created_at, row) VALUES (?, ?, ?, ?)",
        [f.id, f.log_date, f.created_at, JSON.stringify(f)],
      );
    }
    await t.run("DELETE FROM daily_logs WHERE log_date BETWEEN ? AND ?", [start, end]);
    for (const d of pull.daily) {
      await t.run(
        "INSERT OR REPLACE INTO daily_logs (id, log_date, row) VALUES (?, ?, ?)",
        [d.id, d.log_date, JSON.stringify(d)],
      );
    }

    await setMeta(t, "synced_at", at);
    applied = true;
  });
  return applied;
}

export async function readProfile(db: Db): Promise<Profile | null> {
  const rows = await db.all<Stored>("SELECT row FROM profile LIMIT 1");
  return rows[0] ? toProfile(parse(rows[0])) : null;
}

export async function readGoals(db: Db): Promise<GoalSnapshot[]> {
  const rows = await db.all<Stored>(
    "SELECT row FROM goal_snapshots ORDER BY effective_from",
  );
  return rows.map((r) => toGoal(parse(r)));
}

export async function readFood(db: Db, start: Iso, end: Iso): Promise<FoodEntry[]> {
  const rows = await db.all<Stored>(
    "SELECT row FROM food_entries WHERE log_date BETWEEN ? AND ? ORDER BY created_at",
    [start, end],
  );
  return rows.map((r) => toFood(parse(r)));
}

export async function readDaily(db: Db, start: Iso, end: Iso): Promise<DailyLog[]> {
  const rows = await db.all<Stored>(
    "SELECT row FROM daily_logs WHERE log_date BETWEEN ? AND ? ORDER BY log_date",
    [start, end],
  );
  return rows.map((r) => toDaily(parse(r)));
}

export async function readWeights(db: Db): Promise<WeightLog[]> {
  const rows = await db.all<Stored>("SELECT row FROM weight_logs ORDER BY logged_on");
  return rows.map((r) => toWeight(parse(r)));
}
