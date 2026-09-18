import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { coachContext, coachIsStale, coachSignature, sha1Hex } from "@/lib/coach";
import { dailyTemplate, type DailyCoachContext } from "@/lib/coach-template";
import { earnedFrom } from "@/lib/badges";
import type { DailyLog, Profile } from "@/lib/schemas";

import { vaultKey } from "../../supabase/functions/_shared/vault.ts";
import type { Settings, Store } from "../../supabase/functions/_shared/access.ts";
import { dailyPrompt } from "../../supabase/functions/_shared/coach-prompt.ts";
import { DAILY_COACH_SYSTEM } from "../../supabase/functions/_shared/prompts.ts";
import { writeCoach } from "../../supabase/functions/_shared/write-coach.ts";

/*
 * The coach, carried over: the note's fingerprint must be the website's to
 * the byte, the template and prompt must be its words, and the function must
 * follow its rules.
 */

describe("the note's fingerprint is the website's", () => {
  it("SHA-1 agrees with Node's, across block boundaries and non-ASCII", () => {
    for (const text of ["", "abc", "a".repeat(55), "a".repeat(56), "a".repeat(64), "x".repeat(1000), "Kebab 🥙 — 2|3"]) {
      expect(sha1Hex(text)).toBe(createHash("sha1").update(text).digest("hex"));
    }
  });

  it("coachSignature matches the website's formula", () => {
    const totals = { calories: 1843.4, protein: 121.6, carbs: 190.2, fat: 61.5, fiber: 22.49, sugar: 44.5 };
    const website = createHash("sha1").update([1843, 122, 190, 62, 22, 45, 5].join("|")).digest("hex").slice(0, 16);
    expect(coachSignature(totals, 5)).toBe(website);
  });
});

const WEBSITE = "C:/Users/umais/source/repos/macronaut/src/lib/ai/coach.ts";

describe.skipIf(!existsSync(WEBSITE))("the copied coach code is still the website's", () => {
  const website = existsSync(WEBSITE) ? readFileSync(WEBSITE, "utf8").replace(/\r\n/g, "\n") : "";
  const block = (source: string, start: string) => {
    const i = source.indexOf(start);
    return source.slice(i, source.indexOf("\n}\n", i) + 2);
  };
  const template = readFileSync("src/lib/coach-template.ts", "utf8").replace(/\r\n/g, "\n");
  const prompt = readFileSync("supabase/functions/_shared/coach-prompt.ts", "utf8").replace(/\r\n/g, "\n");

  it.each(["function dailyBase", "function withSugar", "function dailyTemplate", "function weightTemplate", "function reportTemplate"])(
    "template: %s",
    (name) => {
      expect(block(template, name)).toBe(block(website, name));
    },
  );

  it.each(["function dailyPrompt", "function weightPrompt", "function reportPrompt"])("prompt: %s", (name) => {
    expect(block(prompt, name)).toBe(block(website, name));
  });
});

/* ------------------------------------------------------------------ */

const TARGETS = { bmr: 1876, tdee: 2580, calories: 2126, deficit: 454, protein: 155, carbs: 233, fat: 62, fiber: 30, sugar: 53, deficitClamped: false };

function day(logDate: string, calories: number, entryCount = 3, over: Partial<DailyLog> = {}): DailyLog {
  return {
    id: `d-${logDate}`,
    userId: "me",
    logDate,
    targets: TARGETS,
    totals: { calories, protein: 120, carbs: 200, fat: 60, fiber: 20, sugar: 40 },
    entryCount,
    score: 70,
    status: "solid",
    coach: null,
    coachGeneratedAt: null,
    coachSignature: null,
    ...over,
  };
}

const profile = { id: "me", targetWeightKg: 82, weeklyLossKg: 0.5, startingWeightKg: 98.4, currentWeightKg: 95.4 } as Profile;

describe("what the coach is told", () => {
  it("builds the website's context: newest five logged days of the week before, labelled from the day", () => {
    const today = day("2026-09-18", 1500, 2);
    const days = [
      day("2026-09-10", 1900), // eight days back: outside the week
      day("2026-09-11", 2000),
      day("2026-09-12", 2100),
      day("2026-09-13", 0, 0), // nothing logged: skipped
      day("2026-09-14", 2200),
      day("2026-09-15", 2300),
      day("2026-09-16", 2400),
      day("2026-09-17", 2500),
      today,
    ];
    const c = coachContext({
      date: "2026-09-18",
      today: "2026-09-18",
      day: today,
      entries: [{ quantity: "3 eggs", name: "Scrambled Eggs" }, { quantity: "1 plate", name: "Biryani" }] as never,
      days,
      weights: [{ weightKg: 96.1 }, { weightKg: 95.4 }] as never,
      profile,
    });
    expect(c.dateLabel).toBe("Today");
    expect(c.entryNames).toEqual(["3 eggs Scrambled Eggs", "1 plate Biryani"]);
    expect(c.recentDays.map((d) => [d.label, d.calories])).toEqual([
      ["Yesterday", 2500],
      ["2 days ago", 2400],
      ["3 days ago", 2300],
      ["4 days ago", 2200],
      ["6 days ago", 2100],
    ]);
    expect(c.streakDays).toBeGreaterThan(0);
    expect(c.weightNoteKg).toBe(95.4);
    expect([c.targetWeightKg, c.weeklyLossKg]).toEqual([82, 0.5]);
  });

  it("a day is stale when its note was written for other totals", () => {
    const d = day("2026-09-18", 1500);
    expect(coachIsStale(d)).toBe(true);
    const note = { headline: "h", message: "m", tone: "steady" as const, nextMove: "" };
    expect(coachIsStale({ ...d, coach: note, coachSignature: coachSignature(d.totals, d.entryCount) })).toBe(false);
    expect(coachIsStale({ ...d, coach: note, coachSignature: "0000000000000000" })).toBe(true);
    expect(coachIsStale(day("2026-09-18", 0, 0))).toBe(false);
  });
});

/* ------------------------------------------------------------------ */

const context: DailyCoachContext = {
  dateLabel: "Today",
  totals: { calories: 1700, protein: 90, carbs: 150, fat: 50, fiber: 20, sugar: 80 },
  targets: { ...TARGETS },
  entryNames: ["1 bowl Porridge"],
  score: 64,
  recentDays: [],
  streakDays: 3,
  weightNoteKg: null,
  targetWeightKg: 82,
  weeklyLossKg: 0.5,
};

describe("the template note", () => {
  it("names sugar well past its ceiling, as the website's does", () => {
    const note = dailyTemplate(context);
    expect(note.headline).toBe("Solid, unspectacular, fine");
    expect(note.message).toMatch(/Sugar came to 80 g against a 53 g ceiling/);
  });
});

async function settings(): Promise<Settings> {
  return { vault: await vaultKey("s"), serverKey: "server-key", priority: ["owner@example.com"], shareServerKey: false, models: ["model-a"], globalDailyLimit: 400 };
}
const OWNER = { id: "o", email: "owner@example.com" };

function store(counts = { user: 1, global: 1 }) {
  const bumps: string[] = [];
  const s: Store = {
    savedKey: async () => null,
    bumpUsage: async (kind) => {
      bumps.push(kind);
      return counts;
    },
    corrections: async () => [],
    recordError: async () => {},
  };
  return { s, bumps };
}

afterEach(() => vi.unstubAllGlobals());

describe("the write-coach function", () => {
  it("asks the model with the website's prompt, and counts a coach call", async () => {
    const sent: { system: string; prompt: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        sent.push({ system: body.systemInstruction.parts[0].text, prompt: body.contents[0].parts[0].text });
        const note = { headline: "Steady day", message: "Fine.", nextMove: "Eat protein.", tone: "steady" };
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(note) }] } }] }));
      }),
    );
    const { s, bumps } = store();
    const reply = await writeCoach({ kind: "daily", today: "2026-09-18", context }, OWNER, s, await settings(), new Date("2026-09-18T12:00:00Z"));
    expect(reply).toEqual({ ok: true, note: { headline: "Steady day", message: "Fine.", nextMove: "Eat protein.", tone: "steady" } });
    expect(bumps).toEqual(["coach"]);
    expect(sent[0].system).toBe(DAILY_COACH_SYSTEM);
    expect(sent[0].prompt).toBe(dailyPrompt(context));
    expect(sent[0].prompt).toContain("Sugar: 80 g of 53 g ceiling (151%)");
  });

  it("with no key, says so for the phone to use the template", async () => {
    const { s } = store();
    const reply = await writeCoach({ kind: "daily", today: "2026-09-18", context }, { id: "x", email: "someone@example.com" }, s, await settings());
    expect(reply).toEqual({ ok: false, fallback: true, keyIssue: "missing" });
  });

  it("past 40 notes a day, refuses", async () => {
    const { s } = store({ user: 41, global: 1 });
    const reply = await writeCoach({ kind: "daily", today: "2026-09-18", context }, OWNER, s, await settings());
    expect(reply).toEqual({
      ok: false,
      fallback: false,
      message: "That is 40 coaching notes today, which is the daily limit. It resets tomorrow.",
    });
  });
});

describe("badges", () => {
  it("earns the website's first badges from the phone's days", () => {
    const days = ["2026-09-16", "2026-09-17", "2026-09-18"].map((d) => day(d, 2000));
    const keys = earnedFrom({ days, weights: [], profile, today: "2026-09-18" });
    expect(keys).toEqual(expect.arrayContaining(["ignition", "streak-3"]));
    expect(keys).not.toContain("baseline");
  });
});

const WEBSITE_PROMPTS = "C:/Users/umais/source/repos/macronaut/src/lib/ai/prompts.ts";

describe.skipIf(!existsSync(WEBSITE_PROMPTS))("the coach's instructions are still the website's", async () => {
  const { COACH_SCHEMA, REPORT_SCHEMA, REPORT_SYSTEM, VOICE, WEIGHT_COACH_SYSTEM, WEIGHT_SCHEMA } = await import(
    "../../supabase/functions/_shared/prompts.ts"
  );
  const source = existsSync(WEBSITE_PROMPTS) ? readFileSync(WEBSITE_PROMPTS, "utf8").replace(/\r\n/g, "\n") : "";
  const literal = (name: string) => {
    const start = source.indexOf(`export const ${name}`);
    const open = source.indexOf("`", start);
    return source.slice(open + 1, source.indexOf("`;", open)).replace("${VOICE}", VOICE);
  };

  it("voice, daily and weigh-in system prompts", () => {
    expect(VOICE).toBe(literal("VOICE"));
    expect(DAILY_COACH_SYSTEM).toBe(literal("DAILY_COACH_SYSTEM"));
    expect(WEIGHT_COACH_SYSTEM).toBe(literal("WEIGHT_COACH_SYSTEM"));
    expect(REPORT_SYSTEM).toBe(literal("REPORT_SYSTEM"));
  });

  it.each([
    ["COACH_SCHEMA", COACH_SCHEMA],
    ["WEIGHT_SCHEMA", WEIGHT_SCHEMA],
    ["REPORT_SCHEMA", REPORT_SCHEMA],
  ] as const)("%s", (name, ours) => {
    const start = source.indexOf(`export const ${name}`);
    const body = source.slice(source.indexOf("{", start), source.indexOf("\n};", start) + 2);
    expect(ours).toEqual(new Function(`return (${body});`)());
  });
});

describe("period reviews", () => {
  it("are filed under the website's fingerprint", async () => {
    const { reportSignature } = await import("@/lib/recap");
    const stats = (daysLogged: number, avgCalories: number) =>
      ({ daysLogged, avgCalories, avgProtein: 112, onTargetDays: 4 }) as never;
    const website = createHash("sha1").update(["7d", "2026-09-18", 6, 1980, 112, 4, 2100].join("|")).digest("hex").slice(0, 16);
    expect(reportSignature("7d", "2026-09-18", stats(6, 1980), stats(5, 2100))).toBe(website);
  });

  it("the function counts one as a report, not a coaching note", async () => {
    const { s, bumps } = store();
    const period = {
      startIso: "2026-09-12", endIso: "2026-09-18", totalDays: 7, daysLogged: 5, avgCalories: 1900, avgTarget: 2126,
      avgProtein: 110, avgCarbs: 200, avgFat: 60, avgFiber: 22, avgSugar: 40, avgSugarTarget: 53, daysOverSugar: 1,
      avgScore: 70, onTargetDays: 3, consistency: 0.43,
    };
    const reply = await writeCoach(
      {
        kind: "report",
        today: "2026-09-18",
        context: { period: "7d", current: period, previous: period, days: [], weightStart: null, weightEnd: null, targetWeightKg: 82, weeklyLossKg: 0.5 },
      },
      { id: "x", email: "someone@example.com" },
      s,
      await settings(),
    );
    expect(reply).toEqual({ ok: false, fallback: true, keyIssue: "missing" });
    expect(bumps).toEqual(["report"]);
  });
});
