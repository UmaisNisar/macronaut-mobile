/*
 * How the website turns a day into the coach prompt (src/lib/ai/coach.ts),
 * copied by script. A test compares these blocks with the website's source.
 */

type Macros = { calories: number; protein: number; carbs: number; fat: number; fiber: number; sugar: number };
type Targets = Macros;
/** The parts of the app's types the report prompt reads. */
type ReportPeriod = "7d" | "14d" | "30d";
type PeriodStats = {
  startIso: string;
  endIso: string;
  totalDays: number;
  daysLogged: number;
  avgCalories: number;
  avgTarget: number;
  avgProtein: number;
  avgCarbs: number;
  avgFat: number;
  avgFiber: number;
  avgSugar: number;
  avgSugarTarget: number;
  daysOverSugar: number;
  avgScore: number;
  onTargetDays: number;
  consistency: number;
};
type DailyLog = {
  logDate: string;
  entryCount: number;
  score: number;
  totals: { calories: number; protein: number };
  targets: { calories: number };
};
const round = (n: number, dp = 0) => Math.round(n * 10 ** dp) / 10 ** dp;

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

export type DailyCoachContext = {
  dateLabel: string;
  totals: Macros;
  targets: Targets;
  entryNames: string[];
  score: number;
  recentDays: { label: string; calories: number; target: number; protein: number }[];
  streakDays: number;
  weightNoteKg: number | null;
  targetWeightKg: number;
  weeklyLossKg: number;
};

export function dailyPrompt(c: DailyCoachContext): string {
  const recent = c.recentDays.length
    ? c.recentDays
        .map(
          (d) =>
            `- ${d.label}: ${Math.round(d.calories)} kcal (target ${Math.round(d.target)}), ${Math.round(d.protein)} g protein`,
        )
        .join("\n")
    : "- no earlier days logged yet";

  return `TODAY (${c.dateLabel})
Calories: ${Math.round(c.totals.calories)} of ${c.targets.calories} target (${pct(c.totals.calories, c.targets.calories)}%)
Protein: ${Math.round(c.totals.protein)} g of ${c.targets.protein} g (${pct(c.totals.protein, c.targets.protein)}%)
Carbs: ${Math.round(c.totals.carbs)} g of ${c.targets.carbs} g
Fat: ${Math.round(c.totals.fat)} g of ${c.targets.fat} g
Fiber: ${Math.round(c.totals.fiber)} g of ${c.targets.fiber} g
Sugar: ${Math.round(c.totals.sugar)} g of ${c.targets.sugar} g ceiling (${pct(c.totals.sugar, c.targets.sugar)}%)
Daily score: ${c.score}/100
Foods logged: ${c.entryNames.slice(0, 12).join(", ") || "none"}

RECENT DAYS (most recent first)
${recent}

CONTEXT
Logging streak: ${c.streakDays} day(s)
Current weight: ${c.weightNoteKg ? `${c.weightNoteKg} kg` : "not logged recently"}
Target weight: ${c.targetWeightKg} kg at ${c.weeklyLossKg} kg/week

Write today's debrief.`;
}

export type WeightCoachContext = {
  newWeightKg: number;
  previousWeightKg: number | null;
  previousLabel: string | null;
  change7: number | null;
  change14: number | null;
  ratePerWeek: number | null;
  startingWeightKg: number;
  targetWeightKg: number;
  weeklyLossKg: number;
  totalReadings: number;
  percentToGoal: number;
};

export function weightPrompt(c: WeightCoachContext): string {
  const fmt = (v: number | null, unit = "kg") =>
    v === null ? "not enough data" : `${v > 0 ? "+" : ""}${v} ${unit}`;

  return `NEW READING: ${c.newWeightKg} kg
Previous reading: ${c.previousWeightKg !== null ? `${c.previousWeightKg} kg (${c.previousLabel})` : "none"}
Change over ~7 days: ${fmt(c.change7)}
Change over ~14 days: ${fmt(c.change14)}
Trend line over last 28 days: ${c.ratePerWeek === null ? "not enough data" : `${c.ratePerWeek} kg/week`}

JOURNEY
Starting weight: ${c.startingWeightKg} kg
Target weight: ${c.targetWeightKg} kg
Lost so far: ${round(c.startingWeightKg - c.newWeightKg, 1)} kg
Remaining: ${round(Math.max(0, c.newWeightKg - c.targetWeightKg), 1)} kg
Progress to goal: ${Math.round(c.percentToGoal * 100)}%
Intended rate: ${c.weeklyLossKg} kg/week
Total readings logged: ${c.totalReadings}

React to this reading.`;
}

export type ReportContext = {
  period: ReportPeriod;
  current: PeriodStats;
  previous: PeriodStats;
  days: DailyLog[];
  weightStart: number | null;
  weightEnd: number | null;
  targetWeightKg: number;
  weeklyLossKg: number;
};

const PERIOD_LABEL: Record<ReportPeriod, string> = {
  "7d": "last 7 days",
  "14d": "last 14 days",
  "30d": "last 30 days",
};

export function reportPrompt(c: ReportContext): string {
  const skeleton = c.days
    .slice(-30)
    .map(
      (d) =>
        `${d.logDate}: ${d.entryCount === 0 ? "not logged" : `${Math.round(d.totals.calories)}/${d.targets.calories} kcal, ${Math.round(d.totals.protein)} g protein, score ${d.score}`}`,
    )
    .join("\n");

  const block = (label: string, s: PeriodStats) =>
    `${label} (${s.startIso} to ${s.endIso})
  days logged: ${s.daysLogged} of ${s.totalDays}
  avg calories: ${s.avgCalories} (avg target ${s.avgTarget})
  avg protein: ${s.avgProtein} g
  avg carbs: ${s.avgCarbs} g | avg fat: ${s.avgFat} g | avg fiber: ${s.avgFiber} g
  avg sugar: ${s.avgSugar} g against a ${s.avgSugarTarget} g ceiling, over it on ${s.daysOverSugar} day(s)
  avg daily score: ${s.avgScore}
  days inside calorie band: ${s.onTargetDays}
  consistency: ${Math.round(s.consistency * 100)}%`;

  return `PERIOD: ${PERIOD_LABEL[c.period]}

${block("CURRENT", c.current)}

${block("PREVIOUS PERIOD OF EQUAL LENGTH", c.previous)}

WEIGHT
  start of period: ${c.weightStart !== null ? `${c.weightStart} kg` : "no reading"}
  end of period: ${c.weightEnd !== null ? `${c.weightEnd} kg` : "no reading"}
  target: ${c.targetWeightKg} kg at ${c.weeklyLossKg} kg/week

DAY BY DAY
${skeleton}

Write the review.`;
}
