import { useEffect, useRef, useState } from "react";
import { Redirect, useLocalSearchParams } from "expo-router";
import { StyleSheet, Text, View } from "react-native";

import { Momo } from "@/components/momo";
import { useToast } from "@/components/toast";
import { useAuth } from "@/lib/auth";
import { useLocalData } from "@/lib/data/local-data";
import { todayIso } from "@/lib/date";
import { FONT, useTheme } from "@/lib/theme";

/**
 * `macronautmobile://log` — the way in from outside the app.
 *
 * The widgets open it bare, and it goes to Today with the keyboard up. With
 * `?text=…` it logs those words straight away and says what Momo found —
 * which is what a Siri Shortcut ("Dictate text", then "Open URL") or any other
 * automation needs to log a meal without a tap. `?with=photo` or `?with=scan`
 * opens the camera or the scanner instead.
 */
export default function LogLink() {
  const p = useTheme();
  const { text, with: how } = useLocalSearchParams<{ text?: string; with?: string }>();
  const { session, loading } = useAuth();
  const { db, logText } = useLocalData();
  const toast = useToast();
  const [done, setDone] = useState(false);
  const started = useRef(false);
  const words = text?.trim();

  useEffect(() => {
    if (!words || !db || started.current) return;
    started.current = true;
    void logText(words, todayIso()).then((result) => {
      if ("error" in result) toast.show(result.error);
      else if ("queued" in result) toast.show(result.notice);
      else {
        const kcal = Math.round(result.added.reduce((a, e) => a + e.calories, 0));
        toast.show(`Logged ${result.added.map((e) => e.name).join(", ")} · ${kcal.toLocaleString()} kcal`);
      }
      setDone(true);
    });
  }, [words, db, logText, toast]);

  if (loading) return null;
  if (!session) return <Redirect href="/sign-in" />;
  if (!words) {
    const compose = how === "photo" || how === "scan" ? how : "type";
    return <Redirect href={{ pathname: "/", params: { compose, at: String(Date.now()) } }} />;
  }
  if (done) return <Redirect href="/" />;
  return (
    <View style={[styles.screen, { backgroundColor: p.background }]}>
      <Momo mood="thinking" size={96} />
      <Text style={[styles.text, { color: p.ink }]}>Momo is reading “{words}”…</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  text: { fontFamily: FONT.display, fontSize: 18, textAlign: "center" },
});
