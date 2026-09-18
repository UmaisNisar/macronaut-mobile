import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeServer } from "../helpers/fake-server";
import { memoryDb } from "../helpers/node-db";
import type { Db } from "@/lib/db/driver";
import type { Row } from "@/lib/data/rows";

/*
 * The background wake: the same sync the app runs when it opens, with no
 * screen — and only ever for the account the phone already holds.
 */

const ME = "user-me";
const TODAY = new Date().toISOString().slice(0, 10);

const world = vi.hoisted(() => ({
  session: null as null | { user: { id: string } },
  db: null as unknown,
  remote: null as unknown,
  booked: [] as number[],
}));

vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("@/lib/supabase/client", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: world.session } }) } } }));
vi.mock("@/lib/db/open", () => ({ openLocalDb: async () => world.db }));
vi.mock("@/lib/data/api", () => ({
  get remote() {
    return world.remote;
  },
}));
vi.mock("@/lib/data/reader", () => ({ readMeal: async () => ({ unreachable: true }) }));
vi.mock("@/lib/error-report", () => ({ reportError: () => undefined }));
vi.mock("@/lib/notify", () => ({
  canNotify: async () => true,
  bookReminders: async (times: Date[]) => {
    world.booked = times.map((t) => t.getTime());
  },
}));
vi.mock("@/lib/widgets", () => ({ refreshWidgets: async () => undefined }));
vi.mock("@/lib/health", () => ({ importWeighIns: async () => 0, shareDays: async () => undefined }));
vi.mock("@/lib/date", async (original) => ({ ...(await original<typeof import("@/lib/date")>()), todayIso: () => TODAY }));

const { logFromReply, syncInBackground } = await import("@/lib/data/headless");
const { onDataChanged } = await import("@/lib/data/changes");
const { claim, logFoods, pendingOps, readFood } = await import("@/lib/db/local");
const { pull } = await import("@/lib/data/sync");
const { entriesFromText } = await import("@/lib/logging");

const TARGETS = { bmr: 1876, tdee: 2580, calories: 2126, deficit: 454, protein: 155, carbs: 233, fat: 62, fiber: 30, sugar: 53, deficitClamped: false };
const profileRow: Row = {
  id: ME, email: "me@example.com", display_name: "Mobile Check", age: 31, gender: "male",
  height_cm: "175.0", starting_weight_kg: "98.4", current_weight_kg: "95.4",
  target_weight_kg: "82.0", weekly_loss_kg: "0.50", activity_level: "light", units: "metric",
  onboarded_at: "2026-08-20T09:00:00+00:00", created_at: "2026-08-20T09:00:00+00:00", reminder_hour: 23,
};
const goalRow: Row = {
  id: "g1", user_id: ME, effective_from: "2026-01-01", age: 31, gender: "male", height_cm: "175.0",
  weight_kg: "98.4", target_weight_kg: "82.0", weekly_loss_kg: "0.50", activity_level: "light",
  targets: TARGETS, created_at: "2026-01-01T08:00:00+00:00",
};

let server: ReturnType<typeof fakeServer>;
beforeEach(async () => {
  const { db } = await memoryDb();
  server = fakeServer({ profile: profileRow, goals: [goalRow] });
  world.db = db;
  world.remote = server.remote;
  world.session = { user: { id: ME } };
  world.booked = [];
  await claim(db as Db, ME);
  await pull(db as Db, server.remote, ME, TODAY, new Date().toISOString());
});

describe("a sync with no screen", () => {
  it("sends what waited, fetches what is new, and rebooks the nudges", async () => {
    const db = world.db as Db;
    const [meal] = entriesFromText("a banana", { owner: ME, date: TODAY, now: new Date().toISOString(), newId: () => "offline-banana" })!;
    await logFoods(db, [meal], new Date().toISOString());
    // Something logged on the website meanwhile.
    server.food.set("from-web", { ...entriesFromText("an apple", { owner: ME, date: TODAY, now: new Date().toISOString(), newId: () => "from-web" })![0] });

    expect(await syncInBackground()).toBe("synced");
    expect(server.food.has("offline-banana")).toBe(true);
    expect(await pendingOps(db)).toEqual([]);
    expect((await readFood(db, TODAY, TODAY)).map((f) => f.id).sort()).toEqual(["from-web", "offline-banana"]);
    // Something is logged today, so today's nudge is not booked.
    const today11pm = new Date();
    today11pm.setHours(23, 0, 0, 0);
    expect(world.booked.length).toBeGreaterThanOrEqual(6);
    expect(world.booked).not.toContain(today11pm.getTime());
  });

  it("does nothing with no one signed in", async () => {
    world.session = null;
    const before = server.calls.length;
    expect(await syncInBackground()).toBe("nothing");
    expect(server.calls.length).toBe(before);
  });

  it("does nothing when the phone holds someone else's data", async () => {
    world.session = { user: { id: "someone-else" } };
    const before = server.calls.length;
    expect(await syncInBackground()).toBe("nothing");
    expect(server.calls.length).toBe(before);
  });

  it("says it failed with no signal, and keeps the writes for next time", async () => {
    const db = world.db as Db;
    const [meal] = entriesFromText("a banana", { owner: ME, date: TODAY, now: new Date().toISOString(), newId: () => "waiting" })!;
    await logFoods(db, [meal], new Date().toISOString());
    server.state.offline = true;
    expect(await syncInBackground()).toBe("failed");
    expect((await pendingOps(db)).map((o) => o.ref)).toContain("waiting");
  });
});

describe("a reply to the evening nudge", () => {
  it("logs the words with no screen, tells an open app, and sends them up", async () => {
    const db = world.db as Db;
    let heard = 0;
    const stop = onDataChanged(() => (heard += 1));
    const result = await logFromReply("  a banana  ");
    stop();
    expect(result).toEqual({ added: [expect.stringMatching(/banana/i)] });
    expect((await readFood(db, TODAY, TODAY)).map((f) => f.rawInput)).toEqual(["a banana"]);
    expect(heard).toBe(1);
    expect([...server.food.values()].map((r) => r.raw_input)).toEqual(["a banana"]);
  });

  it("keeps the meal for later when there is no signal", async () => {
    server.state.offline = true;
    expect(await logFromReply("an apple")).toEqual({ added: [expect.stringMatching(/apple/i)] });
    expect((await pendingOps(world.db as Db)).some((o) => o.op === "add_food")).toBe(true);
  });

  it("does nothing for an empty reply, or with no one signed in", async () => {
    expect(await logFromReply("   ")).toBe("nothing");
    world.session = null;
    expect(await logFromReply("a banana")).toBe("nothing");
    expect(await readFood(world.db as Db, TODAY, TODAY)).toEqual([]);
  });
});
