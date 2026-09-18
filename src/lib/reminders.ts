/**
 * The evening nudge — the website's reminders, worked out on the phone.
 *
 * The website sends a web push from an hourly server job: at the hour you
 * chose, where you are, only on a day you have logged nothing. A phone can do
 * that itself, with no push service and no server: it books its own
 * notifications for the coming week, and books them again whenever anything
 * changes — so the moment something is logged today, today's is taken back.
 *
 * The hour is the account's (profiles.reminder_hour), shared with the
 * website, so both show the same setting. Nothing personal goes in the
 * message; notifications land on lock screens.
 */

/** The website's choices. */
export const REMINDER_HOURS = [7, 12, 18, 19, 20, 21, 22] as const;

/** How far ahead to book. A week covers a phone left unopened for days. */
export const DAYS_AHEAD = 7;

export function hourLabel(hour: number): string {
  return `${((hour + 11) % 12) + 1}${hour < 12 ? "am" : "pm"}`;
}

/**
 * When to nudge: the chosen hour on each of the next few days, in the phone's
 * own time zone, leaving out any time already past and today if something
 * has been logged today.
 */
export function reminderTimes(input: { hour: number | null; now: Date; loggedToday: boolean; days?: number }): Date[] {
  const { hour, now, loggedToday, days = DAYS_AHEAD } = input;
  if (hour === null) return [];
  const times: Date[] = [];
  for (let i = 0; i < days; i += 1) {
    if (i === 0 && loggedToday) continue;
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hour, 0, 0, 0);
    if (at.getTime() > now.getTime()) times.push(at);
  }
  return times;
}

export function reminderMessage(displayName: string | null): { title: string; body: string } {
  const name = displayName?.split(" ")[0];
  return { title: name ? `Psst — ${name}` : "Psst", body: "Nothing logged today yet. What did you eat?" };
}
