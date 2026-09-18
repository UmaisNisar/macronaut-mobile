import { Alert, Platform } from "react-native";

/**
 * Ask before doing something that cannot be taken back. The browser build
 * has no native alert with buttons, so it uses the browser's confirm.
 */
export function confirmThen(
  title: string,
  message: string,
  labels: { go: string; stay: string },
  action: () => void,
) {
  if (Platform.OS === "web") {
    if (window.confirm(`${message}\n\n${title}`)) action();
    return;
  }
  Alert.alert(title, message, [
    { text: labels.stay, style: "cancel" },
    { text: labels.go, style: "destructive", onPress: action },
  ]);
}

/**
 * Signing out empties the phone. With changes still waiting to be sent, that
 * would lose them, so it asks first — and says how many.
 */
export function confirmSignOut(outbox: { waiting: number; changes: number } | null, signOut: () => Promise<void>) {
  if (!outbox || outbox.waiting === 0) {
    void signOut();
    return;
  }
  // A day's rebuild can be all that is left; it is still worth not losing.
  const waiting = Math.max(1, outbox.changes);
  const message = `${waiting} change${waiting === 1 ? " hasn’t" : "s haven’t"} reached Macronaut yet. Signing out now loses ${waiting === 1 ? "it" : "them"}.`;
  confirmThen("Sign out anyway?", message, { go: "Sign out", stay: "Stay signed in" }, () => void signOut());
}
