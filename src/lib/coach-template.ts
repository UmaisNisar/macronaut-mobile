import { round } from "@/lib/nutrition";
import type { PeriodStats } from "@/lib/insights";
import type { AiCoachNote, AiPeriodReport, AiWeightNote, DailyLog, Macros, ReportPeriod, Targets } from "@/lib/schemas";

/*
 * The coach note written without a model — the website's own template
 * (src/lib/ai/coach.ts), copied by script so a test can hold it to the
 * website's source. The phone uses it when the model has nothing to say:
 * no key, a model that did not answer, or no signal at all.
 */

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

function dailyBase(c: DailyCoachContext): AiCoachNote {
  const ratio = c.targets.calories
    ? c.totals.calories / c.targets.calories
    : 0;
  const proteinPct = pct(c.totals.protein, c.targets.protein);
  const remaining = Math.round(c.targets.calories - c.totals.calories);

  if (ratio >= 0.85 && ratio <= 1.05) {
    return {
      headline: "Dialled in today",
      message: `You landed at ${Math.round(c.totals.calories)} calories against a ${c.targets.calories} target, which is exactly the kind of unremarkable day that adds up. Protein came in at ${Math.round(c.totals.protein)} g, ${proteinPct}% of target. Days like this are the whole strategy.`,
      tone: "celebrate",
      nextMove:
        proteinPct < 90
          ? `Another ${Math.max(0, c.targets.protein - Math.round(c.totals.protein))} g of protein would round it off perfectly.`
          : "Repeat this tomorrow and you will not have to think about it.",
    };
  }

  if (ratio > 1.05) {
    return {
      headline: "Above target, not off course",
      message: `Today came in around ${Math.round(c.totals.calories)} calories against your ${c.targets.calories} target — about ${Math.abs(remaining)} over. That is one day, and one day does not decide a trend. Protein was ${Math.round(c.totals.protein)} g.`,
      tone: "nudge",
      nextMove:
        "Tomorrow, front-load protein at breakfast and the rest tends to settle itself.",
    };
  }

  if (ratio > 0 && ratio < 0.72) {
    return {
      headline: "You are under-fuelled",
      message: `You logged ${Math.round(c.totals.calories)} calories against a ${c.targets.calories} target. A deficit is the point, but going this far under makes it hard to hit your protein and micronutrients, and it usually rebounds later. Adding roughly ${Math.abs(remaining)} calories would put you back in range.`,
      tone: "care",
      nextMove: "A protein-heavy snack tonight closes most of that gap.",
    };
  }

  if (c.totals.calories === 0) {
    return {
      headline: "Nothing logged yet",
      message:
        "Nothing here so far today. Type whatever you have eaten in plain English and Macronaut will do the arithmetic.",
      tone: "steady",
      nextMove: "Even a rough description is enough to work with.",
    };
  }

  return {
    headline: "Solid, unspectacular, fine",
    message: `${Math.round(c.totals.calories)} calories against a ${c.targets.calories} target, with ${Math.round(c.totals.protein)} g of protein. Not a showcase day, not a problem either. Consistency is built out of exactly these.`,
    tone: "steady",
    nextMove: remaining > 150 ? `You have about ${remaining} calories left.` : "",
  };
}
function withSugar(note: AiCoachNote, c: DailyCoachContext): AiCoachNote {
  const ceiling = c.targets.sugar;
  const eaten = Math.round(c.totals.sugar);
  if (ceiling <= 0 || eaten <= ceiling) return note;

  const over = eaten - ceiling;
  // A few grams past is noise; a third past is a pattern.
  if (over < Math.max(8, ceiling * 0.15)) return note;

  return {
    ...note,
    message: `${note.message} Sugar came to ${eaten} g against a ${ceiling} g ceiling — worth a look at where it came from, remembering that fruit and milk count towards it too.`,
  };
}
export function dailyTemplate(c: DailyCoachContext): AiCoachNote {
  return withSugar(dailyBase(c), c);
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

export function weightTemplate(c: WeightCoachContext): AiWeightNote {
  const lost = round(c.startingWeightKg - c.newWeightKg, 1);
  const dayChange =
    c.previousWeightKg !== null
      ? round(c.newWeightKg - c.previousWeightKg, 1)
      : null;

  if (c.totalReadings <= 1) {
    return {
      headline: "Baseline locked in",
      message: `${c.newWeightKg} kg is your starting point. From here, what matters is the line between readings, not any single number on it. Log again in a few days and the trend starts drawing itself.`,
      tone: "steady",
      trendVerdict: "early",
    };
  }

  if (c.change14 !== null && c.change14 <= -0.5) {
    return {
      headline: "Trend is pointing down",
      message: `You are down ${Math.abs(c.change14)} kg over the last fortnight, and ${lost} kg since you started. That is real, and it is the part worth paying attention to. ${dayChange !== null && dayChange > 0 ? "Today's reading ticked up slightly, which is just noise against that." : "Keep the same pattern going."}`,
      tone: "celebrate",
      trendVerdict:
        c.ratePerWeek !== null && Math.abs(c.ratePerWeek) > c.weeklyLossKg * 1.4
          ? "ahead"
          : "on-track",
    };
  }

  if (dayChange !== null && dayChange > 0) {
    return {
      headline: "Up a little, and that is fine",
      message: `The scale moved up ${dayChange} kg since ${c.previousLabel ?? "your last reading"}. Water, salt, carbs and timing all swing daily weight by a kilo or more, so a single reading tells you almost nothing. ${lost > 0.4 ? `You are still ${lost} kg below where you started.` : "Give the trend line a few more readings."}`,
      tone: "care",
      trendVerdict: c.change14 !== null && c.change14 > 0.4 ? "up" : "flat",
    };
  }

  return {
    headline: "Holding steady",
    message: `${c.newWeightKg} kg, roughly level with your last reading. Flat stretches are normal — bodies do not lose weight on a smooth line. ${lost > 0 ? `You are ${lost} kg down from your starting weight.` : "The important thing is that the readings keep coming."}`,
    tone: "steady",
    trendVerdict: "flat",
  };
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

export function reportTemplate(c: ReportContext): AiPeriodReport {
  const s = c.current;
  const p = c.previous;
  const calDelta = round(s.avgCalories - p.avgCalories);
  const proteinDelta = round(s.avgProtein - p.avgProtein);
  const sparse = s.daysLogged < Math.max(3, s.totalDays * 0.4);

  const wins: string[] = [];
  if (s.onTargetDays > 0)
    wins.push(`Inside the calorie band on ${s.onTargetDays} of ${s.totalDays} days`);
  if (proteinDelta > 5)
    wins.push(`Protein up ${proteinDelta} g a day on the previous period`);
  if (calDelta < -50)
    wins.push(`Average intake down ${Math.abs(calDelta)} kcal a day`);
  if (s.daysLogged >= s.totalDays * 0.8)
    wins.push(`Logged ${s.daysLogged} of ${s.totalDays} days`);
  if (!wins.length) wins.push(`${s.daysLogged} days logged — the habit is forming`);

  const improvements: string[] = [];
  if (s.avgFiber < 20) improvements.push(`Fiber averaged ${s.avgFiber} g — aim closer to 25 g`);
  if (proteinDelta < -5) improvements.push(`Protein slipped ${Math.abs(proteinDelta)} g a day`);
  if (s.daysLogged < s.totalDays)
    improvements.push(`${s.totalDays - s.daysLogged} unlogged day(s) leave gaps in the picture`);
  if (!improvements.length) improvements.push("Keep the calorie spikes off the weekend");

  const weightLine =
    c.weightStart !== null && c.weightEnd !== null
      ? ` Weight moved from ${c.weightStart} kg to ${c.weightEnd} kg.`
      : "";

  return {
    title: sparse
      ? "A partial picture"
      : calDelta < -50 || proteinDelta > 5
        ? "Moving in the right direction"
        : "Steady as it goes",
    summary: sparse
      ? `You logged ${s.daysLogged} of ${s.totalDays} days, so treat this as a sketch rather than a verdict. On the days you did log, you averaged ${s.avgCalories} calories against a ${s.avgTarget} target and ${s.avgProtein} g of protein.${weightLine} More logged days would make this genuinely useful.`
      : `You averaged ${s.avgCalories} calories a day against a ${s.avgTarget} target, with ${s.avgProtein} g of protein. Compared with the previous ${p.totalDays} days that is ${calDelta === 0 ? "flat" : `${Math.abs(calDelta)} kcal ${calDelta < 0 ? "lower" : "higher"}`} and ${proteinDelta === 0 ? "level" : `${Math.abs(proteinDelta)} g of protein ${proteinDelta > 0 ? "higher" : "lower"}`}. You stayed inside the calorie band on ${s.onTargetDays} days.${weightLine}`,
    wins: wins.slice(0, 4),
    improvements: improvements.slice(0, 3),
    mission:
      proteinDelta <= 0 || s.avgProtein < 100
        ? `Hit your protein target on 5 of the next ${Math.min(7, s.totalDays)} days.`
        : `Log every day for the next ${Math.min(7, s.totalDays)} days, even the messy ones.`,
    grade: sparse ? "C" : calDelta < -50 && proteinDelta >= 0 ? "A" : "B",
  };
}
