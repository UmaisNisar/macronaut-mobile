import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState } from "react-native";

import { useAuth } from "@/lib/auth";
import { remote } from "@/lib/data/api";
import { pull, retryDelayMs } from "@/lib/data/sync";
import type { Db } from "@/lib/db/driver";
import { claim, forget, syncedAt as readSyncedAt } from "@/lib/db/local";
import { openLocalDb } from "@/lib/db/open";
import { todayIso } from "@/lib/date";
import { supabase } from "@/lib/supabase/client";

/**
 * The phone's copy of the account, kept fresh behind the screens.
 *
 * Screens read the local database and render at once; this provider decides
 * when to ask the server for newer rows — as soon as someone is signed in,
 * whenever the app comes back to the foreground, and when a screen is pulled
 * to refresh. A sync that fails leaves everything as it was and flips the
 * status to "offline"; nothing a screen shows ever disappears because the
 * network did.
 *
 * `revision` is how screens hear about new rows: it ticks after each sync that
 * wrote something, and `useLocal` reads again when it does.
 */

export type SyncStatus = "syncing" | "idle" | "offline";

type LocalData = {
  /** Null until the database is open and belongs to the signed-in user. */
  db: Db | null;
  revision: number;
  status: SyncStatus;
  /** When the phone last heard from the server; null if it never has. */
  syncedAt: string | null;
  sync: () => Promise<void>;
};

const Ctx = createContext<LocalData | null>(null);

export function LocalDataProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  // The user, not the session: a token refresh hands over a new session
  // object every hour, and that is no reason to re-sync.
  const userId = session?.user.id ?? null;

  const [opened, setOpened] = useState<Db | null>(null);
  const [claimedFor, setClaimedFor] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [status, setStatus] = useState<SyncStatus>("idle");
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const inflight = useRef<{ user: string; run: Promise<void> } | null>(null);
  const failures = useRef(0);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let live = true;
    openLocalDb().then((db) => {
      if (live) setOpened(db);
    });
    return () => {
      live = false;
    };
  }, []);

  // Only a real sign-out empties the phone — not a dropped connection, which
  // Supabase reports as an error on refresh rather than as SIGNED_OUT.
  useEffect(() => {
    if (!opened) return;
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_OUT") return;
      void forget(opened).then(() => {
        setClaimedFor(null);
        setSyncedAt(null);
        setRevision((r) => r + 1);
      });
    });
    return () => data.subscription.unsubscribe();
  }, [opened]);

  const sync = useCallback(async () => {
    if (!opened || !userId) return;
    // One sync at a time per user; asking again while one runs joins it.
    if (inflight.current?.user === userId) return inflight.current.run;

    const entry = { user: userId, run: Promise.resolve() };
    entry.run = (async () => {
      setStatus("syncing");
      try {
        const wrote = await pull(opened, remote, userId, todayIso());
        if (wrote) {
          setSyncedAt(await readSyncedAt(opened));
          setRevision((r) => r + 1);
        }
        failures.current = 0;
        setStatus("idle");
      } catch {
        setStatus("offline");
        failures.current += 1;
        if (retry.current) clearTimeout(retry.current);
        retry.current = setTimeout(() => {
          retry.current = null;
          void syncRef.current();
        }, retryDelayMs(failures.current));
      } finally {
        if (inflight.current === entry) inflight.current = null;
      }
    })();
    inflight.current = entry;
    return entry.run;
  }, [opened, userId]);
  // The retry timer calls whichever `sync` is current when it fires, so a
  // sign-out or a new account in the meantime is respected.
  const syncRef = useRef(sync);
  useEffect(() => {
    syncRef.current = sync;
  }, [sync]);
  useEffect(
    () => () => {
      if (retry.current) clearTimeout(retry.current);
    },
    [],
  );

  // Someone signs in, or the app opens with a saved session: make the
  // database theirs, show what is already on the phone, then fetch.
  useEffect(() => {
    if (!opened || !userId) {
      setClaimedFor(null);
      return;
    }
    let live = true;
    void (async () => {
      await claim(opened, userId);
      if (!live) return;
      setSyncedAt(await readSyncedAt(opened));
      setClaimedFor(userId);
      setRevision((r) => r + 1);
      void sync();
    })();
    return () => {
      live = false;
    };
  }, [opened, userId, sync]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void sync();
    });
    return () => sub.remove();
  }, [sync]);

  const value: LocalData = {
    db: opened && userId && claimedFor === userId ? opened : null,
    revision,
    status,
    syncedAt,
    sync,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLocalData(): LocalData {
  const value = useContext(Ctx);
  if (!value) throw new Error("useLocalData used outside LocalDataProvider");
  return value;
}

/**
 * Read something from the phone, and read it again whenever a sync brings new
 * rows. `undefined` means not read yet — which, from a local database, lasts
 * about a frame.
 */
export function useLocal<T>(read: (db: Db) => Promise<T>): {
  value: T | undefined;
  error: string | null;
} {
  const { db, revision } = useLocalData();
  const [value, setValue] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  // The read the screen passed on its latest render, without making every
  // render a reason to read again — only a new database or new rows are.
  const readNow = useEffectEvent((db: Db) => read(db));

  useEffect(() => {
    if (!db) {
      setValue(undefined);
      return;
    }
    let live = true;
    readNow(db)
      .then((v) => {
        if (!live) return;
        setValue(v);
        setError(null);
      })
      .catch((e: unknown) => {
        if (live) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      live = false;
    };
  }, [db, revision]);

  return { value, error };
}
