import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

/**
 * The shell. Deliberately bare for now: this project starts from the rules of
 * the app rather than from its screens, so there is one route until the
 * design is ported (see README).
 */
export default function RootLayout() {
  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false }} />
    </>
  );
}
