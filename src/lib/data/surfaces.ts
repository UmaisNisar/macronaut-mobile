import type { Db } from "@/lib/db/driver";
import { readDaily, readProfile } from "@/lib/db/local";
import { todayIso } from "@/lib/date";
import { bookReminders, canNotify } from "@/lib/notify";
import { reminderMessage, reminderTimes } from "@/lib/reminders";
import { shareDays } from "@/lib/health";
import { refreshWidgets } from "@/lib/widgets";

/**
 * What the phone shows outside the app — the booked evening nudges, the
 * home-screen widgets, and the days shared with Apple Health or Health
 * Connect — brought in line with the database.
 *
 * Called after every change while the app is open, and by the background
 * sync while it is not, so a meal logged on the website this afternoon takes
 * tonight's nudge back even if the app was never opened.
 */

let booked = "";

/**
 * Book the week's nudges again: none today if anything is logged today, none
 * at all with no hour chosen or no account on the phone. Skipped when
 * nothing would change, since rebooking cancels and books every one.
 */
export async function rebookReminders(db: Db | null): Promise<void> {
  const today = todayIso();
  const profile = db ? await readProfile(db) : null;
  const [day] = db && profile?.reminderHour != null ? await readDaily(db, today, today) : [];
  const times = profile && (await canNotify()) ? reminderTimes({ hour: profile.reminderHour, now: new Date(), loggedToday: (day?.entryCount ?? 0) > 0 }) : [];
  const message = reminderMessage(profile?.displayName ?? null);
  const key = `${message.title}|${times.map((t) => t.getTime()).join(",")}`;
  if (key === booked) return;
  booked = key;
  await bookReminders(times, message);
}

/** Everything outside the app, at once. Never throws: none of it is worth failing a sync over. */
export async function refreshSurfaces(db: Db | null): Promise<void> {
  await Promise.all([
    rebookReminders(db).catch(() => undefined),
    refreshWidgets(db).catch(() => undefined),
    shareDays(db).catch(() => undefined),
  ]);
}
