/**
 * Who gets a push this hour, and what it says — the rules, apart from the
 * database and Expo's service so they can be tested.
 *
 * Only for people who turned the evening nudge on (the one sign they want
 * notifications at all), and never with a number in it: a push lands on a
 * lock screen, the website's rule. Two kinds:
 *
 *   recap    Monday, 9am their time: the week in review is ready.
 *   protein  At their nudge hour, on a day they have logged but are under
 *            60% of their protein target. (A day with nothing logged is the
 *            phone's own nudge, booked on the phone.)
 */

export type PushKind = "recap" | "protein";

export type Person = {
  reminderHour: number | null;
  timeZone: string | null;
  firstName: string | null;
  /** Today's row, their today, if there is one. */
  day: { entryCount: number; protein: number; proteinTarget: number } | null;
};

export type Push = { kind: PushKind; title: string; body: string; url: string };

export const RECAP_HOUR = 9;
const PROTEIN_SHARE = 0.6;

export function localHour(timeZone: string, now: Date): number | null {
  try {
    const n = Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "numeric", hour12: false }).format(now));
    return Number.isFinite(n) ? n % 24 : null;
  } catch {
    return null;
  }
}

export function localDate(timeZone: string, now: Date): string | null {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return null;
  }
}

export function isLocalMonday(timeZone: string, now: Date): boolean {
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short" }).format(now) === "Mon";
  } catch {
    return false;
  }
}

export function pushFor(person: Person, now: Date): Push | null {
  if (person.reminderHour === null || !person.timeZone) return null;
  const hour = localHour(person.timeZone, now);
  if (hour === null) return null;
  const hey = person.firstName ? `, ${person.firstName}` : "";

  if (hour === RECAP_HOUR && isLocalMonday(person.timeZone, now)) {
    return { kind: "recap", title: `Your week with Momo${hey} 📊`, body: "Last week’s review is ready. Two minutes, promise.", url: "/insights" };
  }
  if (hour === person.reminderHour && person.day && person.day.entryCount > 0 && person.day.proteinTarget > 0) {
    if (person.day.protein < person.day.proteinTarget * PROTEIN_SHARE) {
      return { kind: "protein", title: `Protein check${hey} 💪`, body: "Running a bit low today. Something protein-rich would close the gap.", url: "/log" };
    }
  }
  return null;
}

/** Sent within the last 50 minutes: the job ran twice this hour. */
export function sentRecently(lastSentAt: string | null, now: Date): boolean {
  return lastSentAt !== null && now.getTime() - new Date(lastSentAt).getTime() < 50 * 60_000;
}

/** Expo's answer for one message: the token is dead and should go. */
export function tokenIsGone(ticket: { status: string; details?: { error?: string } }): boolean {
  return ticket.status === "error" && ticket.details?.error === "DeviceNotRegistered";
}
