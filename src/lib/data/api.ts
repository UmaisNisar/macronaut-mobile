import { supabase } from "@/lib/supabase/client";
import { isPermanent, RemoteError, type Remote } from "@/lib/data/sync";
import type { Row } from "@/lib/data/rows";
import type { ExportRows } from "@/lib/export";

/**
 * The network, and nothing else.
 *
 * These return Postgres rows untouched; the local database stores them as
 * they came and `data/rows.ts` interprets them on the way out. Screens never
 * call this file — they read the phone's copy, and the sync layer is the only
 * thing that talks to the server.
 *
 * No user id is passed to any of these. Row-level security scopes every table
 * to `auth.uid()`, so "my rows" is enforced by the database rather than by a
 * filter the client could forget — the same guarantee the website relies on.
 */

function fail(what: string, error: { message: string }, status = 0): never {
  throw new RemoteError(`Could not ${what}: ${error.message}`, isPermanent(status));
}

export const remote: Remote = {
  async profile() {
    const { data, error } = await supabase.from("profiles").select("*").maybeSingle();
    if (error) fail("load your profile", error);
    return (data as Row | null) ?? null;
  },

  async goals() {
    const { data, error } = await supabase
      .from("goal_snapshots")
      .select("*")
      .order("effective_from", { ascending: true });
    if (error) fail("load your plan history", error);
    return (data ?? []) as Row[];
  },

  async weights() {
    const { data, error } = await supabase
      .from("weight_logs")
      .select("*")
      .order("logged_on", { ascending: true });
    if (error) fail("load your weigh-ins", error);
    return (data ?? []) as Row[];
  },

  async food(start, end) {
    const { data, error } = await supabase
      .from("food_entries")
      .select("*")
      .gte("log_date", start)
      .lte("log_date", end)
      .order("created_at", { ascending: true });
    if (error) fail("load your meals", error);
    return (data ?? []) as Row[];
  },

  async daily(start, end) {
    const { data, error } = await supabase
      .from("daily_logs")
      .select("*")
      .gte("log_date", start)
      .lte("log_date", end)
      .order("log_date", { ascending: true });
    if (error) fail("load your days", error);
    return (data ?? []) as Row[];
  },

  async insertFood(row) {
    // Ignore-duplicates: a meal sent again after a dropped connection is
    // already there, and that is success, not a conflict.
    const { error, status } = await supabase
      .from("food_entries")
      .upsert(row, { onConflict: "id", ignoreDuplicates: true });
    if (error) fail("save a meal", error, status);
  },

  async updateFood(id, columns) {
    // Sent twice is the same change twice; a meal deleted meanwhile matches nothing.
    const { error, status } = await supabase.from("food_entries").update(columns).eq("id", id);
    if (error) fail("update a meal", error, status);
  },

  async saveCorrection(row) {
    const { error, status } = await supabase.from("food_corrections").upsert(row, { onConflict: "user_id,name_key" });
    if (error) fail("remember a correction", error, status);
  },

  async deleteFood(id) {
    const { error, status } = await supabase.from("food_entries").delete().eq("id", id);
    if (error) fail("remove a meal", error, status);
  },

  async achievements() {
    const { data, error } = await supabase.from("achievements").select("*");
    if (error) fail("load your badges", error);
    return (data ?? []) as Row[];
  },

  async setCoach(date, columns) {
    // An update, not an upsert: the rollup ahead of it in the queue creates
    // the row, and a note for a day the server has no row for is out of date.
    const { error, status } = await supabase.from("daily_logs").update(columns).eq("log_date", date);
    if (error) fail("save the coach note", error, status);
  },

  async unlock(row) {
    const { error, status } = await supabase
      .from("achievements")
      .upsert(row, { onConflict: "user_id,key", ignoreDuplicates: true });
    if (error) fail("save a badge", error, status);
  },

  async searchFood(term, limit) {
    // Escape the LIKE wildcards so "100%" is a search, not a match-all.
    const safe = term.replace(/[%_\\]/g, (c) => `\\${c}`);
    const { data, error } = await supabase
      .from("food_entries")
      .select("*")
      .ilike("name", `%${safe}%`)
      .order("log_date", { ascending: false })
      .limit(limit);
    if (error) fail("search your meals", error);
    return (data ?? []) as Row[];
  },

  async upsertWeight(row) {
    const { error, status } = await supabase.from("weight_logs").upsert(row, { onConflict: "user_id,logged_on" });
    if (error) fail("save a weigh-in", error, status);
  },

  async deleteWeight(date) {
    const { error, status } = await supabase.from("weight_logs").delete().eq("logged_on", date);
    if (error) fail("remove a weigh-in", error, status);
  },

  async setWeightCoach(date, coach) {
    const { error, status } = await supabase.from("weight_logs").update({ coach }).eq("logged_on", date);
    if (error) fail("save Momo's note on a weigh-in", error, status);
  },

  async patchProfile(columns) {
    // Row-level security leaves exactly one profile this can reach.
    const { data: who } = await supabase.auth.getUser();
    if (!who.user) throw new RemoteError("Not signed in.", false);
    const { error, status } = await supabase.from("profiles").update(columns).eq("id", who.user.id);
    if (error) fail("update your profile", error, status);
  },

  async saveProfile(row) {
    const { error, status } = await supabase.from("profiles").upsert(row, { onConflict: "id" });
    if (error) fail("set up your profile", error, status);
  },

  async upsertGoal(row) {
    const { error, status } = await supabase.from("goal_snapshots").upsert(row, { onConflict: "user_id,effective_from" });
    if (error) fail("save your plan", error, status);
  },

  async reports() {
    const { data, error } = await supabase.from("ai_reports").select("period, period_start, period_end, signature, report");
    if (error) fail("load your recaps", error);
    return (data ?? []) as Row[];
  },

  async saveReport(row) {
    const { error, status } = await supabase.from("ai_reports").upsert(row, { onConflict: "user_id,period" });
    if (error) fail("save a recap", error, status);
  },

  async upsertDay(row) {
    const { error, status } = await supabase
      .from("daily_logs")
      .upsert(row, { onConflict: "user_id,log_date" });
    if (error) fail("save the day", error, status);
  },
};

/**
 * Every row of a table the person owns, a page at a time: the server hands
 * back at most a thousand rows per request, and an export has to hold them
 * all.
 */
async function everything(table: string, order: string, what: string): Promise<Row[]> {
  const PAGE = 1000;
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .order(order, { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) fail(what, error);
    rows.push(...((data ?? []) as Row[]));
    if (!data || data.length < PAGE) return rows;
  }
}

/** The whole account from the server, for an export. Null when it has no profile. */
export async function exportRows(): Promise<ExportRows | null> {
  const profile = await remote.profile();
  if (!profile) return null;
  const [goals, food, daily, weights, achievements] = await Promise.all([
    everything("goal_snapshots", "effective_from", "load your plan history"),
    everything("food_entries", "created_at", "load your meals"),
    everything("daily_logs", "log_date", "load your days"),
    everything("weight_logs", "logged_on", "load your weigh-ins"),
    everything("achievements", "unlocked_on", "load your badges"),
  ]);
  return { profile, goals, food, daily, weights, achievements };
}
