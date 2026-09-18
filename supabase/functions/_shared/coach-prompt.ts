/*
 * How the website turns a day into the coach prompt (src/lib/ai/coach.ts),
 * copied by script. A test compares these blocks with the website's source.
 */

type Macros = { calories: number; protein: number; carbs: number; fat: number; fiber: number; sugar: number };
type Targets = Macros;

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
