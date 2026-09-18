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
import { addDays, type Iso } from "@/lib/date";
import { dailyColumns, rollUp, targetsForDate } from "@/lib/rollup";
import type {
  AiCoachNote,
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
  achievements: Row[];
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

    await t.run("DELETE FROM achievements");
    for (const a of pull.achievements) {
      await t.run("INSERT OR REPLACE INTO achievements (key, unlocked_on, row) VALUES (?, ?, ?)", [
        a.key,
        a.unlocked_on,
        JSON.stringify(a),
      ]);
    }

    // Meals and days are replaced inside the window only; older history the
    // phone already holds is left alone.
    await replaceRange(t, pull.window, pull.food, pull.daily);
    // A phone that has not synced for longer than the window has a hole
    // between its old copy and this one, so what it held before no longer
    // counts as complete.
    const lastEnd = await getMeta(t, "window_end");
    if (lastEnd && lastEnd < addDays(pull.window.start, -1)) {
      await setMeta(t, "covered_from", pull.window.start);
    }
    await setMeta(t, "window_end", pull.window.end);
    await widenCoverage(t, pull.window);

    // Anything written on the phone that the server has not got yet goes back
    // on top — otherwise a meal logged while this pull was in flight would be
    // replaced by the server's older picture of the day.
    await reapplyPending(t, at);

    await setMeta(t, "synced_at", at);
    applied = true;
  });
  return applied;
}

/** Make a run of days match the server's meals and rollups for them exactly. */
async function replaceRange(t: RawDriver, { start, end }: Window, food: Row[], daily: Row[]): Promise<void> {
  await t.run("DELETE FROM food_entries WHERE log_date BETWEEN ? AND ?", [start, end]);
  for (const f of food) {
    // OR REPLACE: a meal moved from a day outside the range into it keeps
    // its id, and must not be left behind on its old day.
    await t.run("INSERT OR REPLACE INTO food_entries (id, log_date, created_at, row) VALUES (?, ?, ?, ?)", [
      f.id,
      f.log_date,
      f.created_at,
      JSON.stringify(f),
    ]);
  }
  await t.run("DELETE FROM daily_logs WHERE log_date BETWEEN ? AND ?", [start, end]);
  for (const d of daily) {
    await t.run("INSERT OR REPLACE INTO daily_logs (id, log_date, row) VALUES (?, ?, ?)", [
      d.id,
      d.log_date,
      JSON.stringify(d),
    ]);
  }
}

/**
 * The phone holds every day from `covered_from` up to today: the sync window,
 * and anything older it has kept since, for as long as syncs have followed
 * one another with no gap.
 */
async function widenCoverage(t: RawDriver, range: Window): Promise<void> {
  const from = await getMeta(t, "covered_from");
  if (!from || range.start < from) await setMeta(t, "covered_from", range.start);
}

const monthKey = (iso: Iso) => iso.slice(0, 7);

/**
 * What the phone can show without asking: every day from `from` on, and
 * whole months fetched on their own when someone opened them.
 */
export type Coverage = { from: Iso | null; months: Set<string> };

export async function readCoverage(db: Db): Promise<Coverage> {
  const [from, months] = await Promise.all([getMeta(db, "covered_from"), getMeta(db, "fetched_months")]);
  return { from, months: new Set(months ? (JSON.parse(months) as string[]) : []) };
}

export function isCovered(c: Coverage, iso: Iso): boolean {
  return (c.from !== null && iso >= c.from) || c.months.has(monthKey(iso));
}

/**
 * A month older than the sync window, fetched when someone opens it — with a
 * week either side, as the calendar shows them. Replaced exactly like a
 * pull's window, and remembered, so the next visit is instant.
 */
export async function applyRange(
  db: Db,
  owner: string,
  range: Window,
  month: Iso,
  food: Row[],
  daily: Row[],
  at: string,
): Promise<boolean> {
  let applied = false;
  await db.tx(async (t) => {
    if ((await getMeta(t, "owner")) !== owner) return;
    await replaceRange(t, range, food, daily);
    const held = await getMeta(t, "fetched_months");
    const months = new Set(held ? (JSON.parse(held) as string[]) : []);
    months.add(monthKey(month));
    await setMeta(t, "fetched_months", JSON.stringify([...months].sort()));
    await reapplyPending(t, at);
    applied = true;
  });
  return applied;
}

/** Meals whose name contains `term`, newest first — the website's search, over the phone's copy. */
export async function searchFood(db: Db, term: string, limit: number): Promise<FoodEntry[]> {
  const safe = term.replace(/[%_\\]/g, (c) => `\\${c}`);
  const rows = await db.all<Stored>(
    "SELECT row FROM food_entries WHERE json_extract(row, '$.name') LIKE ? ESCAPE '\\' ORDER BY log_date DESC, created_at DESC LIMIT ?",
    [`%${safe}%`, limit],
  );
  return rows.map((r) => toFood(parse(r)));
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

export type Unlocked = { key: string; unlockedOn: Iso };

export async function readAchievements(db: Db): Promise<Unlocked[]> {
  const rows = await db.all<{ key: string; unlocked_on: string }>(
    "SELECT key, unlocked_on FROM achievements ORDER BY unlocked_on, key",
  );
  return rows.map((r) => ({ key: r.key, unlockedOn: r.unlocked_on }));
}

/* ------------------------------------------------------------------ */
/* Writes, and the queue that carries them to the server              */
/* ------------------------------------------------------------------ */

/**
 * A write the server has not confirmed. `add_food` carries the whole row;
 * `delete_food` names the meal; `recompute_day` asks for that date's
 * `daily_logs` row to be rebuilt once the meals ahead of it have landed;
 * `set_coach` puts a coach note on a day; `unlock` records a badge.
 * An `error` means the server refused it outright — retrying would only be
 * refused again — so it waits for the person rather than blocking the rest.
 */
export type OutboxOp = {
  seq: number;
  op: "add_food" | "delete_food" | "recompute_day" | "set_coach" | "unlock";
  ref: string;
  payload: Row | null;
  error: string | null;
};

type StoredOp = Omit<OutboxOp, "payload"> & { payload: string | null };
const toOp = (r: StoredOp): OutboxOp => ({
  ...r,
  payload: r.payload ? (JSON.parse(r.payload) as Row) : null,
});

async function enqueue(t: RawDriver, op: OutboxOp["op"], ref: string, payload: Row | null, at: string) {
  await t.run("INSERT INTO outbox (op, ref, payload, created_at) VALUES (?, ?, ?, ?)", [
    op,
    ref,
    payload ? JSON.stringify(payload) : null,
    at,
  ]);
}

/** One rebuild per date, and always after the meals queued before it. */
async function enqueueRecompute(t: RawDriver, date: Iso, at: string) {
  await t.run("DELETE FROM outbox WHERE op = 'recompute_day' AND ref = ? AND error IS NULL", [date]);
  await enqueue(t, "recompute_day", date, null, at);
}

/**
 * Rebuild the phone's own `daily_logs` row for a date from the meals it
 * holds, with the website's arithmetic, keeping any coach note already there.
 */
async function recomputeLocalDay(t: RawDriver, date: Iso, at: string): Promise<void> {
  const owner = await getMeta(t, "owner");
  const [profileRow] = await t.all<Stored>("SELECT row FROM profile LIMIT 1");
  if (!owner || !profileRow) return;
  const goals = (await t.all<Stored>("SELECT row FROM goal_snapshots ORDER BY effective_from")).map((r) =>
    toGoal(parse(r)),
  );
  const entries = (
    await t.all<Stored>("SELECT row FROM food_entries WHERE log_date = ? ORDER BY created_at", [date])
  ).map((r) => toFood(parse(r)));
  const targets = targetsForDate(goals, toProfile(parse(profileRow)), date);
  const [existing] = await t.all<Stored>("SELECT row FROM daily_logs WHERE log_date = ?", [date]);
  const before = existing ? parse(existing) : null;
  const row: Row = {
    id: before?.id ?? `local-${date}`,
    ...dailyColumns(owner, date, targets, rollUp(entries, targets), at),
    coach: before?.coach ?? null,
    coach_generated_at: before?.coach_generated_at ?? null,
    coach_signature: before?.coach_signature ?? null,
  };
  await t.run("INSERT OR REPLACE INTO daily_logs (id, log_date, row) VALUES (?, ?, ?)", [
    row.id,
    date,
    JSON.stringify(row),
  ]);
}

async function reapplyPending(t: RawDriver, at: string): Promise<void> {
  const ops = (await t.all<StoredOp>("SELECT * FROM outbox ORDER BY seq")).map(toOp);
  const dates = new Set<Iso>();
  for (const o of ops) {
    if (o.op === "add_food" && o.payload) {
      await t.run(
        "INSERT OR REPLACE INTO food_entries (id, log_date, created_at, row) VALUES (?, ?, ?, ?)",
        [o.payload.id, o.payload.log_date, o.payload.created_at, JSON.stringify(o.payload)],
      );
      dates.add(o.payload.log_date);
    } else if (o.op === "delete_food") {
      await t.run("DELETE FROM food_entries WHERE id = ?", [o.ref]);
      if (o.payload?.log_date) dates.add(o.payload.log_date);
    }
  }
  for (const d of dates) await recomputeLocalDay(t, d, at);
  // After the rebuilds, which keep whatever note the server had: the phone's
  // newer note goes back on top, and badges the server has not recorded yet.
  for (const o of ops) {
    if (o.op === "set_coach" && o.payload) await putCoach(t, o.payload);
    else if (o.op === "unlock" && o.payload) await putAchievement(t, o.payload);
  }
}

type CoachColumns = { log_date: Iso; coach: AiCoachNote; coach_generated_at: string; coach_signature: string };

async function putCoach(t: RawDriver, c: Row): Promise<void> {
  const [existing] = await t.all<Stored>("SELECT row FROM daily_logs WHERE log_date = ?", [c.log_date]);
  if (!existing) return;
  const row = {
    ...parse(existing),
    coach: c.coach,
    coach_generated_at: c.coach_generated_at,
    coach_signature: c.coach_signature,
  };
  await t.run("UPDATE daily_logs SET row = ? WHERE log_date = ?", [JSON.stringify(row), c.log_date]);
}

async function putAchievement(t: RawDriver, a: Row): Promise<void> {
  await t.run("INSERT OR IGNORE INTO achievements (key, unlocked_on, row) VALUES (?, ?, ?)", [
    a.key,
    a.unlocked_on,
    JSON.stringify(a),
  ]);
}

/**
 * Keep a coach note on a day: on the phone at once, and queued. Only the
 * newest note for a date is worth sending, so an older unsent one is dropped.
 */
export async function saveCoach(
  db: Db,
  date: Iso,
  note: AiCoachNote,
  signature: string,
  at: string,
): Promise<void> {
  const columns: CoachColumns = { log_date: date, coach: note, coach_generated_at: at, coach_signature: signature };
  await db.tx(async (t) => {
    // A day with meals but no row yet (meals written by something that did
    // not roll the day up) gets one, here and on the server, ahead of the note.
    const [existing] = await t.all<{ id: string }>("SELECT id FROM daily_logs WHERE log_date = ?", [date]);
    if (!existing) {
      await recomputeLocalDay(t, date, at);
      await enqueueRecompute(t, date, at);
    }
    await putCoach(t, columns);
    await t.run("DELETE FROM outbox WHERE op = 'set_coach' AND ref = ? AND error IS NULL", [date]);
    await enqueue(t, "set_coach", date, columns, at);
  });
}

/** Record badges newly earned; ones already held are left as they are. */
export async function unlockAchievements(
  db: Db,
  owner: string,
  keys: string[],
  on: Iso,
  at: string,
): Promise<void> {
  if (!keys.length) return;
  await db.tx(async (t) => {
    for (const key of keys) {
      const row = { user_id: owner, key, unlocked_on: on };
      await putAchievement(t, row);
      await enqueue(t, "unlock", key, row, at);
    }
  });
}

/** Log meals: on the phone at once, and queued for the server. */
export async function logFoods(db: Db, rows: Row[], at: string): Promise<void> {
  if (!rows.length) return;
  await db.tx(async (t) => {
    const dates = new Set<Iso>();
    for (const row of rows) {
      await t.run("INSERT INTO food_entries (id, log_date, created_at, row) VALUES (?, ?, ?, ?)", [
        row.id,
        row.log_date,
        row.created_at,
        JSON.stringify(row),
      ]);
      await enqueue(t, "add_food", row.id, row, at);
      dates.add(row.log_date);
    }
    for (const d of dates) {
      await enqueueRecompute(t, d, at);
      await recomputeLocalDay(t, d, at);
    }
  });
}

/**
 * Remove a meal. Always queued, even when the meal itself has not reached
 * the server yet: the add might be on its way up at this very moment, and a
 * delete of something that is not there costs nothing.
 */
export async function deleteFood(db: Db, id: string, date: Iso, at: string): Promise<void> {
  await db.tx(async (t) => {
    await t.run("DELETE FROM food_entries WHERE id = ?", [id]);
    await enqueue(t, "delete_food", id, { id, log_date: date }, at);
    await enqueueRecompute(t, date, at);
    await recomputeLocalDay(t, date, at);
  });
}

/** Writes still to send, oldest first, leaving out any the server refused. */
export async function pendingOps(db: Db): Promise<OutboxOp[]> {
  return (await db.all<StoredOp>("SELECT * FROM outbox WHERE error IS NULL ORDER BY seq")).map(toOp);
}

/** The server has it. */
export async function ack(db: Db, seq: number): Promise<void> {
  await db.run("DELETE FROM outbox WHERE seq = ?", [seq]);
}

/** The server refused it for good; keep it, marked, for the person to see. */
export async function markFailed(db: Db, seq: number, error: string): Promise<void> {
  await db.run("UPDATE outbox SET error = ? WHERE seq = ?", [error.slice(0, 300), seq]);
}

/**
 * Give up on writes the server refused: the meals they would have added come
 * off the phone too, so what it shows is what the server has.
 */
export async function discardFailed(db: Db, at: string): Promise<void> {
  await db.tx(async (t) => {
    const failed = (await t.all<StoredOp>("SELECT * FROM outbox WHERE error IS NOT NULL")).map(toOp);
    const dates = new Set<Iso>();
    for (const o of failed) {
      if (o.op === "add_food" && o.payload) {
        await t.run("DELETE FROM food_entries WHERE id = ?", [o.ref]);
        dates.add(o.payload.log_date);
      }
    }
    await t.run("DELETE FROM outbox WHERE error IS NOT NULL");
    for (const d of dates) await recomputeLocalDay(t, d, at);
  });
}

export type OutboxState = {
  /** Meals on this phone the server has not confirmed yet. */
  unsynced: Set<string>;
  /** Meals the server refused, with its reason. */
  refused: Map<string, string>;
  /** Everything still waiting, of any kind. */
  waiting: number;
  /** Of those, the ones a person made: meals added or removed. Notes and badges are made again. */
  changes: number;
};

export async function outboxState(db: Db): Promise<OutboxState> {
  const ops = (await db.all<StoredOp>("SELECT * FROM outbox ORDER BY seq")).map(toOp);
  const unsynced = new Set<string>();
  const refused = new Map<string, string>();
  for (const o of ops) {
    if (o.op !== "add_food") continue;
    if (o.error) refused.set(o.ref, o.error);
    else unsynced.add(o.ref);
  }
  const live = ops.filter((o) => !o.error);
  return {
    unsynced,
    refused,
    waiting: live.length,
    changes: live.filter((o) => o.op === "add_food" || o.op === "delete_food").length,
  };
}
