import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { mix } from "@/lib/color";
import { relativeDayLabel, type Iso } from "@/lib/date";
import type { FoodEntry } from "@/lib/schemas";
import { FONT, RADIUS, useTheme } from "@/lib/theme";

/**
 * "Find a meal you've had before…" — the website's FoodSearch, and each
 * result opens the day it was eaten. The website searches on submit; a phone
 * keyboard's search key is easy to miss, so this searches once typing pauses,
 * and only the latest search is ever shown.
 */

const PAUSE_MS = 350;
export function FoodSearch({
  today,
  search,
  onOpen,
}: {
  today: Iso;
  search: (term: string) => Promise<FoodEntry[]>;
  onOpen: (date: Iso) => void;
}) {
  const p = useTheme();
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<FoodEntry[] | null>(null);
  const [pending, setPending] = useState(false);
  const latest = useRef(0);

  const run = useCallback(
    async (value: string) => {
      const query = value.trim();
      const id = ++latest.current;
      if (query.length < 2) {
        setResults(null);
        setPending(false);
        return;
      }
      setPending(true);
      const found = await search(query.slice(0, 60));
      // A slower, older search must not replace a newer one's answer.
      if (id !== latest.current) return;
      setResults(found);
      setPending(false);
    },
    [search],
  );

  useEffect(() => {
    const timer = setTimeout(() => void run(term), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [term, run]);

  return (
    <View style={{ marginBottom: 16 }}>
      <View style={[styles.field, { backgroundColor: p.inset }]}>
        <Text style={[styles.icon, { color: p.inkSoft }]}>⌕</Text>
        <TextInput
          value={term}
          onChangeText={setTerm}
          onSubmitEditing={() => void run(term)}
          returnKeyType="search"
          placeholder="Find a meal you've had before…"
          placeholderTextColor={mix(p.inkSoft, 70, p.inset)}
          accessibilityLabel="Search your food history"
          style={[styles.input, { color: p.ink }]}
        />
        {term ? (
          <Pressable
            onPress={() => {
              setTerm("");
              setResults(null);
            }}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            hitSlop={10}
          >
            <Text style={[styles.icon, { color: p.inkSoft }]}>✕</Text>
          </Pressable>
        ) : null}
      </View>

      {pending ? <Text style={[styles.note, { color: p.inkSoft, fontFamily: FONT.bodySemi }]}>Looking…</Text> : null}

      {results && !pending ? (
        results.length === 0 ? (
          <Text style={[styles.note, { color: p.inkSoft }]}>Nothing matching “{term.trim()}” in your log yet.</Text>
        ) : (
          <View style={{ marginTop: 8, gap: 6 }}>
            {results.map((entry) => (
              <Pressable
                key={entry.id}
                onPress={() => onOpen(entry.logDate)}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.result,
                  { backgroundColor: pressed ? mix(p.violet, 6, p.card) : p.card, boxShadow: `0px 3px 0px 0px ${p.lip}` },
                ]}
              >
                <Text style={{ fontSize: 18 }}>{entry.emoji}</Text>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={[styles.name, { color: p.ink }]}>
                    {entry.name}
                  </Text>
                  <Text style={[styles.meta, { color: p.inkSoft }]}>
                    {relativeDayLabel(entry.logDate, today)} · {entry.quantity}
                  </Text>
                </View>
                <Text style={[styles.kcal, { color: p.peach }]}>{Math.round(entry.calories)}</Text>
              </Pressable>
            ))}
          </View>
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: RADIUS.pill, paddingHorizontal: 16, paddingVertical: 10 },
  icon: { fontFamily: FONT.bodyBold, fontSize: 16 },
  input: { flex: 1, minWidth: 0, fontFamily: FONT.bodySemi, fontSize: 16, padding: 0 },
  note: { fontFamily: FONT.body, fontSize: 12, marginTop: 8, paddingHorizontal: 4 },
  result: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 10 },
  name: { fontFamily: FONT.bodyBold, fontSize: 14 },
  meta: { fontFamily: FONT.body, fontSize: 12 },
  kcal: { fontFamily: FONT.display, fontSize: 14 },
});
