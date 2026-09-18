import { supabase } from "@/lib/supabase/client";
import type { Remote } from "@/lib/data/sync";
import type { Row } from "@/lib/data/rows";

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

function fail(what: string, error: { message: string }): never {
  throw new Error(`Could not ${what}: ${error.message}`);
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
};
