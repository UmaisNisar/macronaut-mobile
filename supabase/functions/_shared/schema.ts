import { z } from "zod";

/**
 * The shape a meal reading must have before it leaves the function — the
 * app's own `AiFoodAnalysis` (src/lib/schemas.ts), repeated here because the
 * function is bundled on its own and cannot reach into the app. A test runs
 * both over the same answers so the two cannot quietly disagree.
 */

const MealSlot = z.enum(["breakfast", "lunch", "dinner", "snack", "drink"]);
const Confidence = z.enum(["high", "medium", "low"]);

const AiFoodAlternative = z.object({
  name: z.string().min(1).max(120),
  emoji: z.string().max(8).default("🍽️"),
  estimatedQuantity: z.string().max(120).default("1 serving"),
  calories: z.number().min(0).max(8000),
  protein: z.number().min(0).max(600),
  carbs: z.number().min(0).max(900),
  fat: z.number().min(0).max(500),
  fiber: z.number().min(0).max(200).default(0),
  sugar: z.number().min(0).max(400).default(0),
});

export const AiFoodItem = z.object({
  name: z.string().min(1).max(120),
  emoji: z.string().max(8).default("🍽️"),
  meal: MealSlot.catch("snack"),
  estimatedQuantity: z.string().max(120).default("1 serving"),
  calories: z.number().min(0).max(8000),
  protein: z.number().min(0).max(600),
  carbs: z.number().min(0).max(900),
  fat: z.number().min(0).max(500),
  fiber: z.number().min(0).max(200).default(0),
  sugar: z.number().min(0).max(400).default(0),
  confidence: Confidence.catch("medium"),
  assumptions: z.array(z.string().max(240)).max(6).default([]),
  alternatives: z.array(AiFoodAlternative).max(2).default([]),
});
export type AiFoodItem = z.infer<typeof AiFoodItem>;

export const AiFoodAnalysis = z.object({
  foods: z.array(AiFoodItem).min(1).max(30),
  assumptions: z.array(z.string().max(300)).max(12).default([]),
  note: z.string().max(400).default(""),
});
export type AiFoodAnalysis = z.infer<typeof AiFoodAnalysis>;

/** What the phone may send. Sizes match the website's own limits. */
export const ReadMealRequest = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("text"),
    text: z.string().trim().min(2).max(2000),
    today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  z.object({
    kind: z.literal("photo"),
    imageBase64: z.string().min(32).max(6_000_000),
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp", "image/heic"]),
    note: z.string().trim().max(240).optional(),
    today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  z.object({
    kind: z.literal("barcode"),
    code: z.string().trim().regex(/^\d{6,14}$/, "That does not look like a barcode."),
    today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
]);
export type ReadMealRequest = z.infer<typeof ReadMealRequest>;

const Grams = z.number().min(0).max(100_000);
const MacrosIn = z.object({ calories: Grams, protein: Grams, carbs: Grams, fat: Grams, fiber: Grams, sugar: Grams });

/** A day as the phone sees it — the website's DailyCoachContext, bounded. */
const DailyCoachRequest = z.object({
  kind: z.literal("daily").default("daily"),
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  context: z.object({
    dateLabel: z.string().min(1).max(40),
    totals: MacrosIn,
    targets: MacrosIn,
    entryNames: z.array(z.string().max(200)).max(60),
    score: z.number().min(0).max(100),
    recentDays: z
      .array(z.object({ label: z.string().max(40), calories: Grams, target: Grams, protein: Grams }))
      .max(7),
    streakDays: z.number().int().min(0).max(5000),
    weightNoteKg: z.number().min(0).max(700).nullable(),
    targetWeightKg: z.number().min(0).max(700),
    weeklyLossKg: z.number().min(0).max(5),
  }),
});

const Kg = z.number().min(0).max(700);
const KgChange = z.number().min(-200).max(200).nullable();

/** A new weigh-in — the website's WeightCoachContext, bounded. */
const WeightCoachRequest = z.object({
  kind: z.literal("weight"),
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  context: z.object({
    newWeightKg: Kg,
    previousWeightKg: Kg.nullable(),
    previousLabel: z.string().max(40).nullable(),
    change7: KgChange,
    change14: KgChange,
    ratePerWeek: KgChange,
    startingWeightKg: Kg,
    targetWeightKg: Kg,
    weeklyLossKg: z.number().min(0).max(5),
    totalReadings: z.number().int().min(1).max(100_000),
    percentToGoal: z.number().min(0).max(1),
  }),
});

const Num = z.number().min(-100_000).max(100_000);
const Stats = z.object({
  startIso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endIso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  totalDays: z.number().int().min(1).max(60),
  daysLogged: z.number().int().min(0).max(60),
  avgCalories: Num,
  avgTarget: Num,
  avgProtein: Num,
  avgCarbs: Num,
  avgFat: Num,
  avgFiber: Num,
  avgSugar: Num,
  avgSugarTarget: Num,
  daysOverSugar: z.number().int().min(0).max(60),
  avgScore: Num,
  onTargetDays: z.number().int().min(0).max(60),
  consistency: z.number().min(0).max(1),
});

/** A period to review — the website's ReportContext, bounded to what the prompt reads. */
const ReportRequest = z.object({
  kind: z.literal("report"),
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  context: z.object({
    period: z.enum(["7d", "14d", "30d"]),
    current: Stats,
    previous: Stats,
    days: z
      .array(
        z.object({
          logDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          entryCount: z.number().int().min(0).max(500),
          score: z.number().min(0).max(100),
          totals: z.object({ calories: Num, protein: Num }),
          targets: z.object({ calories: Num }),
        }),
      )
      .max(31),
    weightStart: z.number().min(0).max(700).nullable(),
    weightEnd: z.number().min(0).max(700).nullable(),
    targetWeightKg: z.number().min(0).max(700),
    weeklyLossKg: z.number().min(0).max(5),
  }),
});

export const WriteCoachRequest = z.union([WeightCoachRequest, ReportRequest, DailyCoachRequest]);
export type WriteCoachRequest = z.infer<typeof WriteCoachRequest>;

/** A period review's shape — the app's AiPeriodReport. */
export const AiPeriodReport = z.object({
  title: z.string().min(1).max(90),
  summary: z.string().min(1).max(1400),
  wins: z.array(z.string().max(200)).max(6).default([]),
  improvements: z.array(z.string().max(200)).max(6).default([]),
  mission: z.string().max(260).default(""),
  grade: z.enum(["A", "B", "C", "D"]).catch("B"),
});
export type AiPeriodReport = z.infer<typeof AiPeriodReport>;

/** A weigh-in note's shape — the app's AiWeightNote. */
export const AiWeightNote = z.object({
  headline: z.string().min(1).max(90),
  message: z.string().min(1).max(900),
  tone: z.enum(["celebrate", "steady", "nudge", "care"]).catch("steady"),
  trendVerdict: z.enum(["ahead", "on-track", "slow", "flat", "up", "early"]).catch("on-track"),
});
export type AiWeightNote = z.infer<typeof AiWeightNote>;

/** The note's shape — the app's AiCoachNote. */
export const AiCoachNote = z.object({
  headline: z.string().min(1).max(90),
  message: z.string().min(1).max(900),
  tone: z.enum(["celebrate", "steady", "nudge", "care"]).catch("steady"),
  nextMove: z.string().max(220).default(""),
});
export type AiCoachNote = z.infer<typeof AiCoachNote>;

/** What the account function is asked to do. */
export const AccountRequest = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status") }),
  z.object({ action: z.literal("save-key"), key: z.string().max(400), today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  z.object({ action: z.literal("remove-key") }),
  z.object({ action: z.literal("reset") }),
  z.object({ action: z.literal("delete") }),
]);
