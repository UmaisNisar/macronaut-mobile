import type { Row } from "@/lib/data/rows";
import { toDaily, toFood, toGoal, toProfile, toWeight } from "@/lib/data/rows";

/**
 * Take your data with you — the website's /api/export, built on the phone.
 *
 * The same three files, byte for byte in shape: JSON for everything, in a
 * form that could be read back in, and CSV for the two tables anyone wants in
 * a spreadsheet. Built from the server's rows rather than the phone's copy,
 * which only holds the last few weeks of meals.
 */

export type ExportKind = "all" | "food" | "weight";

export type ExportRows = {
  profile: Row;
  goals: Row[];
  food: Row[];
  daily: Row[];
  weights: Row[];
  achievements: Row[];
};

export type ExportFile = { body: string; filename: string; mimeType: string };

/** RFC 4180: quote everything, double any embedded quotes. */
export function csv(rows: (string | number | null | undefined)[][]): string {
  return rows.map((row) => row.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
}

/** The website's achievements, as its store hands them back. */
function toAchievement(r: Row) {
  return { key: r.key as string, unlockedOn: r.unlocked_on as string };
}

export function buildExport(kind: ExportKind, rows: ExportRows, today: string): ExportFile {
  if (kind === "food") {
    const entries = rows.food.map(toFood);
    return {
      body: csv([
        ["date", "meal", "name", "quantity", "calories", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "confidence", "source", "logged_at"],
        ...entries.map((e) => [
          e.logDate, e.meal, e.name, e.quantity, e.calories,
          e.protein, e.carbs, e.fat, e.fiber, e.sugar,
          e.confidence, e.source, e.createdAt,
        ]),
      ]),
      filename: `macronaut-food-${today}.csv`,
      mimeType: "text/csv",
    };
  }

  if (kind === "weight") {
    const weights = rows.weights.map(toWeight);
    return {
      body: csv([["date", "weight_kg", "note", "logged_at"], ...weights.map((w) => [w.loggedOn, w.weightKg, w.note, w.createdAt])]),
      filename: `macronaut-weight-${today}.csv`,
      mimeType: "text/csv",
    };
  }

  return {
    body: JSON.stringify(
      {
        exportedOn: today,
        app: "macronaut",
        schema: 1,
        profile: toProfile(rows.profile),
        goalSnapshots: rows.goals.map(toGoal),
        foodEntries: rows.food.map(toFood),
        dailyLogs: rows.daily.map(toDaily),
        weightLogs: rows.weights.map(toWeight),
        achievements: rows.achievements.map(toAchievement),
      },
      null,
      2,
    ),
    filename: `macronaut-export-${today}.json`,
    mimeType: "application/json",
  };
}
