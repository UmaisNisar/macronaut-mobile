import Constants, { ExecutionEnvironment } from "expo-constants";
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

/**
 * Whether a native capability is in this build.
 *
 * Widgets, Health, the share sheet, background sync and speech need native
 * code that only a development or store build of this app carries. Expo Go
 * has none of it and the browser build has no native side at all, so each of
 * those features asks here first and quietly stays away when the answer is
 * no — rather than crashing on import, which is what their libraries do.
 */

/** Running inside Expo Go, which carries Expo's own modules only. */
export const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

/** An Expo module by its native name, e.g. "ExpoSpeechRecognition". */
export function hasExpoModule(name: string): boolean {
  if (Platform.OS === "web") return false;
  try {
    return requireOptionalNativeModule(name) != null;
  } catch {
    return false;
  }
}

/**
 * Load a library that throws when its native side is missing. Returns null
 * instead, so a missing capability is a condition, not a crash.
 */
export function loadNative<T>(load: () => T): T | null {
  if (Platform.OS === "web" || inExpoGo) return null;
  try {
    return load();
  } catch {
    return null;
  }
}
