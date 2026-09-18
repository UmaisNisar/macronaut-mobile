/**
 * The smallest surface the local database needs, and the one rule that keeps
 * it consistent.
 *
 * `RawDriver` is three calls any SQLite binding can answer: expo-sqlite on the
 * phone, `node:sqlite` in the tests. Everything above this file is written
 * against it, so the queries that run on a device are the queries the tests
 * run — against real SQLite, not a mock.
 *
 * The rule is that statements run one at a time. A sync replaces a window of
 * rows inside a transaction, and the screen reads while that happens; on a
 * single connection, a read slipping in between the DELETE and the INSERTs
 * would see a day with no meals. So every call waits its turn, and a
 * transaction holds the turn until it commits. Inside the transaction the task
 * is handed the raw driver, which is what lets it keep issuing statements
 * without queueing behind itself.
 */

export type Param = string | number | null;

export type RawDriver = {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: Param[]): Promise<void>;
  all<T>(sql: string, params?: Param[]): Promise<T[]>;
};

export type Db = RawDriver & {
  tx(task: (db: RawDriver) => Promise<void>): Promise<void>;
};

export function serialized(raw: RawDriver): Db {
  let tail: Promise<unknown> = Promise.resolve();

  function turn<T>(task: () => Promise<T>): Promise<T> {
    const next = tail.then(task, task);
    tail = next.catch(() => undefined);
    return next;
  }

  return {
    exec: (sql) => turn(() => raw.exec(sql)),
    run: (sql, params = []) => turn(() => raw.run(sql, params)),
    all: <T>(sql: string, params: Param[] = []) => turn(() => raw.all<T>(sql, params)),
    tx: (task) =>
      turn(async () => {
        await raw.exec("BEGIN");
        try {
          await task(raw);
          await raw.exec("COMMIT");
        } catch (e) {
          await raw.exec("ROLLBACK");
          throw e;
        }
      }),
  };
}
