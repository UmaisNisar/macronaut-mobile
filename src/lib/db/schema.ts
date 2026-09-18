import type { Db } from "@/lib/db/driver";

/**
 * The phone's copy of the account.
 *
 * Each table keeps the server's row exactly as Postgres sent it, as JSON,
 * beside the few columns the app queries by. That is deliberate: the mappers
 * in `data/rows.ts` stay the only place that decides what a row means, and
 * they run on the way out of this database just as they run on the way out of
 * the network. A column the website adds tomorrow arrives here untouched,
 * rather than being dropped by a schema that did not know about it.
 *
 * There is no user id column. The database belongs to whoever is signed in —
 * `meta.owner` records who — and is emptied when that changes.
 *
 * Versions only ever append. A phone opening the app after an update runs
 * whatever it has not run yet, recorded in SQLite's own `user_version`.
 */

const MIGRATIONS: string[] = [
  `
  CREATE TABLE profile (
    id   TEXT PRIMARY KEY,
    row  TEXT NOT NULL
  );
  CREATE TABLE goal_snapshots (
    id              TEXT PRIMARY KEY,
    effective_from  TEXT NOT NULL,
    row             TEXT NOT NULL
  );
  CREATE TABLE food_entries (
    id          TEXT PRIMARY KEY,
    log_date    TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    row         TEXT NOT NULL
  );
  CREATE INDEX food_entries_by_day ON food_entries (log_date, created_at);
  CREATE TABLE daily_logs (
    id        TEXT PRIMARY KEY,
    log_date  TEXT NOT NULL UNIQUE,
    row       TEXT NOT NULL
  );
  CREATE TABLE weight_logs (
    id         TEXT PRIMARY KEY,
    logged_on  TEXT NOT NULL UNIQUE,
    row        TEXT NOT NULL
  );
  CREATE TABLE meta (
    key    TEXT PRIMARY KEY,
    value  TEXT NOT NULL
  );
  `,
  // 2: writes waiting for the server. Each is applied to the tables above the
  // moment it is made, and kept here, in order, until the server has it.
  `
  CREATE TABLE outbox (
    seq         INTEGER PRIMARY KEY AUTOINCREMENT,
    op          TEXT NOT NULL,
    ref         TEXT NOT NULL,
    payload     TEXT,
    created_at  TEXT NOT NULL,
    error       TEXT
  );
  CREATE INDEX outbox_by_ref ON outbox (ref);
  `,
  // 3: badges earned, as the server's achievements rows.
  `
  CREATE TABLE achievements (
    key          TEXT PRIMARY KEY,
    unlocked_on  TEXT NOT NULL,
    row          TEXT NOT NULL
  );
  `,
  // 4: Momo's period reviews, one per period, as the server's ai_reports rows.
  `
  CREATE TABLE ai_reports (
    period     TEXT PRIMARY KEY,
    signature  TEXT NOT NULL,
    row        TEXT NOT NULL
  );
  `,
  // 5: photos taken with no signal, waiting to be read. Not rows the server
  // knows about: once one is read, its meals are logged like any other and
  // the photo goes. `error` is set when it was read and could not be used.
  `
  CREATE TABLE photo_queue (
    id          TEXT PRIMARY KEY,
    log_date    TEXT NOT NULL,
    note        TEXT,
    image       TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    error       TEXT
  );
  `,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

/** Every table that holds account data — what a sign-out empties. */
export const DATA_TABLES = [
  "profile",
  "goal_snapshots",
  "food_entries",
  "daily_logs",
  "weight_logs",
  "achievements",
  "ai_reports",
  "meta",
  "outbox",
  "photo_queue",
] as const;

export async function migrate(db: Db): Promise<void> {
  const [{ user_version: current }] = await db.all<{ user_version: number }>(
    "PRAGMA user_version",
  );
  for (let v = current; v < MIGRATIONS.length; v += 1) {
    await db.tx(async (t) => {
      await t.exec(MIGRATIONS[v]);
      // PRAGMA takes no bound parameters; `v` is our own integer.
      await t.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}
