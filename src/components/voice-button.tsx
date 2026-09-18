import { useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text } from "react-native";
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";

import { mix } from "@/lib/color";
import { tap } from "@/lib/haptics";
import { useTheme } from "@/lib/theme";

/**
 * Say what you ate. Tap to talk, tap again (or stop talking) to finish; the
 * words land in the composer as you speak, after anything already typed, and
 * you still send them yourself — a misheard "fries" should be caught before
 * Momo reads it, not after.
 *
 * Only loaded where speech recognition exists (see composer.tsx): this file
 * imports the native module, which is missing from Expo Go.
 */
export function VoiceButton({
  text,
  onText,
  onListening,
  onProblem,
  disabled,
}: {
  text: string;
  onText: (text: string) => void;
  /** So the composer can say Momo is listening. */
  onListening: (listening: boolean) => void;
  onProblem: (message: string) => void;
  disabled?: boolean;
}) {
  const p = useTheme();
  const [listening, setListening] = useState(false);
  // What was typed before speaking; the transcript goes after it.
  const before = useRef("");

  const listen = (on: boolean) => {
    setListening(on);
    onListening(on);
  };
  useSpeechRecognitionEvent("start", () => listen(true));
  useSpeechRecognitionEvent("end", () => listen(false));
  useSpeechRecognitionEvent("result", (event) => {
    const heard = event.results[0]?.transcript?.trim();
    if (heard) onText(before.current ? `${before.current} ${heard}` : heard);
  });
  useSpeechRecognitionEvent("error", (event) => {
    listen(false);
    // Stopping, or saying nothing at all, is not a problem worth a message.
    if (event.error === "aborted" || event.error === "no-speech" || event.error === "speech-timeout") return;
    onProblem(
      event.error === "not-allowed"
        ? "Momo needs the microphone (and speech recognition) to hear you — allow them in Settings."
        : "Momo couldn’t hear that. Try again, or type it.",
    );
  });

  async function toggle() {
    tap();
    if (listening) {
      ExpoSpeechRecognitionModule.stop();
      return;
    }
    const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!permission.granted) {
      onProblem("Momo needs the microphone (and speech recognition) to hear you — allow them in Settings.");
      return;
    }
    before.current = text.trim();
    ExpoSpeechRecognitionModule.start({
      lang: "en-US",
      interimResults: true,
      // The server recogniser may help: food names are odd, and it knows more
      // of them than the phone's own model does.
      requiresOnDeviceRecognition: false,
      addsPunctuation: true,
      contextualStrings: ["protein shake", "oat milk", "biryani", "granola", "sourdough", "latte"],
    });
  }

  return (
    <Pressable
      onPress={() => void toggle()}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={listening ? "Stop listening" : "Say what you ate"}
      accessibilityState={{ disabled, busy: listening }}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: listening ? p.peach : pressed ? mix(p.violet, 22, p.inset) : mix(p.violet, 12, p.inset),
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      <Text style={styles.glyph}>{listening ? "⏹" : "🎙️"}</Text>
    </Pressable>
  );
}

/** Whether this build can listen: the native module on a phone, the Web Speech API in a browser. */
export function canListen(): boolean {
  try {
    return Platform.OS === "web"
      ? typeof window !== "undefined" && ("webkitSpeechRecognition" in window || "SpeechRecognition" in window)
      : ExpoSpeechRecognitionModule.isRecognitionAvailable();
  } catch {
    return false;
  }
}

const styles = StyleSheet.create({
  button: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  glyph: { fontSize: 18 },
});
