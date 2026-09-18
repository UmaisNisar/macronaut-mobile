import { useEffect } from "react";
import { View } from "react-native";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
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
import { AuthProvider } from "@/lib/auth";
import { LocalDataProvider } from "@/lib/data/local-data";
import { useTheme } from "@/lib/theme";

// The splash stays up until the fonts are in, so no text is ever drawn in the
// system font and then swapped — the jump the website avoids with font-display.
void SplashScreen.preventAutoHideAsync();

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
    <AuthProvider>
      <LocalDataProvider>
        <ThemeProvider value={navTheme}>
          <View style={{ flex: 1, backgroundColor: p.background }}>
            <CandyBackground />
            <StatusBar style={p.dark ? "light" : "dark"} />
            <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: "transparent" } }} />
          </View>
        </ThemeProvider>
      </LocalDataProvider>
    </AuthProvider>
  );
}
