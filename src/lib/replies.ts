import { useEffect } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { Platform } from "react-native";

import { hasExpoModule } from "@/lib/native";
import { confirm, REPLY_ACTION } from "@/lib/notify";

/**
 * Answering the evening nudge from the notification.
 *
 * Typed into its reply box, a meal is logged with no screen (logFromReply in
 * data/headless.ts) and a short note says so. The reply can arrive three
 * ways: to a listener while the app runs; on Android, to a background task
 * even when the app was closed; on iOS, by the system starting the app in
 * the background and handing it over. The same reply can arrive by more than
 * one of them, so each is handled once. Loaded from the entry file, so the
 * listener and the task exist before any screen.
 */

const TASK = "macronaut-notification-reply";
const SEEN = "macronaut.replies";

async function firstTime(id: string): Promise<boolean> {
  try {
    const seen = JSON.parse((await AsyncStorage.getItem(SEEN)) ?? "[]") as string[];
    if (seen.includes(id)) return false;
    await AsyncStorage.setItem(SEEN, JSON.stringify([...seen, id].slice(-30)));
    return true;
  } catch {
    return true;
  }
}

async function handle(response: Notifications.NotificationResponse): Promise<void> {
  if (response.actionIdentifier !== REPLY_ACTION) return;
  const text = response.userText?.trim();
  const id = `${response.notification.request.identifier}|${response.notification.date}`;
  if (!text || !(await firstTime(id))) return;
  void Notifications.dismissNotificationAsync(response.notification.request.identifier).catch(() => undefined);
  const { logFromReply } = require("@/lib/data/headless") as typeof import("@/lib/data/headless");
  const result = await logFromReply(text).catch(() => ({ error: "Something went wrong." }));
  if (result === "nothing") return;
  if ("error" in result) await confirm("Momo couldn’t log that", "Open Macronaut to try again.");
  else await confirm("Logged 🍓", `${result.added.join(", ")} — open Macronaut to see the day.`);
}

if (Platform.OS !== "web") {
  Notifications.addNotificationResponseReceivedListener((response) => void handle(response));
  // A reply that started the app may be waiting as the last response instead.
  const waiting = Notifications.getLastNotificationResponse();
  if (waiting) void handle(waiting);
  // Android delivers action taps to a background task when the app is closed.
  if (Platform.OS === "android" && hasExpoModule("ExpoTaskManager")) {
    const TaskManager = require("expo-task-manager") as typeof import("expo-task-manager");
    TaskManager.defineTask<Notifications.NotificationTaskPayload>(TASK, async ({ data }) => {
      if (data && "actionIdentifier" in data) await handle(data);
    });
    void Notifications.registerTaskAsync(TASK).catch(() => undefined);
  }
}

/**
 * A tap on a nudge itself opens the composer; a reply was handled above. Also
 * the tap that launched the app, which arrives before any listener could.
 */
export function useNotificationTaps(ready: boolean): void {
  const last = Notifications.useLastNotificationResponse();
  useEffect(() => {
    // Not before the screens exist: there is nowhere to go yet.
    if (!ready || !last || last.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const url = last.notification.request.content.data?.url;
    if (typeof url === "string" && url.startsWith("/")) router.push(url as never);
    void Notifications.clearLastNotificationResponseAsync();
  }, [ready, last]);
}
