import type { FoodEntry } from "@/lib/schemas";
import type { Iso } from "@/lib/date";

/**
 * What persistence has to agree on, independent of where the rows live.
 *
 * The phone will keep its own copy in SQLite and sync, so the wide `DataStore`
 * interface the website uses — Postgres queries, a JSON file, an admin client —
 * has no place here. What does belong is the shared *meaning*: what counts as
 * the same food, and what makes one worth offering as a one-tap repeat. Those
 * answers must match the website's or the same account would rank its own
 * meals differently on each device.
 */

/** A food worth offering as a one-tap repeat. */
export type FrequentFood = {
  /** Latest entry with this name; the row that gets copied. */
  entryId: string;
  name: string;
  emoji: string;
  quantity: string;
  calories: number;
  /** How many times it has been logged in the window we looked at. */
  count: number;
  lastLoggedOn: Iso;
};

/** One place decides what counts as "the same food". */
export function foodKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Rank logged foods into repeat suggestions: how often you have eaten it, with
 * recency breaking ties, keyed on the name so "Scrambled Eggs" logged ten times
 * is one chip.
 */
export function rankFrequentFoods(
  entries: FoodEntry[],
  limit: number,
): FrequentFood[] {
  const byName = new Map<string, { latest: FoodEntry; count: number }>();

  for (const entry of entries) {
    const key = entry.name.trim().toLowerCase();
    const seen = byName.get(key);
    if (!seen) {
      byName.set(key, { latest: entry, count: 1 });
      continue;
    }
    seen.count += 1;
    if (entry.createdAt > seen.latest.createdAt) seen.latest = entry;
  }

  return [...byName.values()]
    .sort(
      (a, b) =>
        b.count - a.count ||
        b.latest.createdAt.localeCompare(a.latest.createdAt),
    )
    .slice(0, limit)
    .map(({ latest, count }) => ({
      entryId: latest.id,
      name: latest.name,
      emoji: latest.emoji,
      quantity: latest.quantity,
      calories: latest.calories,
      count,
      lastLoggedOn: latest.logDate,
    }));
}
