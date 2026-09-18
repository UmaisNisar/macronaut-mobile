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
import { randomUUID } from "expo-crypto";

import { useAuth } from "@/lib/auth";
import { remote } from "@/lib/data/api";
import { fetchMonth, pull, push, retryDelayMs } from "@/lib/data/sync";
import type { Db } from "@/lib/db/driver";
import {
  claim,
  deleteFood,
  deleteWeight,
  logWeight as logWeightLocally,
  discardFailed,
  forget,
  logFoods,
  readAchievements,
  readDaily,
  readProfile,
  readWeights,
  saveCoach,
  savePlan as savePlanLocally,
  saveReport,
  type PlanChange,
  saveWeightCoach,
  searchFood,
  syncedAt as readSyncedAt,
  unlockAchievements,
} from "@/lib/db/local";
import { ACHIEVEMENT_BY_KEY } from "@/lib/achievements";
import { earnedFrom } from "@/lib/badges";
import { dailyTemplate, reportTemplate, weightTemplate, type DailyCoachContext, type ReportContext } from "@/lib/coach-template";
import { weightCoachContext } from "@/lib/coach";
import type { AiWeightNote } from "@/lib/schemas";
import { addDays } from "@/lib/date";
import { entriesFromPhoto, entriesFromReading, repeatEntry, type Logged, type MealReading } from "@/lib/logging";
import { accountCall, readMeal, writeCoach, writeReport, writeWeightCoach, type KeyStatus } from "@/lib/data/reader";
import { toFood } from "@/lib/data/rows";
import type { FoodEntry, OnboardingInput } from "@/lib/schemas";
import { onboardingProblem, setUpAccount } from "@/lib/onboarding";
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
 * wrote something, and after every write made on the phone, and `useLocal`
 * reads again when it does.
 *
 * Writes go to the phone first and show at once; a sync is started straight
 * after to carry them up, and if there is no signal they wait in the queue
 * for the next one.
 *
 * A typed meal is read by the model first when there is signal — the
 * read-meal function, which holds the Gemini keys — and by the phone's own
 * food table when there is not. Either way it is saved on the phone and sent
 * up like everything else.
 */

export type SyncStatus = "syncing" | "idle" | "offline";

export type Badge = { key: string; name: string; emoji: string };

/** What was logged, anything worth saying about how it was read, and badges it earned. */
export type LogResult = { added: FoodEntry[]; notice: string | null; unlocked: Badge[] } | { error: string };

type LocalData = {
  /** Null until the database is open and belongs to the signed-in user. */
  db: Db | null;
  revision: number;
  status: SyncStatus;
  /** When the phone last heard from the server; null if it never has. */
  syncedAt: string | null;
  sync: () => Promise<void>;
  /** Log what was typed: the meals now on the phone, or why there are none. */
  logText: (text: string, date: string) => Promise<LogResult>;
  /** Log a photographed meal. Needs signal: there is no offline guess at pixels. */
  logPhoto: (imageBase64: string, note: string | undefined, date: string) => Promise<LogResult>;
  logAgain: (entry: FoodEntry, date: string) => Promise<Badge[]>;
  /**
   * Write today's coach note and keep it on the day. Null when there is a
   * note (or the template, if the model had nothing); a message when the
   * allowance is spent or the note could not be fetched.
   */
  askCoach: (context: DailyCoachContext, signature: string, date: string) => Promise<string | null>;
  remove: (entry: FoodEntry) => Promise<void>;
  /** Drop the writes the server refused, and the meals they carried. */
  discardRefused: () => Promise<void>;
  /**
   * Bring an older month onto the phone (the Journal opening one from before
   * the sync window). Resolves false when there was no signal to do it.
   */
  openMonth: (month: string) => Promise<boolean>;
  /** Meals by name: the server's whole history when there is signal, the phone's copy when not. */
  searchMeals: (term: string) => Promise<FoodEntry[]>;
  /** A weigh-in: the reading before it, and any badges it earned. */
  logWeight: (kg: number, date: string, note: string | null) => Promise<{ previousKg: number | null; unlocked: Badge[] }>;
  /** Momo's reaction to a weigh-in, kept with it; the template when the model has nothing. */
  askWeightCoach: (date: string) => Promise<AiWeightNote | null>;
  removeWeight: (date: string) => Promise<void>;
  /**
   * Write the review for a period and keep it. Null when there is one;
   * a message when the allowance is spent or there is no signal.
   */
  writeRecap: (input: { context: ReportContext; signature: string; periodStart: string; today: string }) => Promise<string | null>;
  /** A new plan from today. Null when saved, or why not. */
  savePlan: (change: PlanChange) => Promise<string | null>;
  /** The Gemini key: which one serves the account, adding one, removing it. */
  keyStatus: () => Promise<KeyStatus | string>;
  saveKey: (key: string) => Promise<KeyStatus | string>;
  removeKey: () => Promise<KeyStatus | string>;
  /** Start over (the data goes, the sign-in stays) or leave. Null when done, or why not. */
  resetAccount: () => Promise<string | null>;
  deleteAccount: () => Promise<string | null>;
  /**
   * Set a new account up — its profile, first plan and first weigh-in — and
   * bring them onto the phone. Needs signal. Null when done, or why not.
   */
  setUp: (data: OnboardingInput) => Promise<string | null>;
};

const Ctx = createContext<LocalData | null>(null);

const NOT_READY = "Still opening your data — try again in a moment.";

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
  const inflight = useRef<{ user: string; run: Promise<void>; again: boolean } | null>(null);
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
    // One sync at a time per user. Asking again while one runs cannot simply
    // join it: that run read the queue when it started, and a meal logged
    // since would sit unsent until something else woke the sync. So it books
    // one more run, which starts the moment this one finishes.
    if (inflight.current?.user === userId) {
      inflight.current.again = true;
      return inflight.current.run;
    }

    const entry = { user: userId, run: Promise.resolve(), again: false };
    entry.run = (async () => {
      setStatus("syncing");
      try {
        // Up before down: the phone's own writes reach the server first, so
        // the pull that follows already includes them.
        await push(opened, remote, userId);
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
      // Only after a success: after a failure the retry timer is already
      // booked, and going again at once would just fail again.
      if (entry.again && failures.current === 0) void syncRef.current();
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

  const ready = opened && userId && claimedFor === userId ? opened : null;

  /** Every write: on the phone, on screen, then on its way up. */
  const afterWrite = useCallback(() => {
    setRevision((r) => r + 1);
    void sync();
  }, [sync]);

  /**
   * Badges the record now earns and the phone has not recorded — the
   * website's refreshAchievements, run after every log as it is there.
   */
  const refreshBadges = useCallback(async (): Promise<Badge[]> => {
    if (!ready || !userId) return [];
    const today = todayIso();
    const [profile, days, weights, held] = await Promise.all([
      readProfile(ready),
      readDaily(ready, addDays(today, -365), today),
      readWeights(ready),
      readAchievements(ready),
    ]);
    if (!profile) return [];
    const have = new Set(held.map((a) => a.key));
    const fresh = earnedFrom({ days, weights, profile, today }).filter((k) => !have.has(k));
    await unlockAchievements(ready, userId, fresh, today, new Date().toISOString());
    return fresh.flatMap((key) => {
      const def = ACHIEVEMENT_BY_KEY.get(key);
      return def ? [{ key, name: def.name, emoji: def.emoji }] : [];
    });
  }, [ready, userId]);

  /** Save what a reading produced, or pass on why nothing was. */
  const save = useCallback(
    async (logged: Logged, now: string): Promise<LogResult> => {
      if ("error" in logged) return logged;
      if (!ready) return { error: NOT_READY };
      await logFoods(ready, logged.rows, now);
      const unlocked = await refreshBadges();
      afterWrite();
      return { added: logged.rows.map(toFood), notice: logged.notice, unlocked };
    },
    [ready, afterWrite, refreshBadges],
  );

  const logText = useCallback(
    async (text: string, date: string): Promise<LogResult> => {
      if (!ready || !userId) return { error: NOT_READY };
      // Known to be offline: guess at once rather than wait out a timeout.
      const reading: MealReading | { error: string } =
        status === "offline" ? { unreachable: true } : await readMeal({ kind: "text", text, today: todayIso() });
      if ("error" in reading) return reading;
      const now = new Date().toISOString();
      return save(entriesFromReading(text, reading, { owner: userId, date, now, newId: randomUUID }), now);
    },
    [ready, userId, status, save],
  );

  const logPhoto = useCallback(
    async (imageBase64: string, note: string | undefined, date: string): Promise<LogResult> => {
      if (!ready || !userId) return { error: NOT_READY };
      const reading = await readMeal({ kind: "photo", imageBase64, mimeType: "image/jpeg", note, today: todayIso() });
      if ("error" in reading) return reading;
      const now = new Date().toISOString();
      return save(entriesFromPhoto(reading, note, { owner: userId, date, now, newId: randomUUID }), now);
    },
    [ready, userId, save],
  );

  const logAgain = useCallback(
    async (entry: FoodEntry, date: string): Promise<Badge[]> => {
      if (!ready || !userId) return [];
      const now = new Date().toISOString();
      await logFoods(ready, [repeatEntry(entry, { owner: userId, date, now, newId: randomUUID })], now);
      const unlocked = await refreshBadges();
      afterWrite();
      return unlocked;
    },
    [ready, userId, afterWrite, refreshBadges],
  );

  const askCoach = useCallback(
    async (context: DailyCoachContext, signature: string, date: string): Promise<string | null> => {
      if (!ready) return NOT_READY;
      const reply = await writeCoach(context, todayIso());
      if ("error" in reply) return reply.error;
      if ("unreachable" in reply) return "Momo couldn\u2019t reach the AI just now.";
      if (!reply.ok && !reply.fallback) return reply.message;
      // No key, or no answer: the website keeps its template note, so does this.
      const note = reply.ok ? reply.note : dailyTemplate(context);
      await saveCoach(ready, date, note, signature, new Date().toISOString());
      afterWrite();
      return null;
    },
    [ready, afterWrite],
  );

  const remove = useCallback(
    async (entry: FoodEntry) => {
      if (!ready) return;
      await deleteFood(ready, entry.id, entry.logDate, new Date().toISOString());
      afterWrite();
    },
    [ready, afterWrite],
  );

  const openMonth = useCallback(
    async (month: string): Promise<boolean> => {
      if (!ready || !userId) return false;
      try {
        if (await fetchMonth(ready, remote, userId, month, todayIso())) setRevision((r) => r + 1);
        return true;
      } catch {
        return false;
      }
    },
    [ready, userId],
  );

  const searchMeals = useCallback(
    async (term: string): Promise<FoodEntry[]> => {
      if (!ready) return [];
      const local = await searchFood(ready, term, 25);
      if (status === "offline") return local;
      try {
        // The server holds months the phone never fetched; the phone holds
        // meals not sent yet. Both, newest first, each meal once.
        const found = (await remote.searchFood(term, 25)).map(toFood);
        const seen = new Set(found.map((f) => f.id));
        return [...found, ...local.filter((f) => !seen.has(f.id))]
          .sort((a, b) => b.logDate.localeCompare(a.logDate) || b.createdAt.localeCompare(a.createdAt))
          .slice(0, 25);
      } catch {
        return local;
      }
    },
    [ready, status],
  );

  const logWeight = useCallback(
    async (kg: number, date: string, note: string | null) => {
      if (!ready || !userId) return { previousKg: null, unlocked: [] };
      const at = new Date().toISOString();
      const { previousKg } = await logWeightLocally(ready, { owner: userId, date, kg, note, today: todayIso(), at });
      const unlocked = await refreshBadges();
      afterWrite();
      return { previousKg, unlocked };
    },
    [ready, userId, afterWrite, refreshBadges],
  );

  const askWeightCoach = useCallback(
    async (date: string): Promise<AiWeightNote | null> => {
      if (!ready) return null;
      const today = todayIso();
      const [profile, weights] = await Promise.all([readProfile(ready), readWeights(ready)]);
      if (!profile) return null;
      const context = weightCoachContext({ date, today, weights, profile });
      if (!context) return null;
      const reply = status === "offline" ? ({ unreachable: true } as const) : await writeWeightCoach(context, today);
      // Over the allowance, or no answer at all: nothing to keep.
      if ("error" in reply || (!("unreachable" in reply) && !reply.ok && !reply.fallback)) return null;
      const note = "unreachable" in reply ? weightTemplate(context) : reply.ok ? reply.note : weightTemplate(context);
      // With no signal the template is shown, not kept, so a real note can follow.
      if (!("unreachable" in reply)) {
        await saveWeightCoach(ready, date, note, new Date().toISOString());
        afterWrite();
      }
      return note;
    },
    [ready, status, afterWrite],
  );

  const writeRecap = useCallback(
    async (input: { context: ReportContext; signature: string; periodStart: string; today: string }): Promise<string | null> => {
      if (!ready || !userId) return NOT_READY;
      const reply = await writeReport(input.context, input.today);
      if ("error" in reply) return reply.error;
      if ("unreachable" in reply) return "Momo couldn’t reach the AI just now. Try again once you’re back online.";
      if (!reply.ok && !reply.fallback) return reply.message;
      // No key, or no answer: the website keeps its template review, so does this.
      const report = reply.ok ? reply.note : reportTemplate(input.context);
      await saveReport(
        ready,
        {
          owner: userId,
          period: input.context.period,
          periodStart: input.periodStart,
          periodEnd: input.today,
          signature: input.signature,
          report,
        },
        new Date().toISOString(),
      );
      afterWrite();
      return null;
    },
    [ready, userId, afterWrite],
  );

  const savePlan = useCallback(
    async (change: PlanChange): Promise<string | null> => {
      if (!ready || !userId) return NOT_READY;
      const problem = await savePlanLocally(ready, userId, change, todayIso(), new Date().toISOString());
      if (!problem) afterWrite();
      return problem;
    },
    [ready, userId, afterWrite],
  );

  const keyCall = useCallback(async (body: Parameters<typeof accountCall>[0]): Promise<KeyStatus | string> => {
    const reply = await accountCall(body);
    if (!reply.ok) return reply.message;
    return reply.status ?? "That answer could not be read.";
  }, []);
  const keyStatus = useCallback(() => keyCall({ action: "status" }), [keyCall]);
  const saveKey = useCallback((key: string) => keyCall({ action: "save-key", key, today: todayIso() }), [keyCall]);
  const removeKey = useCallback(() => keyCall({ action: "remove-key" }), [keyCall]);

  const resetAccount = useCallback(async (): Promise<string | null> => {
    if (!ready || !userId) return NOT_READY;
    const reply = await accountCall({ action: "reset" });
    if (!reply.ok) return reply.message;
    // The server has nothing now; neither should the phone, down to its queue.
    await forget(ready);
    await claim(ready, userId);
    setRevision((r) => r + 1);
    void sync();
    return null;
  }, [ready, userId, sync]);

  const deleteAccount = useCallback(async (): Promise<string | null> => {
    const reply = await accountCall({ action: "delete" });
    if (!reply.ok) return reply.message;
    // Signing out empties the phone (see SIGNED_OUT above).
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    return null;
  }, []);

  const setUp = useCallback(
    async (data: OnboardingInput): Promise<string | null> => {
      if (!ready || !userId) return NOT_READY;
      const problem = onboardingProblem(data);
      if (problem) return problem;
      try {
        await setUpAccount(remote, {
          data,
          owner: userId,
          email: session?.user.email ?? null,
          today: todayIso(),
          now: new Date().toISOString(),
        });
      } catch (e) {
        return e instanceof Error ? e.message : "Could not set your account up.";
      }
      // A pull that started before the profile existed would, finishing now,
      // put the phone back to having none — so wait out any in flight, and
      // bring the account down with one that starts after the writes.
      for (let running = inflight.current; running; running = inflight.current) await running.run;
      await sync();
      if (!(await readProfile(ready))) return "Your plan is saved, but this phone could not fetch it yet. Pull to refresh in a moment.";
      // A first weigh-in can earn a badge, as it does on the website; the
      // write that follows carries it up.
      if ((await refreshBadges()).length) afterWrite();
      else setRevision((r) => r + 1);
      return null;
    },
    [ready, userId, session, sync, refreshBadges, afterWrite],
  );

  const removeWeight = useCallback(
    async (date: string) => {
      if (!ready) return;
      await deleteWeight(ready, date, new Date().toISOString());
      afterWrite();
    },
    [ready, afterWrite],
  );

  const discardRefused = useCallback(async () => {
    if (!ready) return;
    await discardFailed(ready, new Date().toISOString());
    setRevision((r) => r + 1);
  }, [ready]);

  const value: LocalData = {
    db: ready,
    revision,
    status,
    syncedAt,
    sync,
    logText,
    logPhoto,
    logAgain,
    askCoach,
    remove,
    discardRefused,
    openMonth,
    searchMeals,
    logWeight,
    askWeightCoach,
    removeWeight,
    writeRecap,
    savePlan,
    keyStatus,
    saveKey,
    removeKey,
    resetAccount,
    deleteAccount,
    setUp,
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
 * rows, or `key` changes. `undefined` means not read yet — which, from a local database, lasts
 * about a frame.
 */
export function useLocal<T>(
  read: (db: Db) => Promise<T>,
  /** What the read depends on besides the data — a selected day, say. */
  key = "",
): {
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
  }, [db, revision, key]);

  return { value, error };
}
