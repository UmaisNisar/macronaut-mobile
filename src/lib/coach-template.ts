import { round } from "@/lib/nutrition";
import type { AiCoachNote, AiWeightNote, Macros, Targets } from "@/lib/schemas";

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
