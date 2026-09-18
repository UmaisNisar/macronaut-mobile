import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import { canNotify } from "@/lib/notify";
import { supabase } from "@/lib/supabase/client";

/**
 * This phone's address for the server's pushes (supabase/functions/phone-push):
 * the Monday review and the protein heads-up. Registered once notifications
 * are allowed, removed on the way out.
 *
 * An Expo push token needs the project's EAS id, which exists once the app
 * has been set up for builds (`eas init`); until then there is simply no
 * token, and the phone's own nudge carries on as before.
 */

const KEY = "macronaut.pushToken";
const CHANNEL = "momo";

function projectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

export async function registerForPush(userId: string): Promise<void> {
  const id = projectId();
  if (!id || !(await canNotify())) return;
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(CHANNEL, { name: "Momo’s notes", importance: Notifications.AndroidImportance.DEFAULT });
  }
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: id });
  const { error } = await supabase
    .from("phone_push_tokens")
    .upsert({ token, user_id: userId, platform: Platform.OS === "ios" ? "ios" : "android" }, { onConflict: "token" });
  if (!error) await AsyncStorage.setItem(KEY, token);
}

/** Before signing out, while the session can still delete it. */
export async function unregisterPush(): Promise<void> {
  const token = await AsyncStorage.getItem(KEY).catch(() => null);
  if (!token) return;
  await supabase.from("phone_push_tokens").delete().eq("token", token);
  await AsyncStorage.removeItem(KEY);
}
