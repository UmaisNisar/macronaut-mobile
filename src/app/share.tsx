import { useEffect, useRef, useState } from "react";
import { Redirect } from "expo-router";
import { useShareIntentContext } from "expo-share-intent";
import { StyleSheet, Text, View } from "react-native";

import { Momo } from "@/components/momo";
import { useToast } from "@/components/toast";
import { useLocalData } from "@/lib/data/local-data";
import { todayIso } from "@/lib/date";
import { prepareImage } from "@/lib/photo";
import { FONT, useTheme } from "@/lib/theme";

/**
 * Something shared to Macronaut from another app — the share sheet in
 * Photos, a menu, a message. A picture is read as a meal photo straight
 * away; words go into the composer for you to check and send, since shared
 * text is as likely to be a recipe as a meal.
 */
export default function Share() {
  const p = useTheme();
  const { hasShareIntent, shareIntent, resetShareIntent, isReady } = useShareIntentContext();
  const { db, logPhoto } = useLocalData();
  const toast = useToast();
  const [to, setTo] = useState<string | null>(null);
  const started = useRef(false);

  const image = shareIntent.files?.find((f) => f.mimeType.startsWith("image/"));
  const words = (shareIntent.text ?? shareIntent.webUrl ?? "").trim();

  useEffect(() => {
    if (!isReady || started.current) return;
    if (!hasShareIntent) {
      setTo("/");
      return;
    }
    if (!image) {
      started.current = true;
      resetShareIntent();
      setTo(words ? `/?compose=type&at=${Date.now()}&text=${encodeURIComponent(words.slice(0, 500))}` : "/");
      return;
    }
    if (!db) return;
    started.current = true;
    void (async () => {
      const snap = await prepareImage(image.path, image.width, image.height);
      if (!snap || "problem" in snap) {
        toast.show(snap?.problem ?? "That image could not be opened.");
      } else {
        const result = await logPhoto(snap.base64, undefined, todayIso());
        if ("error" in result) toast.show(result.error);
        else if ("queued" in result) toast.show(result.notice);
        else toast.show(`Logged ${result.added.map((e) => e.name).join(", ")}`);
      }
      resetShareIntent();
      setTo("/");
    })();
  }, [isReady, hasShareIntent, image, words, db, logPhoto, resetShareIntent, toast]);

  if (to) return <Redirect href={to as never} />;
  return (
    <View style={[styles.screen, { backgroundColor: p.background }]}>
      <Momo mood="thinking" size={96} />
      <Text style={[styles.text, { color: p.ink }]}>{image ? "Momo is looking at your photo…" : "Opening…"}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  text: { fontFamily: FONT.display, fontSize: 18, textAlign: "center" },
});
