import type { Row } from "@/lib/data/rows";
import { RemoteError, type Remote } from "@/lib/data/sync";

/**
 * A stand-in for Supabase that keeps rows the way the real tables do, so the
 * push and pull code can be run end to end without a network. Its failure
 * switches mimic the two kinds that matter: the connection dropping, and the
 * server rejecting a row.
 */
export function fakeServer(seed: {
  /** Null for an account that has not been set up. */
  profile: Row | null;
  goals: Row[];
  food?: Row[];
  daily?: Row[];
  achievements?: Row[];
  weights?: Row[];
}) {
  const profile: Row = { ...seed.profile };
  let hasProfile = seed.profile !== null;
  const goals = new Map<string, Row>(seed.goals.map((g) => [g.effective_from, g]));
  const weights = new Map<string, Row>((seed.weights ?? []).map((w) => [w.logged_on, w]));
  const reports = new Map<string, Row>();
  const corrections = new Map<string, Row>();
  let made = 0;
  const food = new Map<string, Row>((seed.food ?? []).map((r) => [r.id, r]));
  const achievements = new Map<string, Row>((seed.achievements ?? []).map((r) => [r.key, r]));
  const daily = new Map<string, Row>((seed.daily ?? []).map((r) => [r.log_date, r]));
  const calls: string[] = [];
  const state = {
    /** Every request fails as if the phone had no signal. */
    offline: false,
    /** Fail the next N requests as if the phone had no signal. */
    dropNext: 0,
    /** Meal names the server refuses, as a constraint would. */
    reject: new Set<string>(),
  };

  function gate(call: string) {
    calls.push(call);
    if (state.offline) throw new RemoteError("Network request failed", false);
    if (state.dropNext > 0) {
      state.dropNext -= 1;
      throw new RemoteError("Network request failed", false);
    }
  }

  /** Row-level security: a new row must name its owner, or it is refused. */
  function owned(row: Row, what: string) {
    if (!row.user_id) throw new RemoteError(`new row violates row-level security policy for table "${what}"`, true);
  }

  const byDate = (start: string, end: string) =>
    [...food.values()]
      .filter((r) => r.log_date >= start && r.log_date <= end)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));

  const remote: Remote = {
    async profile() {
      gate("profile");
      return hasProfile ? { ...profile } : null;
    },
    async goals() {
      gate("goals");
      return [...goals.values()].sort((a, b) => a.effective_from.localeCompare(b.effective_from));
    },
    async weights() {
      gate("weights");
      return [...weights.values()].sort((a, b) => a.logged_on.localeCompare(b.logged_on));
    },
    // Upserts on a unique date keep the row's own id, as Postgres does.
    async upsertWeight(row) {
      gate(`weight ${row.logged_on}`);
      owned(row, "weight_logs");
      const before = weights.get(row.logged_on);
      weights.set(row.logged_on, { ...before, ...row, id: before?.id ?? `srv-w-${++made}`, created_at: before?.created_at ?? "2026-09-18T00:00:00Z" });
    },
    async deleteWeight(date) {
      gate(`delete weight ${date}`);
      weights.delete(date);
    },
    async setWeightCoach(date, coach) {
      gate(`weight coach ${date}`);
      const before = weights.get(date);
      if (before) weights.set(date, { ...before, coach });
    },
    async patchProfile(columns) {
      gate("patch profile");
      // An update: with no profile there is nothing to change.
      if (hasProfile) Object.assign(profile, columns);
    },
    async saveProfile(row) {
      gate("save profile");
      if (!row.id) throw new RemoteError('new row violates row-level security policy for table "profiles"', true);
      Object.assign(profile, row);
      hasProfile = true;
    },
    async upsertGoal(row) {
      gate(`goal ${row.effective_from}`);
      owned(row, "goal_snapshots");
      const before = goals.get(row.effective_from);
      goals.set(row.effective_from, { ...before, ...row, id: before?.id ?? `srv-g-${++made}`, created_at: before?.created_at ?? "2026-09-18T00:00:00Z" });
    },
    async food(start, end) {
      gate(`food ${start}..${end}`);
      return byDate(start, end);
    },
    async daily(start, end) {
      gate(`daily ${start}..${end}`);
      return [...daily.values()].filter((r) => r.log_date >= start && r.log_date <= end);
    },
    async insertFood(row) {
      gate(`insert ${row.name}`);
      owned(row, "food_entries");
      if (state.reject.has(row.name)) {
        throw new RemoteError('new row violates check constraint "food_entries_meal_check"', true);
      }
      if (!food.has(row.id)) food.set(row.id, row);
    },
    async updateFood(id, columns) {
      gate(`update ${id}`);
      const before = food.get(id);
      if (before) food.set(id, { ...before, ...columns });
    },
    async saveCorrection(row) {
      gate(`correction ${row.name_key}`);
      owned(row, "food_corrections");
      corrections.set(String(row.name_key), row);
    },
    async deleteFood(id) {
      gate(`delete ${id}`);
      food.delete(id);
    },
    async upsertDay(row) {
      gate(`day ${row.log_date}`);
      owned(row, "daily_logs");
      const before = daily.get(row.log_date);
      // Columns left out of an upsert keep their values, as in Postgres.
      daily.set(row.log_date, { id: before?.id ?? `server-${row.log_date}`, coach: null, ...before, ...row });
    },
    async achievements() {
      gate("achievements");
      return [...achievements.values()];
    },
    async setCoach(date, columns) {
      gate(`coach ${date}`);
      // An update: a day the server has no row for stays without one.
      const before = daily.get(date);
      if (before) daily.set(date, { ...before, ...columns });
    },
    async searchFood(term) {
      gate(`search ${term}`);
      return [...food.values()].filter((r) => r.name.toLowerCase().includes(term.toLowerCase()));
    },
    async reports() {
      gate("reports");
      return [...reports.values()];
    },
    async saveReport(row) {
      gate(`report ${row.period}`);
      owned(row, "ai_reports");
      reports.set(row.period, row);
    },
    async unlock(row) {
      gate(`unlock ${row.key}`);
      owned(row, "achievements");
      if (!achievements.has(row.key)) achievements.set(row.key, row);
    },
  };

  return { remote, food, daily, achievements, weights, goals, profile, reports, corrections, calls, state };
}
