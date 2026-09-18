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
  readFood,
  readProfile,
  readWeights,
  saveCoach,
  savePlan as savePlanLocally,
  saveReport,
  type PlanChange,
  saveWeightCoach,
  searchFood,
  setReminder,
  syncedAt as readSyncedAt,
  unlockAchievements,
  updateFood,
} from "@/lib/db/local";
import { ACHIEVEMENT_BY_KEY } from "@/lib/achievements";
import { earnedFrom } from "@/lib/badges";
import { dailyTemplate, reportTemplate, weightTemplate, type DailyCoachContext, type ReportContext } from "@/lib/coach-template";
import { weightCoachContext } from "@/lib/coach";
import type { AiWeightNote } from "@/lib/schemas";
import { addDays } from "@/lib/date";
import {
  entriesFromBarcode,
  entriesFromPhoto,
  entriesFromReading,
  repeatEntry,
  correctionRow,
  editedColumns,
  rereadColumns,
  rereadText,
  restoredEntry,
  type Logged,
  type MealReading,
} from "@/lib/logging";
import { askToNotify, canNotify, notificationsSupported } from "@/lib/notify";
import { refreshSurfaces } from "@/lib/data/surfaces";
import { startBackgroundSync, stopBackgroundSync } from "@/lib/background";
import { importWeighIns } from "@/lib/health";
import { registerForPush } from "@/lib/push";
import { onDataChanged } from "@/lib/data/changes";
import { dismissFailedPhotos, drainPhotos, queuePhoto, readPhotoQueue } from "@/lib/photo-queue";
import { accountCall, readMeal, writeCoach, writeReport, writeWeightCoach, type KeyStatus } from "@/lib/data/reader";
import { toFood } from "@/lib/data/rows";
import { EditFoodInput, type FoodEntry, type MealSlot, type OnboardingInput } from "@/lib/schemas";
import { onboardingProblem, setUpAccount } from "@/lib/onboarding";
import { openLocalDb } from "@/lib/db/open";
import { todayIso } from "@/lib/date";
import { supabase } from "@/lib/supabase/client";
import { reportError } from "@/lib/error-report";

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
export type LogResult =
  | { added: FoodEntry[]; notice: string | null; unlocked: Badge[] }
  /** A photo taken with no signal: kept on the phone, read once there is. */
  | { queued: true; notice: string }
  | { error: string };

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
  /**
   * Log a photographed meal. There is no offline guess at pixels, so with no
   * signal the photo is kept and read once there is.
   */
  logPhoto: (imageBase64: string, note: string | undefined, date: string) => Promise<LogResult>;
  /** Log a packaged food by its barcode, off the label. Needs signal. */
  logBarcode: (code: string, date: string) => Promise<LogResult>;
  /** Clear the queued photos that were read and could not be used. */
  dismissPhotos: () => Promise<void>;
  /** True while queued photos are being read. */
  readingPhotos: boolean;
  logAgain: (entry: FoodEntry, date: string) => Promise<{ added: FoodEntry[]; unlocked: Badge[] }>;
  /**
   * Have the model read a guessed meal properly, and change it where it
   * sits. Needs signal; a reading no better than the guess changes nothing.
   */
  reread: (entry: FoodEntry) => Promise<{ entry: FoodEntry } | { error: string }>;
  /**
   * Set a meal's numbers by hand — the website's pencil. The meal becomes
   * `manual`, and Momo remembers the food for next time. Null when saved,
   * or why not.
   */
  editMeal: (entry: FoodEntry, input: Omit<EditFoodInput, "id">) => Promise<string | null>;
  /** Put a meal under another heading, nothing else changed. */
  moveMeal: (entry: FoodEntry, meal: MealSlot) => Promise<void>;
  /**
   * Write today's coach note and keep it on the day. Null when there is a
   * note (or the template, if the model had nothing); a message when the
   * allowance is spent or the note could not be fetched.
   */
  askCoach: (context: DailyCoachContext, signature: string, date: string) => Promise<string | null>;
  remove: (entry: FoodEntry) => Promise<void>;
  /** Put back a meal just removed — the undo on "Bye bye". */
  restore: (entry: FoodEntry) => Promise<void>;
  /** Take back meals just logged — the website's undoLogAction. */
  undoLog: (entries: FoodEntry[]) => Promise<void>;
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
  /**
   * The evening nudge at an hour, or off. Asks for permission to notify
   * first, from the press that turned it on. Null when saved, or why not.
   */
  setReminderHour: (hour: number | null) => Promise<string | null>;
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
      void stopBackgroundSync().catch(() => undefined);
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
        await push(opened, remote, userId, undefined, (op, message) => reportError("sync-refused", message, op));
        const wrote = await pull(opened, remote, userId, todayIso());
        // Weigh-ins from a scale, through Apple Health or Health Connect.
        // They are new writes, so one more run sends them up.
        if (await importWeighIns(opened, userId).catch(() => 0)) {
          entry.again = true;
          setRevision((r) => r + 1);
        }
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
      void startBackgroundSync().catch(() => undefined);
      void registerForPush(userId).catch(() => undefined);
    })();
    return () => {
      live = false;
    };
  }, [opened, userId, sync]);

  // A reply to a notification logged something while this was open.
  useEffect(
    () =>
      onDataChanged(() => {
        setRevision((r) => r + 1);
        void sync();
      }),
    [sync],
  );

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
      // Only needed when the model did not answer: your own earlier readings.
      const history = "unreachable" in reading || !reading.ok ? await readFood(ready, addDays(todayIso(), -180), todayIso()) : [];
      return save(entriesFromReading(text, reading, { owner: userId, date, now, newId: randomUUID }, history), now);
    },
    [ready, userId, status, save],
  );

  const logPhoto = useCallback(
    async (imageBase64: string, note: string | undefined, date: string): Promise<LogResult> => {
      if (!ready || !userId) return { error: NOT_READY };
      // Known to be offline: keep it at once rather than wait out a timeout.
      const reading: MealReading | { error: string } =
        status === "offline"
          ? { unreachable: true }
          : await readMeal({ kind: "photo", imageBase64, mimeType: "image/jpeg", note, today: todayIso() });
      if ("error" in reading) return reading;
      if ("unreachable" in reading) {
        await queuePhoto(ready, { id: randomUUID(), logDate: date, note: note?.trim() || null, image: imageBase64, at: new Date().toISOString() });
        // A sync now finds out there is no signal and books its retries; the
        // first one that gets through reads the photo (see drainQueue).
        afterWrite();
        return { queued: true, notice: "No signal, so the photo is saved on this phone. Momo will read it as soon as you’re back online." };
      }
      const now = new Date().toISOString();
      return save(entriesFromPhoto(reading, note, { owner: userId, date, now, newId: randomUUID }), now);
    },
    [ready, userId, status, save, afterWrite],
  );

  const logBarcode = useCallback(
    async (code: string, date: string): Promise<LogResult> => {
      if (!ready || !userId) return { error: NOT_READY };
      const reading = await readMeal({ kind: "barcode", code, today: todayIso() });
      if ("error" in reading) return reading;
      const now = new Date().toISOString();
      return save(entriesFromBarcode(code, reading, { owner: userId, date, now, newId: randomUUID }), now);
    },
    [ready, userId, save],
  );

  /**
   * Read the photos taken offline, once a sync has just shown there is
   * signal. One run at a time; the meals they give go up with the next sync.
   */
  const [readingPhotos, setReadingPhotos] = useState(false);
  const draining = useRef(false);
  const drainQueue = useCallback(async () => {
    if (!ready || !userId || draining.current) return;
    draining.current = true;
    try {
      if (!(await readPhotoQueue(ready)).some((photo) => !photo.error)) return;
      setReadingPhotos(true);
      const result = await drainPhotos(ready, {
        owner: userId,
        read: (photo) =>
          readMeal({ kind: "photo", imageBase64: photo.image, mimeType: "image/jpeg", note: photo.note ?? undefined, today: todayIso() }),
        newId: randomUUID,
        now: () => new Date().toISOString(),
      });
      if (result.saved) {
        await refreshBadges();
        afterWrite();
      } else if (result.failed) {
        setRevision((r) => r + 1);
      }
    } finally {
      draining.current = false;
      setReadingPhotos(false);
    }
  }, [ready, userId, refreshBadges, afterWrite]);
  useEffect(() => {
    if (status === "idle") void drainQueue();
  }, [status, drainQueue]);

  const dismissPhotos = useCallback(async () => {
    if (!ready) return;
    await dismissFailedPhotos(ready);
    setRevision((r) => r + 1);
  }, [ready]);

  const logAgain = useCallback(
    async (entry: FoodEntry, date: string): Promise<{ added: FoodEntry[]; unlocked: Badge[] }> => {
      if (!ready || !userId) return { added: [], unlocked: [] };
      const now = new Date().toISOString();
      const row = repeatEntry(entry, { owner: userId, date, now, newId: randomUUID });
      await logFoods(ready, [row], now);
      const unlocked = await refreshBadges();
      afterWrite();
      return { added: [toFood(row)], unlocked };
    },
    [ready, userId, afterWrite, refreshBadges],
  );

  const reread = useCallback(
    async (entry: FoodEntry): Promise<{ entry: FoodEntry } | { error: string }> => {
      if (!ready) return { error: NOT_READY };
      const reading: MealReading | { error: string } =
        status === "offline" ? { unreachable: true } : await readMeal({ kind: "text", text: rereadText(entry), today: todayIso() });
      if ("error" in reading) return reading;
      const changed = rereadColumns(reading);
      if ("error" in changed) return changed;
      if (!(await updateFood(ready, entry.id, changed.columns, new Date().toISOString()))) {
        return { error: "That entry no longer exists." };
      }
      afterWrite();
      return { entry: toFood({ ...restoredEntry(entry), ...changed.columns }) };
    },
    [ready, status, afterWrite],
  );

  const editMeal = useCallback(
    async (entry: FoodEntry, input: Omit<EditFoodInput, "id">): Promise<string | null> => {
      if (!ready || !userId) return NOT_READY;
      const parsed = EditFoodInput.safeParse({ ...input, id: entry.id });
      if (!parsed.success) return "Check those values — every number needs to be zero or more, and the name can’t be empty.";
      const { id: _id, ...clean } = parsed.data;
      const at = new Date().toISOString();
      const columns = editedColumns(clean);
      if (!(await updateFood(ready, entry.id, columns, at, correctionRow(userId, columns, at)))) return "That entry no longer exists.";
      afterWrite();
      return null;
    },
    [ready, userId, afterWrite],
  );

  const moveMeal = useCallback(
    async (entry: FoodEntry, meal: MealSlot) => {
      if (!ready || entry.meal === meal) return;
      await updateFood(ready, entry.id, { meal }, new Date().toISOString());
      afterWrite();
    },
    [ready, afterWrite],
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

  const restore = useCallback(
    async (entry: FoodEntry) => {
      if (!ready) return;
      await logFoods(ready, [restoredEntry(entry)], new Date().toISOString());
      afterWrite();
    },
    [ready, afterWrite],
  );

  const undoLog = useCallback(
    async (entries: FoodEntry[]) => {
      if (!ready) return;
      const at = new Date().toISOString();
      for (const entry of entries) await deleteFood(ready, entry.id, entry.logDate, at);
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

  const setReminderHour = useCallback(
    async (hour: number | null): Promise<string | null> => {
      if (!ready) return NOT_READY;
      if (hour !== null && notificationsSupported && !(await askToNotify())) {
        return "Notifications are off for Macronaut. Turn them on in your phone’s Settings to get the nudge.";
      }
      await setReminder(ready, hour, Intl.DateTimeFormat().resolvedOptions().timeZone ?? null, new Date().toISOString());
      afterWrite();
      // Allowed just now, perhaps: the server's pushes can reach this phone too.
      if (hour !== null && userId) void registerForPush(userId).catch(() => undefined);
      return null;
    },
    [ready, userId, afterWrite],
  );

  // What shows outside the app follows the account: the nudges are booked
  // again after every change, so logging anything today takes today's back,
  // and signing out (no profile) takes them all back; the widgets redraw.
  useEffect(() => {
    void refreshSurfaces(ready);
  }, [ready, revision]);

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
    logBarcode,
    dismissPhotos,
    readingPhotos,
    logAgain,
    reread,
    editMeal,
    moveMeal,
    askCoach,
    remove,
    restore,
    undoLog,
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
    setReminderHour,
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
