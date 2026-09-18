import { useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { Label, PrimaryButton, Sticker } from "@/components/kit";
import { Momo } from "@/components/momo";
import { mix } from "@/lib/color";
import { addDays, relativeDayLabel, type Iso } from "@/lib/date";
import type { Badge } from "@/lib/data/local-data";
import { kgToLb, lbToKg, round } from "@/lib/nutrition";
import type { AiWeightNote, UnitSystem } from "@/lib/schemas";
import { FONT, RADIUS, useTheme } from "@/lib/theme";

/**
 * "New weigh-in! ⚖️" — the website's LogWeightDialog, as a sheet. Pre-filled
 * with the last reading and nudged with − and +, because the new one is
 * almost always within a kilo of it; then Momo's reaction.
 */

type Phase = "form" | "thinking" | "reaction";

export function WeighIn({
  open,
  onClose,
  today,
  units,
  currentKg,
  onSave,
  onAsk,
}: {
  open: boolean;
  onClose: () => void;
  today: Iso;
  units: UnitSystem;
  currentKg: number;
  onSave: (kg: number, date: Iso, note: string | null) => Promise<{ previousKg: number | null; unlocked: Badge[] }>;
  onAsk: (date: Iso) => Promise<AiWeightNote | null>;
}) {
  const p = useTheme();
  const unit = units === "imperial" ? "lb" : "kg";
  const step = units === "imperial" ? 0.2 : 0.1;
  const start = round(units === "imperial" ? kgToLb(currentKg) : currentKg, 1);
  const [value, setValue] = useState(String(start));
  const [date, setDate] = useState<Iso>(today);
  const [note, setNote] = useState("");
  const [phase, setPhase] = useState<Phase>("form");
  const [coach, setCoach] = useState<AiWeightNote | null>(null);
  const [news, setNews] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  const close = () => {
    onClose();
    setTimeout(() => {
      setPhase("form");
      setCoach(null);
      setNews([]);
      setProblem(null);
      setValue(String(start));
      setDate(today);
      setNote("");
    }, 200);
  };

  const nudge = (by: number) => {
    const n = Number(value);
    const next = round((Number.isFinite(n) ? n : start) + by, 1);
    setValue(String(Math.min(400, Math.max(20, next))));
  };

  async function save() {
    const entered = Number(value.replace(",", "."));
    const kg = units === "imperial" ? lbToKg(entered) : entered;
    if (!Number.isFinite(entered) || kg < 25 || kg > 400) {
      setProblem("That number looks a bit odd 🤔");
      return;
    }
    setProblem(null);
    setPhase("thinking");
    const { previousKg, unlocked } = await onSave(round(kg, 2), date, note.trim() || null);
    const lines = unlocked.map((b) => `${b.emoji} ${b.name} — achievement unlocked!`);
    // 50 g of slack: weights keep two decimals, and a scale that reads a
    // touch lighter has not moved.
    if (previousKg !== null && kg < previousKg - 0.05 && !unlocked.length) {
      const drop = round(units === "imperial" ? kgToLb(previousKg - kg) : previousKg - kg, 1);
      lines.push(`📉 The scale moved! Down ${drop} ${unit} since your last reading.`);
    }
    setNews(lines);
    const note_ = await onAsk(date);
    if (!note_) {
      close();
      return;
    }
    setCoach(note_);
    setPhase("reaction");
  }

  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={phase === "thinking" ? undefined : close} accessibilityLabel="Close" />
        <Sticker style={styles.sheet}>
          {phase === "form" ? (
            <>
              <Text style={[styles.title, { color: p.ink }]}>New weigh-in! ⚖️</Text>
              <Text style={[styles.hint, { color: p.inkSoft }]}>
                Daily, weekly, whenever. The line matters more than any single number.
              </Text>

              <View style={styles.row}>
                <Momo mood="curious" size={76} bare />
                <View style={{ flex: 1, gap: 6 }}>
                  <Label>Today you are…</Label>
                  <View style={styles.stepper}>
                    <Nudge label="−" onPress={() => nudge(-step)} />
                    <View style={[styles.field, { backgroundColor: p.inset }]}>
                      <TextInput
                        value={value}
                        onChangeText={setValue}
                        keyboardType="decimal-pad"
                        accessibilityLabel={`Weight in ${unit}`}
                        style={[styles.value, { color: p.ink }]}
                      />
                      <Text style={[styles.unit, { color: p.inkSoft }]}>{unit}</Text>
                    </View>
                    <Nudge label="+" onPress={() => nudge(step)} />
                  </View>
                </View>
              </View>

              <Label style={{ marginTop: 16, marginBottom: 6 }}>When?</Label>
              <View style={styles.dateRow}>
                <Nudge label="‹" onPress={() => setDate(addDays(date, -1))} accessibilityLabel="Day before" />
                <Text style={[styles.date, { color: p.ink }]}>{relativeDayLabel(date, today)}</Text>
                <Nudge label="›" onPress={() => setDate(addDays(date, 1))} disabled={date >= today} accessibilityLabel="Day after" />
              </View>

              <Label style={{ marginTop: 16, marginBottom: 6 }}>Note · optional</Label>
              <TextInput
                value={note}
                onChangeText={setNote}
                maxLength={240}
                placeholder="after gym, salty dinner…"
                placeholderTextColor={mix(p.inkSoft, 60, p.inset)}
                accessibilityLabel="Note"
                style={[styles.note, { backgroundColor: p.inset, color: p.ink }]}
              />

              {problem ? <Text style={[styles.problem, { color: p.peachText }]}>{problem}</Text> : null}

              <View style={styles.actions}>
                <Pressable onPress={close} accessibilityRole="button" style={styles.later}>
                  <Text style={[styles.laterText, { color: p.inkSoft }]}>Later</Text>
                </Pressable>
                <View style={{ flex: 1 }}>
                  <PrimaryButton label="Save it ✨" onPress={() => void save()} />
                </View>
              </View>
            </>
          ) : phase === "thinking" ? (
            <View style={{ alignItems: "center", gap: 12, paddingVertical: 8 }}>
              <Text style={[styles.title, { color: p.ink }]}>Saved! 🎯</Text>
              <Momo mood="thinking" size={88} />
              <Label>Momo is checking the bigger picture…</Label>
            </View>
          ) : (
            <View style={{ gap: 12 }}>
              {news.map((line) => (
                <View key={line} style={[styles.news, { backgroundColor: p.sunSoft }]}>
                  <Text style={[styles.newsText, { color: p.ink }]}>{line}</Text>
                </View>
              ))}
              <View style={styles.row}>
                <Momo mood={coach?.tone === "celebrate" ? "celebrating" : "caring"} size={88} bare />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.headline, { color: p.ink }]}>{coach?.headline}</Text>
                  <Text style={[styles.message, { color: p.inkSoft }]}>{coach?.message}</Text>
                </View>
              </View>
              <PrimaryButton label="Thanks Momo 💕" onPress={close} />
            </View>
          )}
        </Sticker>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Nudge({
  label,
  onPress,
  disabled,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  const p = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (label === "−" ? "Less" : "More")}
      style={({ pressed }) => [
        styles.nudge,
        { backgroundColor: p.muted, opacity: disabled ? 0.35 : 1, transform: [{ scale: pressed ? 0.9 : 1 }] },
      ]}
    >
      <Text style={[styles.nudgeText, { color: p.violet }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", padding: 12, backgroundColor: "rgba(18, 12, 36, 0.45)" },
  sheet: { marginBottom: 12 },
  title: { fontFamily: FONT.display, fontSize: 20 },
  hint: { fontFamily: FONT.bodySemi, fontSize: 14, lineHeight: 20, marginTop: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, marginTop: 16 },
  stepper: { flexDirection: "row", alignItems: "center", gap: 8 },
  field: { flex: 1, flexDirection: "row", alignItems: "baseline", borderRadius: 18, paddingHorizontal: 12, height: 56 },
  value: { flex: 1, minWidth: 0, fontFamily: FONT.display, fontSize: 24, paddingVertical: 12 },
  unit: { fontFamily: FONT.bodyBold, fontSize: 14 },
  nudge: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  nudgeText: { fontFamily: FONT.display, fontSize: 22, lineHeight: 24 },
  dateRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  date: { flex: 1, textAlign: "center", fontFamily: FONT.display, fontSize: 16 },
  note: { borderRadius: RADIUS.pill, paddingHorizontal: 16, paddingVertical: 10, fontFamily: FONT.bodySemi, fontSize: 15 },
  problem: { fontFamily: FONT.bodySemi, fontSize: 13, marginTop: 12 },
  actions: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 20 },
  later: { paddingHorizontal: 12, paddingVertical: 10 },
  laterText: { fontFamily: FONT.bodyBold, fontSize: 14 },
  news: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
  newsText: { fontFamily: FONT.bodyBold, fontSize: 13 },
  headline: { fontFamily: FONT.display, fontSize: 17, lineHeight: 22 },
  message: { fontFamily: FONT.body, fontSize: 14, lineHeight: 21, marginTop: 6 },
});
