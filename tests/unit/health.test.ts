import { describe, expect, it } from "vitest";

import { toIso } from "@/lib/date";
import { daysToShare, shareSignature, weighInsToImport } from "@/lib/health/plan";
import type { DailyLog } from "@/lib/schemas";

/* What comes in from Apple Health or Health Connect, and what goes out. */

const at = (date: string, hour: number) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d, hour, 0, 0);
};
const input = (have: string[] = []) => ({ have: new Set(have), today: "2026-09-18", dateOf: toIso });

describe("weigh-ins from Health", () => {
  it("takes the latest reading of each day, oldest day first, to two decimals", () => {
    const got = weighInsToImport(
      [
        { at: at("2026-09-17", 7), kg: 95.4321 },
        { at: at("2026-09-16", 7), kg: 95.9 },
        { at: at("2026-09-17", 21), kg: 96.1 },
      ],
      input(),
    );
    expect(got).toEqual([
      { date: "2026-09-16", kg: 95.9 },
      { date: "2026-09-17", kg: 96.1 },
    ]);
  });

  it("never replaces a weigh-in you entered yourself", () => {
    expect(weighInsToImport([{ at: at("2026-09-17", 7), kg: 95 }], input(["2026-09-17"]))).toEqual([]);
  });

  it("ignores readings no person could weigh, and the future", () => {
    const got = weighInsToImport(
      [
        { at: at("2026-09-15", 7), kg: 0.2 },
        { at: at("2026-09-15", 8), kg: 700 },
        { at: at("2026-09-15", 9), kg: Number.NaN },
        { at: at("2026-09-19", 7), kg: 95 },
      ],
      input(),
    );
    expect(got).toEqual([]);
  });
});

function day(logDate: string, calories: number, protein: number, entryCount: number): DailyLog {
  return { logDate, totals: { calories, protein, carbs: 0, fat: 0, fiber: 0, sugar: 0 }, entryCount } as unknown as DailyLog;
}

describe("days shared with Health", () => {
  it("writes logged days, rounded, from the start of the window", () => {
    const got = daysToShare([day("2026-09-10", 1500, 90, 3), day("2026-09-12", 1834.6, 120.44, 4), day("2026-09-13", 0, 0, 0)], {}, "2026-09-11");
    expect(got).toEqual([{ date: "2026-09-12", kcal: 1835, protein: 120.4 }]);
  });

  it("skips a day that has not changed since it was written", () => {
    const written = { "2026-09-12": shareSignature({ date: "2026-09-12", kcal: 1835, protein: 120.4 }) };
    expect(daysToShare([day("2026-09-12", 1834.6, 120.44, 4)], written, "2026-09-11")).toEqual([]);
    expect(daysToShare([day("2026-09-12", 2000, 120.44, 5)], written, "2026-09-11")).toEqual([{ date: "2026-09-12", kcal: 2000, protein: 120.4 }]);
  });

  it("writes zero for a day emptied after it was shared", () => {
    const written = { "2026-09-12": "1835|120.4" };
    expect(daysToShare([day("2026-09-12", 0, 0, 0)], written, "2026-09-11")).toEqual([{ date: "2026-09-12", kcal: 0, protein: 0 }]);
  });
});
