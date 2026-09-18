import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { Label, PrimaryButton, Sticker } from "@/components/kit";
import { Momo } from "@/components/momo";
import { alpha, mix } from "@/lib/color";
import type { FoodEntry } from "@/lib/schemas";
import { FONT, RADIUS, useTheme } from "@/lib/theme";

/**
 * "Tell me what you ate" — the website's composer.
 *
 * For now the phone reads meals with the offline food table the website
 * falls back on when it has no AI, so logging works with no signal at all.
 * AI readings, photos and barcodes arrive with the server work; the hint says
 * which one is doing the guessing rather than letting a table pass for a model.
 */

const EXAMPLES = [
  "scrambled eggs on toast, then a chicken caesar salad…",
  "cheeseburger, medium fries and a diet coke",
  "grilled chicken with sweet potato and broccoli",
  "protein shake, banana and a handful of almonds",
  "porridge with berries, then spaghetti bolognese",
];

export function Composer({
  onLog,
}: {
  onLog: (text: string) => Promise<{ added: FoodEntry[] } | { error: string }>;
}) {
  const p = useTheme();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<FoodEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [placeholder] = useState(() => EXAMPLES[Math.floor(Math.random() * EXAMPLES.length)]);

  async function submit() {
    if (!text.trim()) {
      setError("Tell me what you ate first 🥺");
      return;
    }
    setBusy(true);
    const result = await onLog(text);
    setBusy(false);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setError(null);
    setText("");
    setFound(result.added);
  }

  return (
    <View style={{ gap: 12 }}>
      <Sticker tint="violet" style={{ padding: 16 }} inset={false}>
        <View style={styles.row}>
          <Momo mood={busy ? "thinking" : text ? "curious" : "idle"} size={56} bare />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.title, { color: p.ink }]}>Tell me what you ate 🍜</Text>
            <View style={[styles.field, { backgroundColor: p.inset, boxShadow: `inset 0px 2px 6px ${alpha(p.violet, 0.1)}` }]}>
              <TextInput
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
            </View>
          </View>
        </View>

        <Text style={[styles.hint, { color: error ? p.peachText : p.inkSoft }]}>
          {error ?? "Plain English is fine — Momo guesses the portions from its food table."}
        </Text>

        <PrimaryButton label="Log it ✍️" onPress={submit} busy={busy} />
      </Sticker>

      {found ? <FoundIt entries={found} onClose={() => setFound(null)} /> : null}
    </View>
  );
}

/** What was just logged, as the website shows it: chips, then the two numbers. */
function FoundIt({ entries, onClose }: { entries: FoodEntry[]; onClose: () => void }) {
  const p = useTheme();
  const kcal = entries.reduce((a, e) => a + e.calories, 0);
  const protein = entries.reduce((a, e) => a + e.protein, 0);
  return (
    <Sticker tint="mint" style={{ padding: 16 }} inset={false}>
      <View style={styles.foundHead}>
        <Label>Found it 🎉</Label>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Dismiss" hitSlop={10}>
          <Text style={[styles.close, { color: p.inkSoft }]}>✕</Text>
        </Pressable>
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
    </Sticker>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  title: { fontFamily: FONT.display, fontSize: 16, marginBottom: 6 },
  field: { borderRadius: 24, padding: 12 },
  input: { fontFamily: FONT.body, fontSize: 16, lineHeight: 24, minHeight: 48, padding: 0, textAlignVertical: "top" },
  hint: { fontFamily: FONT.body, fontSize: 12, marginTop: 12, marginBottom: 10 },
  foundHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  close: { fontFamily: FONT.bodyBold, fontSize: 14 },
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
