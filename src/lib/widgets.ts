import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

import { readDaily, readGoals, readProfile } from "@/lib/db/local";
import type { Db } from "@/lib/db/driver";
import { todayIso, toIso } from "@/lib/date";
import { hasExpoModule, loadNative } from "@/lib/native";
import { targetsForDate } from "@/lib/rollup";
import { asOf, freshDay, nextMidnight, widgetSnapshot, type WidgetSnapshot } from "@/lib/widget-data";

/**
 * Keeping the home-screen widgets in step with the database.
 *
 * iOS gets a timeline: today's numbers now, and a fresh day at midnight, so
 * the widget turns over even if the app is not opened. Android keeps the
 * last numbers in storage and draws from them — here after every change, and
 * from android-task.ts when the system asks, every half hour.
 */

const KEY = "macronaut.widget";

/** What the widgets should show, from what is on the phone; null when no one is signed in. */
export async function readSnapshot(db: Db | null): Promise<WidgetSnapshot | null> {
  if (!db) return null;
  const profile = await readProfile(db);
  if (!profile) return null;
  const today = todayIso();
  const [day] = await readDaily(db, today, today);
  const targets = day?.targets ?? targetsForDate(await readGoals(db), profile, today);
  return widgetSnapshot({ today, totals: day?.totals ?? null, targets, meals: day?.entryCount ?? 0 });
}

/** The last snapshot saved, as it reads today. For the Android widget's own redraws. */
export async function storedSnapshot(): Promise<WidgetSnapshot | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? asOf(JSON.parse(raw) as WidgetSnapshot, todayIso()) : null;
  } catch {
    return null;
  }
}

let drawn = "";

export async function refreshWidgets(db: Db | null): Promise<void> {
  if (Platform.OS === "web") return;
  const snapshot = await readSnapshot(db);
  const key = JSON.stringify(snapshot);
  if (key === drawn) return;
  drawn = key;
  await AsyncStorage.setItem(KEY, key);

  if (Platform.OS === "ios" && hasExpoModule("ExpoWidgets")) {
    const { todayWidget } = require("@/widgets/today-ios") as typeof import("@/widgets/today-ios");
    if (!snapshot) {
      // Signed out: the numbers leave the home screen with the account.
      todayWidget.updateTimeline([{ date: new Date(), props: { date: todayIso(), eaten: 0, target: 0, protein: 0, proteinTarget: 0, meals: 0 } }]);
      return;
    }
    const midnight = nextMidnight(new Date());
    todayWidget.updateTimeline([
      { date: new Date(), props: snapshot },
      { date: midnight, props: freshDay(snapshot, toIso(midnight)) },
    ]);
  }

  if (Platform.OS === "android") {
    const android = loadNative(() => require("react-native-android-widget") as typeof import("react-native-android-widget"));
    if (!android) return;
    const { todayAndroid } = require("@/widgets/today-android") as typeof import("@/widgets/today-android");
    await android.requestWidgetUpdate({ widgetName: "MacronautToday", renderWidget: () => todayAndroid(snapshot) });
  }
}
