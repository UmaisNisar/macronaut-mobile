import { describe, expect, it } from "vitest";

import { fakeServer } from "../helpers/fake-server";
import { memoryDb } from "../helpers/node-db";
import type { Row } from "@/lib/data/rows";
import { pull, push } from "@/lib/data/sync";
import { claim, forget, outboxState, readDaily, readProfile, setReminder } from "@/lib/db/local";
import { buildExport, csv } from "@/lib/export";
import type { MealReading } from "@/lib/logging";
import { dismissFailedPhotos, drainPhotos, queuePhoto, readPhotoQueue } from "@/lib/photo-queue";
import { hourLabel, reminderMessage, reminderTimes } from "@/lib/reminders";
import { computeTargets } from "@/lib/nutrition";

/*
 * The phone's share of the website's extras: the export files, the evening
 * nudge's timing and setting, and photos taken with no signal.
 */

const ME = "user-me";
const TODAY = "2026-09-18";
const AT = "2026-09-18T12:00:00.000Z";
const person = { age: 31, gender: "male", height_cm: "175.0", target_weight_kg: "82.0", weekly_loss_kg: "0.50", activity_level: "light" };
const TARGETS = computeTargets({ age: 31, gender: "male", heightCm: 175, weightKg: 96, targetWeightKg: 82, weeklyLossKg: 0.5, activityLevel: "light" });
const profileRow: Row = {
  id: ME, email: "me@example.com", display_name: "Mobile Check", ...person,
  starting_weight_kg: "98.4", current_weight_kg: "96.0", units: "metric", reminder_hour: null, time_zone: null,
  onboarded_at: "2026-08-20T09:00:00+00:00", created_at: "2026-08-20T09:00:00+00:00",
};
const goalRow: Row = { id: "g1", user_id: ME, effective_from: "2026-08-20", ...person, weight_kg: "96.0", targets: TARGETS, created_at: "2026-08-20T08:00:00+00:00" };
const foodRow = (over: Row = {}): Row => ({
  id: "f1", user_id: ME, log_date: "2026-09-17", meal: "lunch", name: 'Wrap, "the big one"', quantity: "1", emoji: "🌯",
  calories: 640, protein: "32.0", carbs: "70.0", fat: "22.0", fiber: "6.0", sugar: "5.0", confidence: "medium",
  assumptions: [], alternatives: [], raw_input: "wrap", source: "ai", created_at: "2026-09-17T12:30:00+00:00", ...over,
});

async function phone() {
  const { db, raw } = await memoryDb();
  await claim(db, ME);
  const server = fakeServer({ profile: profileRow, goals: [goalRow] });
  await pull(db, server.remote, ME, TODAY, AT);
  return { db, raw, server };
}

describe("the export", () => {
  const rows = {
    profile: profileRow,
    goals: [goalRow],
    food: [foodRow()],
    daily: [],
    weights: [{ id: "w1", user_id: ME, logged_on: "2026-09-10", weight_kg: "96.4", note: null, coach: null, created_at: "2026-09-10T07:00:00Z" }],
    achievements: [{ id: "a1", user_id: ME, key: "first-log", unlocked_on: "2026-08-20" }],
  };

  it("quotes every cell and doubles embedded quotes, as RFC 4180 asks", () => {
    expect(csv([["a", 'say "hi"', null, 3]])).toBe('"a","say ""hi""","","3"');
  });

  it("gives the website's food and weight CSVs", () => {
    const food = buildExport("food", rows, TODAY);
    expect(food.filename).toBe("macronaut-food-2026-09-18.csv");
    expect(food.body.split("\r\n")).toEqual([
      '"date","meal","name","quantity","calories","protein_g","carbs_g","fat_g","fiber_g","sugar_g","confidence","source","logged_at"',
      '"2026-09-17","lunch","Wrap, ""the big one""","1","640","32","70","22","6","5","medium","ai","2026-09-17T12:30:00+00:00"',
    ]);
    const weight = buildExport("weight", rows, TODAY);
    expect(weight).toMatchObject({ filename: "macronaut-weight-2026-09-18.csv", mimeType: "text/csv" });
    expect(weight.body.split("\r\n")[1]).toBe('"2026-09-10","96.4","","2026-09-10T07:00:00Z"');
  });

  it("gives everything as the website's JSON, in the app's own shapes", () => {
    const all = buildExport("all", rows, TODAY);
    expect(all.filename).toBe("macronaut-export-2026-09-18.json");
    const parsed = JSON.parse(all.body);
    expect(parsed).toMatchObject({ exportedOn: TODAY, app: "macronaut", schema: 1, achievements: [{ key: "first-log", unlockedOn: "2026-08-20" }] });
    expect(parsed.profile).toMatchObject({ id: ME, displayName: "Mobile Check", currentWeightKg: 96 });
    expect(parsed.foodEntries[0]).toMatchObject({ logDate: "2026-09-17", protein: 32 });
    expect(parsed.weightLogs[0]).toMatchObject({ loggedOn: "2026-09-10", weightKg: 96.4 });
  });
});

describe("the evening nudge", () => {
  const now = new Date(2026, 8, 18, 15, 30);

  it("is booked at the hour for the next week, today included while nothing is logged", () => {
    const times = reminderTimes({ hour: 20, now, loggedToday: false });
    expect(times).toHaveLength(7);
    expect(times[0]).toEqual(new Date(2026, 8, 18, 20, 0));
    expect(times[6]).toEqual(new Date(2026, 8, 24, 20, 0));
  });

  it("skips today once something is logged, and an hour already gone", () => {
    expect(reminderTimes({ hour: 20, now, loggedToday: true })[0]).toEqual(new Date(2026, 8, 19, 20, 0));
    expect(reminderTimes({ hour: 12, now, loggedToday: false })[0]).toEqual(new Date(2026, 8, 19, 12, 0));
    expect(reminderTimes({ hour: null, now, loggedToday: false })).toEqual([]);
  });

  it("says what the website says, and nothing personal beyond a first name", () => {
    expect(hourLabel(7)).toBe("7am");
    expect(hourLabel(12)).toBe("12pm");
    expect(hourLabel(20)).toBe("8pm");
    expect(reminderMessage("Mobile Check")).toEqual({ title: "Psst — Mobile", body: "Nothing logged today yet. What did you eat?" });
    expect(reminderMessage(null).title).toBe("Psst");
  });

  it("is the account's setting: kept on the phone at once, sent to the profile, and counted as a change", async () => {
    const { db, server } = await phone();
    await setReminder(db, 20, "America/Toronto", AT);
    expect((await readProfile(db))?.reminderHour).toBe(20);
    expect((await outboxState(db)).changes).toBe(1);
    await push(db, server.remote, ME, AT);
    expect(server.profile).toMatchObject({ reminder_hour: 20, time_zone: "America/Toronto" });

    await setReminder(db, null, "America/Toronto", AT);
    await push(db, server.remote, ME, AT);
    expect(server.profile.reminder_hour).toBeNull();
  });
});

describe("photos taken with no signal", () => {
  const plate = {
    ok: true as const,
    notes: [],
    analysis: {
      foods: [
        { name: "Dal chawal", emoji: "🍛", meal: "lunch" as const, estimatedQuantity: "1 plate", calories: 520, protein: 18, carbs: 88, fat: 10, fiber: 9, sugar: 4, confidence: "medium" as const, assumptions: [], alternatives: [] },
      ],
      assumptions: [],
      note: "",
    },
  };
  let n = 0;
  const deps = (read: () => Promise<MealReading | { error: string }>) => ({
    owner: ME,
    read,
    newId: () => `new-${++n}`,
    now: () => AT,
  });

  it("wait on the phone, count as unsent changes, and go on sign-out", async () => {
    const { db } = await phone();
    await queuePhoto(db, { id: "p1", logDate: TODAY, note: "with raita", image: "base64data", at: AT });
    expect(await readPhotoQueue(db)).toEqual([{ id: "p1", logDate: TODAY, note: "with raita", createdAt: AT, error: null }]);
    expect(await outboxState(db)).toMatchObject({ photos: 1, changes: 1, waiting: 1 });
    await forget(db);
    expect(await readPhotoQueue(db)).toEqual([]);
  });

  it("stay put while there is still no signal", async () => {
    const { db } = await phone();
    await queuePhoto(db, { id: "p1", logDate: TODAY, note: null, image: "a", at: AT });
    await queuePhoto(db, { id: "p2", logDate: TODAY, note: null, image: "b", at: "2026-09-18T12:05:00.000Z" });
    let asked = 0;
    const result = await drainPhotos(db, deps(async () => {
      asked += 1;
      return { unreachable: true };
    }));
    expect(result).toEqual({ saved: 0, failed: 0, stopped: true });
    expect(asked).toBe(1);
    expect(await readPhotoQueue(db)).toHaveLength(2);
  });

  it("are read in order once there is, logged on their own day, and sent up", async () => {
    const { db, server } = await phone();
    await queuePhoto(db, { id: "p1", logDate: "2026-09-17", note: "with raita", image: "a", at: AT });
    const seen: string[] = [];
    const result = await drainPhotos(db, deps(async () => {
      seen.push("read");
      return plate;
    }));
    expect(result).toEqual({ saved: 1, failed: 0, stopped: false });
    expect(await readPhotoQueue(db)).toEqual([]);
    const [day] = await readDaily(db, "2026-09-17", "2026-09-17");
    expect(day).toMatchObject({ entryCount: 1, totals: { calories: 520 } });
    await push(db, server.remote, ME, AT);
    expect([...server.food.values()]).toMatchObject([{ name: "Dal chawal", log_date: "2026-09-17", raw_input: "photo: with raita", source: "ai" }]);
  });

  it("that could not be used are kept with the reason until cleared", async () => {
    const { db } = await phone();
    await queuePhoto(db, { id: "p1", logDate: TODAY, note: null, image: "a", at: AT });
    const result = await drainPhotos(db, deps(async () => ({ ok: false, fallback: true, keyIssue: "missing", message: "Reading photos needs a Gemini key." })));
    expect(result).toMatchObject({ saved: 0, failed: 1 });
    expect(await readPhotoQueue(db)).toMatchObject([{ id: "p1", error: "Reading photos needs a Gemini key." }]);
    expect((await outboxState(db)).photos).toBe(0);
    await dismissFailedPhotos(db);
    expect(await readPhotoQueue(db)).toEqual([]);
  });
});
