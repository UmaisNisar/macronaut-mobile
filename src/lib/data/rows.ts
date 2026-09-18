import type {
  DailyLog,
  DayStatus,
  FoodEntry,
  GoalSnapshot,
  Profile,
  Targets,
  WeightLog,
} from "@/lib/schemas";

/**
 * Database rows into app types.
 *
 * Postgres speaks snake_case and hands numerics back as strings often enough
 * that every number goes through `num`. These mirror the website's mappers
 * deliberately: both apps read the same tables, so a disagreement here would
 * mean the same row meaning two different things.
 */

export type Row = Record<string, any>;

const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : fallback;
};

export function toProfile(r: Row): Profile {
  return {
    id: r.id,
    email: r.email ?? null,
    displayName: r.display_name ?? null,
    age: num(r.age, 30),
    gender: r.gender,
    heightCm: num(r.height_cm, 170),
    startingWeightKg: num(r.starting_weight_kg),
    currentWeightKg: num(r.current_weight_kg),
    targetWeightKg: num(r.target_weight_kg),
    weeklyLossKg: num(r.weekly_loss_kg, 0.5),
    activityLevel: r.activity_level,
    units: r.units,
    onboardedAt: r.onboarded_at ?? null,
    reminderHour: typeof r.reminder_hour === "number" ? r.reminder_hour : null,
    timeZone: r.time_zone ?? null,
    createdAt: r.created_at,
  };
}

export function toGoal(r: Row): GoalSnapshot {
  return {
    id: r.id,
    userId: r.user_id,
    effectiveFrom: r.effective_from,
    age: num(r.age),
    gender: r.gender,
    heightCm: num(r.height_cm),
    weightKg: num(r.weight_kg),
    targetWeightKg: num(r.target_weight_kg),
    weeklyLossKg: num(r.weekly_loss_kg),
    activityLevel: r.activity_level,
    targets: r.targets as Targets,
    createdAt: r.created_at,
  };
}

export function toFood(r: Row): FoodEntry {
  return {
    id: r.id,
    userId: r.user_id,
    logDate: r.log_date,
    meal: r.meal,
    name: r.name,
    quantity: r.quantity,
    emoji: r.emoji,
    calories: num(r.calories),
    protein: num(r.protein),
    carbs: num(r.carbs),
    fat: num(r.fat),
    fiber: num(r.fiber),
    sugar: num(r.sugar),
    confidence: r.confidence,
    assumptions: r.assumptions ?? [],
    alternatives: r.alternatives ?? [],
    rawInput: r.raw_input ?? "",
    source: r.source,
    createdAt: r.created_at,
  };
}

export function toDaily(r: Row): DailyLog {
  return {
    id: r.id,
    userId: r.user_id,
    logDate: r.log_date,
    targets: {
      bmr: num(r.bmr),
      tdee: num(r.tdee),
      calories: num(r.calorie_target),
      deficit: num(r.deficit),
      protein: num(r.protein_target),
      carbs: num(r.carb_target),
      fat: num(r.fat_target),
      fiber: num(r.fiber_target),
      // daily_logs stores no sugar ceiling; it is a pure function of the
      // calorie target that is stored, so deriving it keeps old rows and new
      // ones consistent — and matches what the website derives.
      sugar: Math.round((num(r.calorie_target) * 0.1) / 4),
      deficitClamped: Boolean(r.deficit_clamped),
    },
    totals: {
      calories: num(r.total_calories),
      protein: num(r.total_protein),
      carbs: num(r.total_carbs),
      fat: num(r.total_fat),
      fiber: num(r.total_fiber),
      sugar: num(r.total_sugar),
    },
    entryCount: num(r.entry_count),
    score: num(r.score),
    status: r.status as DayStatus,
    coach: r.coach ?? null,
    coachGeneratedAt: r.coach_generated_at ?? null,
    coachSignature: r.coach_signature ?? null,
  };
}

export function toWeight(r: Row): WeightLog {
  return {
    id: r.id,
    userId: r.user_id,
    loggedOn: r.logged_on,
    weightKg: num(r.weight_kg),
    note: r.note ?? null,
    coach: r.coach ?? null,
    createdAt: r.created_at,
  };
}
