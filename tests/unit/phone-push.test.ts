import { describe, expect, it } from "vitest";

import { pushFor, sentRecently, tokenIsGone, type Person } from "../../supabase/functions/_shared/phone-push.ts";

/*
 * The server's pushes: the Monday review and the protein heads-up, only for
 * people who turned the nudge on, in their own time, and never with a number.
 */

const TORONTO = "America/Toronto";
// Monday 21 September 2026, 9am in Toronto (EDT, UTC-4).
const mondayNine = new Date("2026-09-21T13:00:00Z");
// Friday 18 September 2026, 8pm in Toronto.
const fridayEight = new Date("2026-09-19T00:00:00Z");

const person = (over: Partial<Person> = {}): Person => ({
  reminderHour: 20,
  timeZone: TORONTO,
  firstName: "Umais",
  day: { entryCount: 3, protein: 60, proteinTarget: 155 },
  ...over,
});

describe("what the server sends", () => {
  it("sends the week's review on Monday at 9am local, to the insights", () => {
    expect(pushFor(person({ day: null }), mondayNine)).toMatchObject({ kind: "recap", url: "/insights", title: "Your week with Momo, Umais 📊" });
  });

  it("sends a protein heads-up at the nudge hour on a logged day running short", () => {
    const push = pushFor(person(), fridayEight);
    expect(push).toMatchObject({ kind: "protein", url: "/log" });
    // Never a number: it lands on a lock screen.
    expect(`${push?.title} ${push?.body}`).not.toMatch(/\d/);
  });

  it("stays quiet on a day with enough protein, or nothing logged (the phone nudges that)", () => {
    expect(pushFor(person({ day: { entryCount: 3, protein: 120, proteinTarget: 155 } }), fridayEight)).toBeNull();
    expect(pushFor(person({ day: { entryCount: 0, protein: 0, proteinTarget: 155 } }), fridayEight)).toBeNull();
    expect(pushFor(person({ day: null }), fridayEight)).toBeNull();
  });

  it("stays quiet at any other hour", () => {
    expect(pushFor(person(), new Date("2026-09-18T20:00:00Z"))).toBeNull();
  });

  it("sends nothing at all to someone who never turned the nudge on, or with no time zone", () => {
    expect(pushFor(person({ reminderHour: null }), mondayNine)).toBeNull();
    expect(pushFor(person({ timeZone: null }), fridayEight)).toBeNull();
    expect(pushFor(person({ timeZone: "Not/AZone" }), fridayEight)).toBeNull();
  });

  it("goes without a name when there is none", () => {
    expect(pushFor(person({ firstName: null }), fridayEight)?.title).toBe("Protein check 💪");
  });
});

describe("sending once", () => {
  it("holds back when the job already ran this hour", () => {
    const now = new Date("2026-09-19T00:05:00Z");
    expect(sentRecently("2026-09-19T00:01:00Z", now)).toBe(true);
    expect(sentRecently("2026-09-18T23:00:00Z", now)).toBe(false);
    expect(sentRecently(null, now)).toBe(false);
  });

  it("drops a token Expo says is gone, and only then", () => {
    expect(tokenIsGone({ status: "error", details: { error: "DeviceNotRegistered" } })).toBe(true);
    expect(tokenIsGone({ status: "error", details: { error: "MessageRateExceeded" } })).toBe(false);
    expect(tokenIsGone({ status: "ok" })).toBe(false);
  });
});
