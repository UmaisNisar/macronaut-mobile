import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { BarcodeScanner } from "@/components/barcode-scanner";
import { Label, PrimaryButton, Sticker } from "@/components/kit";
import { Momo } from "@/components/momo";
import { alpha, mix } from "@/lib/color";
import type { LogResult } from "@/lib/data/local-data";
import { saved } from "@/lib/haptics";
import { hasExpoModule } from "@/lib/native";
import { snapMeal } from "@/lib/photo";
import type { FoodEntry } from "@/lib/schemas";
import { FONT, RADIUS, useTheme } from "@/lib/theme";

/**
 * "Tell me what you ate" — the website's composer.
 *
 * Meals are read by the model through the read-meal function, the same
 * prompts the website uses; with no signal the phone's food table guesses
 * instead, and says so. A photo goes to the model too, with anything already
 * typed riding along as a hint — "the sauce is mayo" is exactly what a
 * picture cannot tell it.
 */

/** What Momo is doing while the model reads — the website's lines. */
const WORKING = [
  { icon: "🔍", text: "Investigating your meal…" },
  { icon: "🧠", text: "Doing some food math…" },
  { icon: "🍕", text: "Calculating deliciousness…" },
  { icon: "👀", text: "Double-checking that snack…" },
  { icon: "📊", text: "Asking the nutrition brain…" },
];

/*
 * Speech needs a native module that Expo Go lacks, and importing it there
 * throws, so the button's file is only loaded where it can work.
 */
const voice =
  Platform.OS === "web" || hasExpoModule("ExpoSpeechRecognition")
    ? (require("@/components/voice-button") as typeof import("@/components/voice-button"))
    : null;
const VoiceButton = voice?.canListen() ? voice.VoiceButton : null;

const EXAMPLES = [
  "scrambled eggs on toast, then a chicken caesar salad…",
  "cheeseburger, medium fries and a diet coke",
  "grilled chicken with sweet potato and broccoli",
  "protein shake, banana and a handful of almonds",
  "porridge with berries, then spaghetti bolognese",
];

export function Composer({
  onLog,
  onPhoto,
  onBarcode,
  onUndo,
  start,
  title = "Tell me what you ate 🍜",
}: {
  /** The website says "Add something to this day 🍜" on a past day. */
  title?: string;
  onLog: (text: string) => Promise<LogResult>;
  onPhoto: (imageBase64: string, note: string | undefined) => Promise<LogResult>;
  /** Scanning is offered on Today only, as on the website. */
  onBarcode?: (code: string) => Promise<LogResult>;
  /** Take back what was just logged, from its own card. */
  onUndo?: (entries: FoodEntry[]) => Promise<void>;
  /**
   * Start straight away — from a widget, a quick action or a link: the
   * keyboard up, the camera open, or the scanner open. A new `at` starts it
   * again; the same one does not.
   */
  start?: { with: "type" | "photo" | "scan"; at: number; text?: string };
}) {
  const p = useTheme();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<{ entries: FoodEntry[]; notice: string | null } | null>(null);
  const [kept, setKept] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [listening, setListening] = useState(false);
  const input = useRef<TextInput>(null);
  const [scanAt, setScanAt] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (!start) return;
    if (start.text) setText(start.text);
    if (start.with === "type") setTimeout(() => input.current?.focus(), 350);
    else if (start.with === "photo") void photo();
    else if (onBarcode) setScanAt(start.at);
    // A new request starts it, not a re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start?.at]);

  useEffect(() => {
    if (!busy) return;
    setStep(0);
    const id = setInterval(() => setStep((i) => (i + 1) % WORKING.length), 1500);
    return () => clearInterval(id);
  }, [busy]);

  function show(result: LogResult) {
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setError(null);
    setText("");
    if ("queued" in result) {
      setFound(null);
      setKept(result.notice);
      return;
    }
    setKept(null);
    saved();
    setFound({ entries: result.added, notice: result.notice });
  }

  async function photo() {
    const snap = await snapMeal();
    if (!snap) return;
    if ("problem" in snap) {
      setError(snap.problem);
      return;
    }
    setBusy(true);
    setFound(null);
    const result = await onPhoto(snap.base64, text.trim() || undefined);
    setBusy(false);
    show(result);
  }
  const [placeholder] = useState(() => EXAMPLES[Math.floor(Math.random() * EXAMPLES.length)]);

  async function submit() {
    if (!text.trim()) {
      setError("Tell me what you ate first 🥺");
      return;
    }
    setBusy(true);
    setFound(null);
    const result = await onLog(text);
    setBusy(false);
    show(result);
  }

  return (
    <View style={{ gap: 12 }}>
      <Sticker tint="violet" style={{ padding: 16 }} inset={false}>
        <View style={styles.row}>
          <Momo mood={busy ? "thinking" : text ? "curious" : "idle"} size={56} bare />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.title, { color: p.ink }]}>{title}</Text>
            <View style={[styles.field, { backgroundColor: p.inset, boxShadow: `inset 0px 2px 6px ${alpha(p.violet, 0.1)}` }]}>
              <TextInput
                ref={input}
                value={text}
                onChangeText={(v) => {
                  setText(v);
                  if (error) setError(null);
                }}
                placeholder={placeholder}
                placeholderTextColor={mix(p.inkSoft, 60, p.inset)}
                multiline
                style={[styles.input, { color: p.ink }]}
                accessibilityLabel="What you ate"
                onSubmitEditing={submit}
                blurOnSubmit
                returnKeyType="done"
              />
              {VoiceButton ? (
                <View style={styles.mic}>
                  <VoiceButton
                    text={text}
                    onText={(heard) => {
                      setText(heard);
                      if (error) setError(null);
                    }}
                    onListening={setListening}
                    onProblem={setError}
                    disabled={busy}
                  />
                </View>
              ) : null}
            </View>
          </View>
        </View>

        {busy ? (
          <Text style={[styles.hint, styles.working, { color: p.violet }]}>
            {WORKING[step].icon} {WORKING[step].text}
          </Text>
        ) : listening ? (
          <Text style={[styles.hint, styles.working, { color: p.peachText }]}>👂 Listening… tap ⏹ when you’re done</Text>
        ) : (
          <Text style={[styles.hint, { color: error ? p.peachText : p.inkSoft }]}>
            {error ?? "Plain English is fine — Momo works out the portions."}
          </Text>
        )}

        <View style={[styles.actions, onBarcode ? styles.stacked : null]}>
          <Pressable
            onPress={photo}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Log a meal from a photo"
            style={({ pressed }) => [
              styles.photo,
              onBarcode ? styles.half : null,
              {
                borderColor: mix(p.violet, 35, p.inset),
                backgroundColor: pressed ? mix(p.violet, 10, p.inset) : p.inset,
                opacity: busy ? 0.6 : 1,
              },
            ]}
          >
            <Text style={[styles.photoText, { color: p.ink }]}>📸 Photo</Text>
          </Pressable>
          {onBarcode ? (
            <View style={styles.half}>
              <BarcodeScanner
                openWhen={scanAt}
                onCode={onBarcode}
                onDone={(result) => {
                  setFound(null);
                  show(result);
                }}
              />
            </View>
          ) : null}
          {/* With three, the two small ones share a row and this one has the width. */}
          <View style={onBarcode ? styles.whole : { flex: 1 }}>
            <PrimaryButton label="Let Momo look 🔍" onPress={submit} busy={busy} />
          </View>
        </View>
      </Sticker>

      {kept ? (
        <Sticker style={{ padding: 16 }} inset={false}>
          <View style={styles.foundHead}>
            <Label>Saved for later 📥</Label>
            <Pressable onPress={() => setKept(null)} accessibilityRole="button" accessibilityLabel="Dismiss" hitSlop={10}>
              <Text style={[styles.close, { color: p.inkSoft }]}>✕</Text>
            </Pressable>
          </View>
          <Text style={[styles.notice, { color: p.inkSoft, marginTop: 0 }]}>{kept}</Text>
        </Sticker>
      ) : null}

      {found ? (
        <FoundIt
          entries={found.entries}
          notice={found.notice}
          onClose={() => setFound(null)}
          onUndo={
            onUndo
              ? () => {
                  void onUndo(found.entries);
                  setFound(null);
                }
              : undefined
          }
        />
      ) : null}
    </View>
  );
}

/** What was just logged, as the website shows it: chips, then the two numbers. */
function FoundIt({ entries, notice, onClose, onUndo }: { entries: FoodEntry[]; notice: string | null; onClose: () => void; onUndo?: () => void }) {
  const p = useTheme();
  const kcal = entries.reduce((a, e) => a + e.calories, 0);
  const protein = entries.reduce((a, e) => a + e.protein, 0);
  return (
    <Sticker tint="mint" style={{ padding: 16 }} inset={false}>
      <View style={styles.foundHead}>
        <Label>Found it 🎉</Label>
        <View style={styles.foundActions}>
          {onUndo ? (
            <Pressable onPress={onUndo} accessibilityRole="button" hitSlop={10}>
              <Text style={[styles.undo, { color: p.violet }]}>Undo</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Dismiss" hitSlop={10}>
            <Text style={[styles.close, { color: p.inkSoft }]}>✕</Text>
          </Pressable>
        </View>
      </View>
      <View style={styles.chips}>
        {entries.map((e) => (
          <View key={e.id} style={[styles.chip, { backgroundColor: p.inset, boxShadow: `0px 2px 0px 0px ${p.mintSoft}` }]}>
            <Text style={{ fontSize: 17 }}>{e.emoji}</Text>
            <Text style={[styles.chipName, { color: p.ink }]}>{e.name}</Text>
            <Text style={[styles.chipKcal, { color: p.peach }]}>{Math.round(e.calories)}</Text>
          </View>
        ))}
      </View>
      <View style={styles.magnets}>
        <View style={[styles.magnet, { backgroundColor: p.peachSoft }]}>
          <Label style={{ fontSize: 9 }}>🔥 Energy</Label>
          <Text style={[styles.magnetValue, { color: p.peach }]}>{Math.round(kcal).toLocaleString()} kcal</Text>
        </View>
        <View style={[styles.magnet, { backgroundColor: p.mintSoft }]}>
          <Label style={{ fontSize: 9 }}>💪 Protein</Label>
          <Text style={[styles.magnetValue, { color: p.mint }]}>{Math.round(protein)} g</Text>
        </View>
      </View>
      {notice ? <Text style={[styles.notice, { color: p.inkSoft }]}>{notice}</Text> : null}
    </Sticker>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  title: { fontFamily: FONT.display, fontSize: 16, marginBottom: 6 },
  field: { borderRadius: 24, padding: 12, flexDirection: "row", alignItems: "flex-end", gap: 8 },
  mic: { marginBottom: -2, marginRight: -2 },
  input: { flex: 1, minWidth: 0, fontFamily: FONT.body, fontSize: 16, lineHeight: 24, minHeight: 48, padding: 0, textAlignVertical: "top" },
  hint: { fontFamily: FONT.body, fontSize: 12, marginTop: 12, marginBottom: 10 },
  working: { fontFamily: FONT.bodyBold, fontSize: 14 },
  actions: { flexDirection: "row", gap: 8, alignItems: "stretch" },
  stacked: { flexWrap: "wrap" },
  half: { flexGrow: 1, flexBasis: "40%", minHeight: 48 },
  whole: { flexBasis: "100%" },
  photo: { borderWidth: 2, borderRadius: RADIUS.pill, paddingHorizontal: 16, justifyContent: "center", alignItems: "center" },
  photoText: { fontFamily: FONT.bodyBold, fontSize: 15 },
  notice: { fontFamily: FONT.body, fontSize: 12, marginTop: 12 },
  foundHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  close: { fontFamily: FONT.bodyBold, fontSize: 14 },
  foundActions: { flexDirection: "row", alignItems: "center", gap: 16 },
  undo: { fontFamily: FONT.bodyBold, fontSize: 14 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: RADIUS.pill,
    paddingVertical: 6,
    paddingLeft: 8,
    paddingRight: 14,
  },
  chipName: { fontFamily: FONT.bodyBold, fontSize: 14 },
  chipKcal: { fontFamily: FONT.display, fontSize: 12 },
  magnets: { flexDirection: "row", gap: 12, marginTop: 16 },
  magnet: { flex: 1, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
  magnetValue: { fontFamily: FONT.display, fontSize: 20, marginTop: 2 },
});
