import { supabase } from "@/lib/supabase/client";
import { toDaily, toFood, toGoal, toProfile, toWeight } from "@/lib/data/rows";
import type {
  DailyLog,
  FoodEntry,
  GoalSnapshot,
  Profile,
  WeightLog,
} from "@/lib/schemas";
import type { Iso } from "@/lib/date";

/**
 * Reads, straight from Postgres.
 *
 * No user id is passed to any of these. Row-level security scopes every table
 * to `auth.uid()`, so "my rows" is enforced by the database rather than by a
 * filter the client could forget — the same guarantee the website relies on.
 *
 * This is the network layer only. The device's own copy, and deciding when to
 * ask at all, comes next; keeping that separate means the sync layer has one
 * obvious thing to wrap.
 */

function fail(what: string, error: { message: string }): never {
  throw new Error(`Could not ${what}: ${error.message}`);
}

export async function fetchProfile(): Promise<Profile | null> {
  const { data, error } = await supabase.from("profiles").select("*").maybeSingle();
  if (error) fail("load your profile", error);
  return data ? toProfile(data) : null;
}

export async function fetchGoalSnapshots(): Promise<GoalSnapshot[]> {
  const { data, error } = await supabase
    .from("goal_snapshots")
    .select("*")
    .order("effective_from", { ascending: true });
  if (error) fail("load your plan history", error);
  return (data ?? []).map(toGoal);
}

export async function fetchFoodEntries(
  startIso: Iso,
  endIso: Iso,
): Promise<FoodEntry[]> {
  const { data, error } = await supabase
    .from("food_entries")
    .select("*")
    .gte("log_date", startIso)
    .lte("log_date", endIso)
    .order("created_at", { ascending: true });
  if (error) fail("load your meals", error);
  return (data ?? []).map(toFood);
}

export async function fetchDailyLogs(
  startIso: Iso,
  endIso: Iso,
): Promise<DailyLog[]> {
  const { data, error } = await supabase
    .from("daily_logs")
    .select("*")
    .gte("log_date", startIso)
    .lte("log_date", endIso)
    .order("log_date", { ascending: true });
  if (error) fail("load your days", error);
  return (data ?? []).map(toDaily);
}

export async function fetchWeightLogs(): Promise<WeightLog[]> {
  const { data, error } = await supabase
    .from("weight_logs")
    .select("*")
    .order("logged_on", { ascending: true });
  if (error) fail("load your weigh-ins", error);
  return (data ?? []).map(toWeight);
}
