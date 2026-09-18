import { describe, expect, it } from "vitest";

import { fakeServer } from "../helpers/fake-server";
import { memoryDb } from "../helpers/node-db";
import type { Row } from "@/lib/data/rows";
import { pull } from "@/lib/data/sync";
import { claim, readGoals, readProfile, readWeights } from "@/lib/db/local";
import { computeTargets } from "@/lib/nutrition";
import { onboardingProblem, onboardingRows, setUpAccount } from "@/lib/onboarding";
import type { OnboardingInput } from "@/lib/schemas";

/*
 * Setting an account up from the phone, by the website's
 * completeOnboardingAction: a profile, a plan from today, and a first
 * weigh-in — and nothing that would rewrite a journey already under way.
 */

const ME = "user-new";
const TODAY = "2026-09-18";
const NOW = "2026-09-18T12:00:00.000Z";
const data: OnboardingInput = {
  displayName: "Nova",
  age: 29,
  gender: "female",
  heightCm: 168,
  currentWeightKg: 84.2,
  targetWeightKg: 70,
  weeklyLossKg: 0.5,
  activityLevel: "moderate",
  units: "metric",
};
const rows = (over: Partial<Parameters<typeof onboardingRows>[0]> = {}) =>
  onboardingRows({ data, owner: ME, email: "nova@example.com", existing: null, hasWeights: false, today: TODAY, now: NOW, ...over });

describe("the rows a new account starts with", () => {
  it("are a profile, a plan from today with the website's targets, and a first weigh-in", () => {
    const { profile, goal, weight } = rows();
    expect(profile).toMatchObject({
      id: ME,
      email: "nova@example.com",
      display_name: "Nova",
      starting_weight_kg: 84.2,
      current_weight_kg: 84.2,
      target_weight_kg: 70,
      onboarded_at: NOW,
    });
    expect(goal).toMatchObject({ user_id: ME, effective_from: TODAY, weight_kg: 84.2 });
    expect(goal.targets).toEqual(
      computeTargets({ age: 29, gender: "female", heightCm: 168, weightKg: 84.2, targetWeightKg: 70, weeklyLossKg: 0.5, activityLevel: "moderate" }),
    );
    expect(weight).toEqual({ user_id: ME, logged_on: TODAY, weight_kg: 84.2, note: null, coach: null });
  });

  it("keep the starting line, the first set-up date and the name of an account set up before", () => {
    const existing: Row = { id: ME, display_name: "Nova B", starting_weight_kg: "90.0", onboarded_at: "2026-06-01T08:00:00+00:00" };
    const { profile } = rows({ existing, data: { ...data, displayName: undefined } });
    expect(profile.starting_weight_kg).toBe("90.0");
    expect(profile.onboarded_at).toBe("2026-06-01T08:00:00+00:00");
    expect(profile.display_name).toBe("Nova B");
  });

  it("add no weigh-in when there already is one", () => {
    expect(rows({ hasWeights: true }).weight).toBeNull();
  });
});

describe("what setup refuses", () => {
  it("takes a sensible account", () => {
    expect(onboardingProblem(data)).toBeNull();
  });

  it("refuses a target above the current weight, as the website does", () => {
    expect(onboardingProblem({ ...data, targetWeightKg: 90 })).toMatch(/fat loss/);
  });

  it("refuses an age out of range", () => {
    expect(onboardingProblem({ ...data, age: 9 })).not.toBeNull();
  });
});

describe("setting an account up", () => {
  it("writes to the server as the person, and the next pull brings it onto the phone", async () => {
    const { db } = await memoryDb();
    await claim(db, ME);
    const server = fakeServer({ profile: null, goals: [] });

    await pull(db, server.remote, ME, TODAY, NOW);
    expect(await readProfile(db)).toBeNull();

    await setUpAccount(server.remote, { data, owner: ME, email: "nova@example.com", today: TODAY, now: NOW });
    expect(server.calls.slice(-3)).toEqual(["save profile", `goal ${TODAY}`, `weight ${TODAY}`]);

    await pull(db, server.remote, ME, TODAY, NOW);
    const profile = await readProfile(db);
    expect(profile).toMatchObject({ id: ME, displayName: "Nova", startingWeightKg: 84.2, targetWeightKg: 70, activityLevel: "moderate" });
    expect((await readGoals(db)).map((g) => [g.effectiveFrom, g.targets.calories])).toEqual([[TODAY, rows().goal.targets.calories]]);
    expect((await readWeights(db)).map((w) => [w.loggedOn, w.weightKg])).toEqual([[TODAY, 84.2]]);
  });

  it("leaves an account's weigh-ins alone when it is set up again", async () => {
    const server = fakeServer({
      profile: null,
      goals: [],
      weights: [{ id: "w1", user_id: ME, logged_on: "2026-09-01", weight_kg: "86.0", note: null, coach: null, created_at: "2026-09-01T07:00:00Z" }],
    });
    await setUpAccount(server.remote, { data, owner: ME, email: null, today: TODAY, now: NOW });
    expect([...server.weights.keys()]).toEqual(["2026-09-01"]);
  });
});
