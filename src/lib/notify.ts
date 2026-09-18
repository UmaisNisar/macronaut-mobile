import { Platform } from "react-native";
import * as Notifications from "expo-notifications";

/**
 * The phone's own notifications, for the evening nudge. No push service is
 * involved: these are booked on the device and fire from it, signal or not.
 * The browser build has none (notify.web.ts).
 *
 * The nudge can be answered where it lands: "Tell Momo" opens a reply box,
 * and what is typed there is logged without opening the app (replies.ts).
 * A tap on the nudge itself opens the composer.
 */

const PREFIX = "macronaut-reminder-";
const CHANNEL = "reminders";
export const REPLY_CATEGORY = "macronaut-log";
export const REPLY_ACTION = "log-text";

// A nudge that arrives while the app is open still shows, quietly.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

export const notificationsSupported = true;

export async function canNotify(): Promise<boolean> {
  return (await Notifications.getPermissionsAsync()).granted;
}

/** Asked from a button press, never on launch — the website's rule. */
export async function askToNotify(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/** Replace every booked nudge with these. */
export async function bookReminders(times: Date[], message: { title: string; body: string }): Promise<void> {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: "Evening nudge",
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  await Notifications.setNotificationCategoryAsync(REPLY_CATEGORY, [
    {
      identifier: REPLY_ACTION,
      buttonTitle: "Tell Momo",
      textInput: { submitButtonTitle: "Log it", placeholder: "Two eggs on toast and a coffee…" },
      options: { opensAppToForeground: false },
    },
  ]);
  const booked = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    booked.filter((n) => n.identifier.startsWith(PREFIX)).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
  );
  for (const date of times) {
    await Notifications.scheduleNotificationAsync({
      identifier: `${PREFIX}${date.toISOString()}`,
      content: { title: message.title, body: message.body, data: { url: "/log" }, categoryIdentifier: REPLY_CATEGORY },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId: CHANNEL },
    });
  }
}

/** A short note after a reply, with no numbers in it: it lands on a lock screen. */
export async function confirm(title: string, body: string): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: { title, body, data: { url: "/" } },
    trigger: Platform.OS === "android" ? { channelId: CHANNEL } : null,
  });
}
