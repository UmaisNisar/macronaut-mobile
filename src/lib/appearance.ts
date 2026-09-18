import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

/**
 * Light, dark, or whatever the phone is set to — the website's theme switch.
 * Kept on the device, as the website keeps it in the browser: it is how this
 * screen looks, not something about the account.
 */

export type Appearance = "system" | "light" | "dark";

const KEY = "macronaut.appearance";
let current: Appearance = "system";
const listeners = new Set<() => void>();

function publish(next: Appearance) {
  current = next;
  for (const l of listeners) l();
}

// Read once at start. Until it lands the phone's own setting is used, which
// is also what the saved value is most of the time.
void AsyncStorage.getItem(KEY)
  .then((saved) => {
    if (saved === "light" || saved === "dark") publish(saved);
  })
  .catch(() => {});

export function setAppearance(next: Appearance) {
  publish(next);
  void (next === "system" ? AsyncStorage.removeItem(KEY) : AsyncStorage.setItem(KEY, next)).catch(() => {});
}

export function useAppearance(): Appearance {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => current,
  );
}
