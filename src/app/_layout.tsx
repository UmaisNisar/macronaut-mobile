import { useEffect } from "react";
import { View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type ErrorBoundaryProps } from "expo-router";
import { Pressable, Text } from "react-native";
import * as SplashScreen from "expo-splash-screen";
import { ShareIntentProvider } from "expo-share-intent";
import { StatusBar } from "expo-status-bar";
import {
  Fredoka_500Medium,
  Fredoka_600SemiBold,
  Fredoka_700Bold,
} from "@expo-google-fonts/fredoka";
import {
  Nunito_400Regular,
  Nunito_500Medium,
  Nunito_600SemiBold,
  Nunito_700Bold,
  Nunito_800ExtraBold,
  useFonts,
} from "@expo-google-fonts/nunito";

import { CandyBackground } from "@/components/candy-background";
import { ToastProvider } from "@/components/toast";
import { AuthProvider } from "@/lib/auth";
import { installErrorReporter, reportError } from "@/lib/error-report";
import { LocalDataProvider } from "@/lib/data/local-data";
import { useNotificationTaps } from "@/lib/replies";
import { hasExpoModule } from "@/lib/native";
import { useTheme } from "@/lib/theme";

// The splash stays up until the fonts are in, so no text is ever drawn in the
// system font and then swapped — the jump the website avoids with font-display.
void SplashScreen.preventAutoHideAsync();
/** Things shared from other apps need the share extension, which Expo Go lacks. */
const canReceiveShares = hasExpoModule("ExpoShareIntentModule");
installErrorReporter();

/**
 * The shell: who is signed in, the phone's copy of their account, the candy
 * background every page sits on, and one screen at a time.
 */
export default function RootLayout() {
  const p = useTheme();
  const [fontsLoaded, fontError] = useFonts({
    Fredoka_500Medium,
    Fredoka_600SemiBold,
    Fredoka_700Bold,
    Nunito_400Regular,
    Nunito_500Medium,
    Nunito_600SemiBold,
    Nunito_700Bold,
    Nunito_800ExtraBold,
  });
  // A font that fails to load is not a reason to show nothing at all.
  const ready = fontsLoaded || Boolean(fontError);
  useNotificationTaps(ready);

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  // React Navigation paints every screen with its theme's background — a flat
  // grey by default — which would hide the candy background under the page.
  const base = p.dark ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: { ...base.colors, background: "transparent", card: p.card, text: p.ink, primary: p.violet },
  };

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AuthProvider>
        <LocalDataProvider>
          <ThemeProvider value={navTheme}>
            <View style={{ flex: 1, backgroundColor: p.background }}>
              <CandyBackground />
              <StatusBar style={p.dark ? "light" : "dark"} />
              <ToastProvider>
                <ShareIntentProvider options={{ disabled: !canReceiveShares, resetOnBackground: true }}>
                  <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: "transparent" } }} />
                </ShareIntentProvider>
              </ToastProvider>
            </View>
          </ThemeProvider>
        </LocalDataProvider>
      </AuthProvider>
    </GestureHandlerRootView>
  );
}

/**
 * A screen that failed to draw: noted in the error log, and a way back that
 * is not closing the app. The website's global-error page, for a phone.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    reportError("render", error.message, error.stack);
  }, [error]);
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 12, backgroundColor: "#f7f5ff" }}>
      <Text style={{ fontSize: 40 }}>🫠</Text>
      <Text style={{ fontSize: 20, fontWeight: "700", color: "#2e2545", textAlign: "center" }}>Something went wrong</Text>
      <Text style={{ fontSize: 14, color: "#6b6186", textAlign: "center" }}>
        That screen could not be drawn. It has been noted, and nothing you saved is lost.
      </Text>
      <Pressable onPress={() => void retry()} accessibilityRole="button" style={{ marginTop: 8, backgroundColor: "#6a4ef0", borderRadius: 999, paddingHorizontal: 22, paddingVertical: 12 }}>
        <Text style={{ color: "#fff", fontWeight: "700", fontSize: 15 }}>Try again</Text>
      </Pressable>
    </View>
  );
}
