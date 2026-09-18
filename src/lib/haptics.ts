import { Platform } from "react-native";
import * as Haptics from "expo-haptics";

/**
 * A small physical answer to a press — the website's Haptic wrapper, which
 * buzzes where the browser allows it. Light for a tap, a success pulse when
 * something was saved. Never awaited, never an error: a phone without a
 * motor simply does nothing.
 */

export function tap(): void {
  if (Platform.OS === "web") return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

export function saved(): void {
  if (Platform.OS === "web") return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
}
