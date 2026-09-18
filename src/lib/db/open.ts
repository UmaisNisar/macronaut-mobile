import { openDatabaseAsync } from "expo-sqlite";

import { serialized, type Db } from "@/lib/db/driver";
import { migrate } from "@/lib/db/schema";

/**
 * The database file on this phone, opened once for the life of the app.
 *
 * Kept as a promise rather than a handle so that every caller — including a
 * screen mounting twice in development — shares the one connection, and the
 * one queue in `serialized` that keeps a sync and a read from interleaving.
 */

let opening: Promise<Db> | null = null;

export function openLocalDb(): Promise<Db> {
  opening ??= (async () => {
    const native = await openDatabaseAsync("macronaut.db");
    const db = serialized({
      exec: (sql) => native.execAsync(sql),
      run: async (sql, params = []) => {
        await native.runAsync(sql, params);
      },
      all: (sql, params = []) => native.getAllAsync(sql, params),
    });
    await migrate(db);
    return db;
  })().catch((e) => {
    // Let the next caller try again rather than inherit a failure forever.
    opening = null;
    throw e;
  });
  return opening;
}
