import { describe, expect, it } from "vitest";

import { fakeServer } from "../helpers/fake-server";
import { memoryDb } from "../helpers/node-db";
import type { Row } from "@/lib/data/rows";
import { pull, push } from "@/lib/data/sync";
import {
  claim,
  deleteWeight,
  logFoods,
  logWeight,
  outboxState,
  readDaily,
  readGoals,
  readProfile,
  readWeights,
  savePlan,
  saveWeightCoach,
} from "@/lib/db/local";
import { entriesFromText } from "@/lib/logging";
import { computeTargets } from "@/lib/nutrition";
import { targetsForDate } from "@/lib/rollup";

/*
 * Weigh-ins on the phone, by the website's logWeightAction and
 * deleteWeightAction: the reading, the current weight it moves, and the plan
 * it may re-tune — on the phone at once, and on the server after a push.
 */

const ME = "user-me";
const TODAY = "2026-09-18";
const AT = "2026-09-18T12:00:00.000Z";
const person = { age: 31, gender: "male", height_cm: "175.0", target_weight_kg: "82.0", weekly_loss_kg: "0.50", activity_level: "light" };
const TARGETS = computeTargets({ age: 31, gender: "male", heightCm: 175, weightKg: 98.4, targetWeightKg: 82, weeklyLossKg: 0.5, activityLevel: "light" });
const profileRow: Row = {
  id: ME, email: "me@example.com", display_name: "Mobile Check", ...person,
  starting_weight_kg: "98.4", current_weight_kg: "96.0", units: "metric",
  onboarded_at: "2026-08-20T09:00:00+00:00", created_at: "2026-08-20T09:00:00+00:00",
};
const goalRow: Row = { id: "g1", user_id: ME, effective_from: "2026-08-20", ...person, weight_kg: "98.4", targets: TARGETS, created_at: "2026-08-20T08:00:00+00:00" };
const weightRow = (date: string, kg: number): Row => ({ id: `w-${date}`, user_id: ME, logged_on: date, weight_kg: String(kg), note: null, coach: null, created_at: `${date}T07:00:00Z` });

async function phone(weights: Row[] = [weightRow("2026-09-10", 96.4), weightRow("2026-09-14", 96.0)]) {
  const { db } = await memoryDb();
  await claim(db, ME);
  const server = fakeServer({ profile: profileRow, goals: [goalRow], weights });
  await pull(db, server.remote, ME, TODAY, AT);
  return { db, server };
}

const weigh = (db: Awaited<ReturnType<typeof phone>>["db"], date: string, kg: number, note: string | null = null) =>
  logWeight(db, { owner: ME, date, kg, note, today: TODAY, at: AT });

describe("a new weigh-in", () => {
  it("is kept by its date, moves the current weight, and says what it moved from", async () => {
    const { db, server } = await phone();
    const { previousKg } = await weigh(db, TODAY, 95.64, "after gym");
    expect(previousKg).toBe(96.0);
    expect((await readWeights(db)).map((w) => [w.loggedOn, w.weightKg, w.note])).toEqual([
      ["2026-09-10", 96.4, null],
      ["2026-09-14", 96.0, null],
      [TODAY, 95.64, "after gym"],
    ]);
    expect((await readProfile(db))!.currentWeightKg).toBe(95.64);

    await push(db, server.remote, ME, AT);
    expect(server.weights.get(TODAY)).toMatchObject({ weight_kg: 95.64, note: "after gym" });
    expect(Number(server.profile.current_weight_kg)).toBe(95.64);
  });

  it("re-tunes the plan from today when the calories come out different, and rescores today only", async () => {
    const { db, server } = await phone();
    await logFoods(db, entriesFromText("a banana", { owner: ME, date: TODAY, now: AT, newId: () => "b1" })!, AT);
    await logFoods(db, entriesFromText("a banana", { owner: ME, date: "2026-09-15", now: AT, newId: () => "b0" })!, AT);
    await weigh(db, TODAY, 90);

    const goals = await readGoals(db);
    expect(goals.map((g) => g.effectiveFrom)).toEqual(["2026-08-20", TODAY]);
    const expected = computeTargets({ age: 31, gender: "male", heightCm: 175, weightKg: 90, targetWeightKg: 82, weeklyLossKg: 0.5, activityLevel: "light" });
    expect(goals[1].targets.calories).toBe(expected.calories);
    expect(expected.calories).not.toBe(TARGETS.calories);

    const [earlier, today] = await readDaily(db, "2026-09-15", TODAY).then((d) => [d[0], d.at(-1)!]);
    expect(today.targets.calories).toBe(expected.calories);
    expect(earlier.targets.calories).toBe(TARGETS.calories);

    await push(db, server.remote, ME, AT);
    expect(server.goals.get(TODAY)).toMatchObject({ weight_kg: 90, targets: { calories: expected.calories } });
    expect(server.daily.get(TODAY)).toMatchObject({ calorie_target: expected.calories });
    await pull(db, server.remote, ME, TODAY, AT);
    expect(targetsForDate(await readGoals(db), (await readProfile(db))!, TODAY).calories).toBe(expected.calories);
  });

  it("the same weight again lays down no new plan", async () => {
    const { db } = await phone();
    await weigh(db, TODAY, 98.4);
    expect((await readGoals(db)).map((g) => g.effectiveFrom)).toEqual(["2026-08-20"]);
  });

  it("a back-dated reading touches neither the current weight nor the plan", async () => {
    const { db } = await phone();
    const { previousKg } = await weigh(db, "2026-09-12", 80);
    expect(previousKg).toBe(96.4);
    expect((await readProfile(db))!.currentWeightKg).toBe(96.0);
    expect(await readGoals(db)).toHaveLength(1);
  });

  it("weighing again the same day replaces the reading, and only the last is sent", async () => {
    const { db, server } = await phone();
    await weigh(db, TODAY, 95.8);
    await weigh(db, TODAY, 95.5);
    expect((await readWeights(db)).filter((w) => w.loggedOn === TODAY).map((w) => w.weightKg)).toEqual([95.5]);
    await push(db, server.remote, ME, AT);
    expect(server.calls.filter((c) => c === `weight ${TODAY}`)).toHaveLength(1);
    expect(server.weights.get(TODAY)).toMatchObject({ weight_kg: 95.5 });
  });
});

describe("keeping weigh-ins through syncs", () => {
  it("an unsent reading, its plan and the current weight survive a pull", async () => {
    const { db, server } = await phone();
    server.state.offline = true;
    await weigh(db, TODAY, 90);
    server.state.offline = false;
    await pull(db, server.remote, ME, TODAY, AT);
    expect((await readWeights(db)).at(-1)).toMatchObject({ loggedOn: TODAY, weightKg: 90 });
    expect((await readProfile(db))!.currentWeightKg).toBe(90);
    expect((await readGoals(db)).map((g) => g.effectiveFrom)).toEqual(["2026-08-20", TODAY]);
  });

  it("counts as something signing out would lose", async () => {
    const { db } = await phone();
    await weigh(db, TODAY, 95.5);
    expect((await outboxState(db)).changes).toBe(1);
  });

  it("Momo's note is kept with the reading and sent", async () => {
    const { db, server } = await phone();
    await weigh(db, TODAY, 95.5);
    const coach = { headline: "Holding steady", message: "Level.", tone: "steady" as const, trendVerdict: "flat" as const };
    await saveWeightCoach(db, TODAY, coach, AT);
    expect((await readWeights(db)).at(-1)!.coach).toEqual(coach);
    await push(db, server.remote, ME, AT);
    expect(server.weights.get(TODAY)).toMatchObject({ coach });
  });
});

describe("removing a weigh-in", () => {
  it("falls back to the newest reading left, on the phone and the server", async () => {
    const { db, server } = await phone();
    await deleteWeight(db, "2026-09-14", AT);
    expect((await readWeights(db)).map((w) => w.loggedOn)).toEqual(["2026-09-10"]);
    expect((await readProfile(db))!.currentWeightKg).toBe(96.4);
    await push(db, server.remote, ME, AT);
    expect([...server.weights.keys()]).toEqual(["2026-09-10"]);
    expect(Number(server.profile.current_weight_kg)).toBe(96.4);
  });

  it("a reading removed before it was ever sent never reaches the server", async () => {
    const { db, server } = await phone();
    server.state.offline = true;
    await weigh(db, TODAY, 95.5);
    await deleteWeight(db, TODAY, AT);
    server.state.offline = false;
    await push(db, server.remote, ME, AT);
    expect(server.weights.has(TODAY)).toBe(false);
    expect(server.calls).not.toContain(`weight ${TODAY}`);
  });
});

describe("saving a new plan", () => {
  const change = {
    displayName: "Mo",
    age: 32,
    gender: "male" as const,
    heightCm: 175,
    currentWeightKg: 95,
    targetWeightKg: 80,
    weeklyLossKg: 0.75,
    activityLevel: "moderate" as const,
    units: "metric" as const,
  };

  it("updates the profile, starts a plan today, and rescores today only — on the phone and the server", async () => {
    const { db, server } = await phone();
    await logFoods(db, entriesFromText("a banana", { owner: ME, date: TODAY, now: AT, newId: () => "b1" })!, AT);
    await logFoods(db, entriesFromText("a banana", { owner: ME, date: "2026-09-15", now: AT, newId: () => "b0" })!, AT);
    expect(await savePlan(db, ME, change, TODAY, AT)).toBeNull();

    const expected = computeTargets({ ...change, weightKg: 95 });
    expect(await readProfile(db)).toMatchObject({ displayName: "Mo", age: 32, targetWeightKg: 80, weeklyLossKg: 0.75, activityLevel: "moderate" });
    expect((await readGoals(db)).map((g) => [g.effectiveFrom, g.targets.calories])).toEqual([
      ["2026-08-20", TARGETS.calories],
      [TODAY, expected.calories],
    ]);
    const days = await readDaily(db, "2026-09-15", TODAY);
    expect(days.at(-1)!.targets.calories).toBe(expected.calories);
    expect(days[0].targets.calories).toBe(TARGETS.calories);
    expect((await outboxState(db)).changes).toBe(3);

    await push(db, server.remote, ME, AT);
    expect(server.profile).toMatchObject({ display_name: "Mo", age: 32, activity_level: "moderate", weekly_loss_kg: 0.75 });
    expect(server.goals.get(TODAY)).toMatchObject({ user_id: ME, targets: { calories: expected.calories } });
    expect(server.daily.get(TODAY)).toMatchObject({ calorie_target: expected.calories });
  });

  it("will not set a target above the current weight", async () => {
    const { db } = await phone();
    expect(await savePlan(db, ME, { ...change, targetWeightKg: 99 }, TODAY, AT)).toBe("Target weight cannot be above your current weight.");
    expect(await readGoals(db)).toHaveLength(1);
  });
});
