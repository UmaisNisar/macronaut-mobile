import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

import { AuthProvider } from "@/lib/auth";
import { LocalDataProvider } from "@/lib/data/local-data";

/**
 * The shell: who is signed in, the phone's copy of their account, and one
 * screen at a time.
 */
export default function RootLayout() {
  return (
    <AuthProvider>
      <LocalDataProvider>
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerShown: false }} />
      </LocalDataProvider>
    </AuthProvider>
  );
}
