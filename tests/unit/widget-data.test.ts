import { describe, expect, it } from "vitest";

import { asOf, fill, freshDay, headline, nextMidnight, widgetSnapshot } from "@/lib/widget-data";

/* What the home-screen widgets show, and how a day turns over on them. */

const targets = { calories: 2126, protein: 155 };

describe("the widget's numbers", () => {
  it("rounds today's totals against the day's targets", () => {
    const s = widgetSnapshot({ today: "2026-09-18", totals: { calories: 954.4, protein: 57.26 }, targets, meals: 2 });
    expect(s).toEqual({ date: "2026-09-18", eaten: 954, target: 2126, protein: 57, proteinTarget: 155, meals: 2 });
    expect(headline(s)).toEqual({ value: 1172, label: "kcal left" });
    expect(fill(s)).toBeCloseTo(954 / 2126);
  });

  it("is an empty jar on a day with nothing logged", () => {
    const s = widgetSnapshot({ today: "2026-09-18", totals: null, targets, meals: 0 });
    expect(headline(s)).toEqual({ value: 2126, label: "kcal left" });
    expect(fill(s)).toBe(0);
  });

  it("says how far over, and keeps the bar full rather than past it", () => {
    const s = widgetSnapshot({ today: "2026-09-18", totals: { calories: 2400, protein: 170 }, targets, meals: 5 });
    expect(headline(s)).toEqual({ value: 274, label: "kcal over" });
    expect(fill(s)).toBe(1);
  });
});

describe("a new day on the widget", () => {
  const yesterday = widgetSnapshot({ today: "2026-09-17", totals: { calories: 1800, protein: 120 }, targets, meals: 4 });

  it("drops yesterday's numbers and keeps the targets", () => {
    expect(asOf(yesterday, "2026-09-18")).toEqual({ ...freshDay(yesterday, "2026-09-18") });
    expect(asOf(yesterday, "2026-09-18")).toMatchObject({ date: "2026-09-18", eaten: 0, protein: 0, meals: 0, target: 2126 });
  });

  it("leaves today's alone", () => {
    expect(asOf(yesterday, "2026-09-17")).toBe(yesterday);
  });

  it("turns over just after local midnight", () => {
    const at = nextMidnight(new Date(2026, 8, 18, 21, 30));
    expect([at.getFullYear(), at.getMonth(), at.getDate(), at.getHours()]).toEqual([2026, 8, 19, 0]);
    expect(nextMidnight(new Date(2026, 11, 31, 23, 59)).getFullYear()).toBe(2027);
  });
});
