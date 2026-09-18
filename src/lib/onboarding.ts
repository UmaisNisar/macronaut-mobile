import type { Row } from "@/lib/data/rows";
import type { Remote } from "@/lib/data/sync";
import { computeTargets } from "@/lib/nutrition";
import { OnboardingInput, type OnboardingInput as Input } from "@/lib/schemas";

/**
 * Setting up an account: the website's completeOnboardingAction, as rows.
 *
 * A new account is made online (signing up needs the network anyway), so
 * these go straight to the server as the signed-in person rather than
 * through the phone's queue. The next pull brings them down like any other
 * row.
 */

export type OnboardingRows = { profile: Row; goal: Row; weight: Row | null };

/** Null when the input will do, or the first thing wrong with it. */
export function onboardingProblem(raw: unknown): string | null {
  const parsed = OnboardingInput.safeParse(raw);
  return parsed.success ? null : (parsed.error.issues[0]?.message ?? "Some details need another look.");
}

export function onboardingRows(input: {
  data: Input;
  owner: string;
  email: string | null;
  /** The server's profile row, if the account already had one. */
  existing: Row | null;
  /** Whether the account already has a weigh-in. */
  hasWeights: boolean;
  today: string;
  now: string;
}): OnboardingRows {
  const { data, owner, email, existing, hasWeights, today, now } = input;
  const targets = computeTargets({
    age: data.age,
    gender: data.gender,
    heightCm: data.heightCm,
    weightKg: data.currentWeightKg,
    targetWeightKg: data.targetWeightKg,
    weeklyLossKg: data.weeklyLossKg,
    activityLevel: data.activityLevel,
  });

  const profile: Row = {
    id: owner,
    email,
    display_name: data.displayName ?? (existing?.display_name as string | null | undefined) ?? null,
    age: data.age,
    gender: data.gender,
    height_cm: data.heightCm,
    // The starting weight is set once: it anchors the whole journey.
    starting_weight_kg: existing?.starting_weight_kg ?? data.currentWeightKg,
    current_weight_kg: data.currentWeightKg,
    target_weight_kg: data.targetWeightKg,
    weekly_loss_kg: data.weeklyLossKg,
    activity_level: data.activityLevel,
    units: data.units,
    onboarded_at: existing?.onboarded_at ?? now,
  };

  const goal: Row = {
    user_id: owner,
    effective_from: today,
    age: data.age,
    gender: data.gender,
    height_cm: data.heightCm,
    weight_kg: data.currentWeightKg,
    target_weight_kg: data.targetWeightKg,
    weekly_loss_kg: data.weeklyLossKg,
    activity_level: data.activityLevel,
    targets,
  };

  // The first weigh-in is the starting line, unless there already is one.
  const weight = hasWeights ? null : { user_id: owner, logged_on: today, weight_kg: data.currentWeightKg, note: null, coach: null };

  return { profile, goal, weight };
}

/**
 * Write the account's first profile, plan and weigh-in, as the signed-in
 * person. Reads the server's own profile and weigh-ins first rather than the
 * phone's copy, which for a new account may not have been pulled yet.
 */
export async function setUpAccount(
  remote: Remote,
  input: { data: Input; owner: string; email: string | null; today: string; now: string },
): Promise<void> {
  const [existing, weights] = await Promise.all([remote.profile(), remote.weights()]);
  const rows = onboardingRows({ ...input, existing, hasWeights: weights.length > 0 });
  // The profile first: the other two hang off the account, and a plan with no
  // profile would leave the phone with targets for nobody.
  await remote.saveProfile(rows.profile);
  await remote.upsertGoal(rows.goal);
  if (rows.weight) await remote.upsertWeight(rows.weight);
}
