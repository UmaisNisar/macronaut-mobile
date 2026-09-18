import { hasExpoModule } from "@/lib/native";

/**
 * Syncing while the app is closed.
 *
 * The system wakes the app now and then — every half hour at best, on
 * Android; on iOS when it judges the moment cheap, often overnight — and this
 * runs a sync with no screen (data/headless.ts). So a meal logged offline
 * goes up, and a photo taken with no signal is read, without the app being
 * opened; and tonight's nudge is taken back if the website logged something.
 *
 * The task has to be defined when the JavaScript first runs, before any
 * screen, because a background wake starts the app with no UI at all: this
 * file is imported from the entry (index.tsx). Where the native module is
 * missing — Expo Go — it defines nothing.
 */

const TASK = "macronaut-background-sync";
const available = hasExpoModule("ExpoBackgroundTask") && hasExpoModule("ExpoTaskManager");

if (available) {
  const TaskManager = require("expo-task-manager") as typeof import("expo-task-manager");
  const BackgroundTask = require("expo-background-task") as typeof import("expo-background-task");
  TaskManager.defineTask(TASK, async () => {
    const { syncInBackground } = require("@/lib/data/headless") as typeof import("@/lib/data/headless");
    const result = await syncInBackground();
    return result === "failed" ? BackgroundTask.BackgroundTaskResult.Failed : BackgroundTask.BackgroundTaskResult.Success;
  });
}

/** Ask to be woken, once someone is signed in. Safe to call again. */
export async function startBackgroundSync(): Promise<void> {
  if (!available) return;
  const BackgroundTask = require("expo-background-task") as typeof import("expo-background-task");
  const TaskManager = require("expo-task-manager") as typeof import("expo-task-manager");
  if ((await BackgroundTask.getStatusAsync()) !== BackgroundTask.BackgroundTaskStatus.Available) return;
  if (await TaskManager.isTaskRegisteredAsync(TASK)) return;
  await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 30 });
}

/** Signing out: nothing left to sync, so stop being woken. */
export async function stopBackgroundSync(): Promise<void> {
  if (!available) return;
  const TaskManager = require("expo-task-manager") as typeof import("expo-task-manager");
  if (!(await TaskManager.isTaskRegisteredAsync(TASK))) return;
  const BackgroundTask = require("expo-background-task") as typeof import("expo-background-task");
  await BackgroundTask.unregisterTaskAsync(TASK);
}
