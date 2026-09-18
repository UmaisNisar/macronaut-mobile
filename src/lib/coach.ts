import type { DailyCoachContext, WeightCoachContext } from "@/lib/coach-template";
import { addDays, relativeDayLabel, type Iso } from "@/lib/date";
import { computeStreaks, weightStats } from "@/lib/insights";
import { computeJourney, round } from "@/lib/nutrition";
import type { DailyLog, FoodEntry, Macros, Profile, WeightLog } from "@/lib/schemas";

/**
 * The coach note's bookkeeping, the website's way.
 *
 * A note is kept on the day's `daily_logs` row with a fingerprint of the
 * intake it was written for. The website regenerates a note whose fingerprint
 * no longer matches the day, so the phone computes it byte for byte the same:
 * a note written here is current there, and the other way round, and neither
 * app spends a model call redoing the other's work.
 */

/** SHA-1, hex. Small and synchronous, so it runs the same in the app and the tests. */
export function sha1Hex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const bitLength = bytes.length * 8;
  const padded = new Uint8Array((((bytes.length + 8) >> 6) + 1) << 6);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLength / 2 ** 32));
  view.setUint32(padded.length - 4, bitLength >>> 0);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  const rotl = (x: number, n: number) => (x << n) | (x >>> (32 - n));

  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 80; i++) w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let [a, b, c, d, e] = [h0, h1, h2, h3, h4];
    for (let i = 0; i < 80; i++) {
      const [f, k] =
        i < 20
          ? [(b & c) | (~b & d), 0x5a827999]
          : i < 40
            ? [b ^ c ^ d, 0x6ed9eba1]
            : i < 60
              ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc]
              : [b ^ c ^ d, 0xca62c1d6];
      const t = (rotl(a, 5) + f + e + k + w[i]) >>> 0;
      e = d;
      d = c;
      c = rotl(b, 30) >>> 0;
      b = a;
      a = t;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }
  return [h0, h1, h2, h3, h4].map((h) => h.toString(16).padStart(8, "0")).join("");
}

/** The website's coachSignature (src/server/core.ts). */
export function coachSignature(totals: Macros, entryCount: number): string {
  return sha1Hex(
    [
      Math.round(totals.calories),
      Math.round(totals.protein),
      Math.round(totals.carbs),
      Math.round(totals.fat),
      Math.round(totals.fiber),
      Math.round(totals.sugar),
      entryCount,
    ].join("|"),
  ).slice(0, 16);
}

/** Whether a day with food on it needs a new note. */
export function coachIsStale(day: DailyLog): boolean {
  return day.entryCount > 0 && (!day.coach || day.coachSignature !== coachSignature(day.totals, day.entryCount));
}

/**
 * What the coach is told about a day — ensureDailyCoachAction's context,
 * built from the phone's copy. `days` should reach back as far as the phone
 * holds (the website looks 60 days back for the streak; the phone keeps 42,
 * which only matters to a streak longer than that).
 */
export function coachContext(input: {
  date: Iso;
  today: Iso;
  day: DailyLog;
  entries: FoodEntry[];
  days: DailyLog[];
  weights: WeightLog[];
  profile: Profile;
}): DailyCoachContext {
  const { date, day } = input;
  const weekBefore = new Set(Array.from({ length: 7 }, (_, i) => addDays(date, -(i + 1))));
  const recent = input.days
    .filter((d) => weekBefore.has(d.logDate))
    .sort((a, b) => a.logDate.localeCompare(b.logDate));
  const history = input.days.filter((d) => d.logDate >= addDays(date, -60) && d.logDate <= date);
  return {
    dateLabel: relativeDayLabel(date, input.today),
    totals: day.totals,
    targets: day.targets,
    entryNames: input.entries.map((e) => `${e.quantity} ${e.name}`),
    score: day.score,
    recentDays: [...recent]
      .reverse()
      .filter((d) => d.entryCount > 0)
      .slice(0, 5)
      .map((d) => ({
        label: relativeDayLabel(d.logDate, date),
        calories: d.totals.calories,
        target: d.targets.calories,
        protein: d.totals.protein,
      })),
    streakDays: computeStreaks(history, date).logging,
    weightNoteKg: input.weights.at(-1)?.weightKg ?? null,
    targetWeightKg: input.profile.targetWeightKg,
    weeklyLossKg: input.profile.weeklyLossKg,
  };
}

/**
 * What the coach is told about a weigh-in — ensureWeightCoachAction's
 * context: the reading, the one before it, and the trend up to it (never
 * readings after it, so a back-dated weigh-in is judged in its own time).
 * Null if the reading is not on the phone.
 */
export function weightCoachContext(input: {
  date: Iso;
  today: Iso;
  weights: WeightLog[];
  profile: Profile;
}): WeightCoachContext | null {
  const { date, today, profile } = input;
  const all = [...input.weights].sort((a, b) => a.loggedOn.localeCompare(b.loggedOn));
  const index = all.findIndex((w) => w.loggedOn === date);
  if (index < 0) return null;
  const row = all[index];
  const upTo = all.slice(0, index + 1);
  const stats = weightStats(upTo, today);
  const journey = computeJourney({
    startKg: profile.startingWeightKg,
    currentKg: row.weightKg,
    targetKg: profile.targetWeightKg,
    weeklyLossKg: profile.weeklyLossKg,
    fromIsoDate: today,
  });
  const previous = index > 0 ? all[index - 1] : null;
  return {
    newWeightKg: round(row.weightKg, 1),
    previousWeightKg: previous ? round(previous.weightKg, 1) : null,
    previousLabel: previous ? relativeDayLabel(previous.loggedOn, today) : null,
    change7: stats.change7,
    change14: stats.change14,
    ratePerWeek: stats.ratePerWeek,
    startingWeightKg: round(profile.startingWeightKg, 1),
    targetWeightKg: round(profile.targetWeightKg, 1),
    weeklyLossKg: profile.weeklyLossKg,
    totalReadings: upTo.length,
    percentToGoal: journey.percent,
  };
}
