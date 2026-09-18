import { DatabaseSync } from "node:sqlite";

import { serialized, type Db, type Param, type RawDriver } from "@/lib/db/driver";
import { migrate } from "@/lib/db/schema";

/**
 * A real SQLite database for the tests, in memory.
 *
 * Node ships SQLite, so the queries in `db/local.ts` run here against the same
 * engine the phone uses — only the binding differs. `tick` yields between
 * statements so the tests exercise the same interleaving an async native
 * binding allows, rather than a synchronous one that could never interleave.
 */
export async function memoryDb(): Promise<{ db: Db; raw: DatabaseSync }> {
  const raw = new DatabaseSync(":memory:");
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const driver: RawDriver = {
    async exec(sql) {
      await tick();
      raw.exec(sql);
    },
    async run(sql, params: Param[] = []) {
      await tick();
      raw.prepare(sql).run(...params);
    },
    async all<T>(sql: string, params: Param[] = []) {
      await tick();
      return raw.prepare(sql).all(...params) as T[];
    },
  };
  const db = serialized(driver);
  await migrate(db);
  return { db, raw };
}
