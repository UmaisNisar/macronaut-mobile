import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { Label } from "@/components/kit";
import type { FrequentFood } from "@/lib/db/store";
import { FONT, RADIUS, useTheme } from "@/lib/theme";

/**
 * "Log again" — the website's quick-repeat row. What you eat most, first;
 * one tap copies it into today with no estimate made, so breakfast is
 * instant, free, and the same numbers as last time.
 */
export function LogAgain({ foods, onRepeat }: { foods: FrequentFood[]; onRepeat: (food: FrequentFood) => void }) {
  const p = useTheme();
  const [added, setAdded] = useState<string | null>(null);

  useEffect(() => {
    if (!added) return;
    const t = setTimeout(() => setAdded(null), 1500);
    return () => clearTimeout(t);
  }, [added]);

  if (!foods.length) return null;

  return (
    <View>
      <View style={styles.head}>
        <Label>Log again</Label>
        {foods.length > 3 ? <Text style={[styles.more, { color: p.inkSoft }]}>swipe for more →</Text> : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {foods.map((food) => (
          <Pressable
            key={food.entryId}
            onPress={() => {
              setAdded(food.entryId);
              onRepeat(food);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Log ${food.name} again`}
            style={({ pressed }) => [
              styles.chip,
              {
                backgroundColor: p.card,
                boxShadow: `0px ${pressed ? 1 : 3}px 0px 0px ${p.lip}`,
                transform: [{ translateY: pressed ? 2 : 0 }],
              },
            ]}
          >
            <Text style={{ fontSize: 18 }}>{food.emoji}</Text>
            <View>
              <Text style={[styles.name, { color: p.ink }]} numberOfLines={1}>
                {food.name}
              </Text>
              <Text style={[styles.kcal, { color: added === food.entryId ? p.mint : p.inkSoft }]}>
                {added === food.entryId ? "added!" : `${Math.round(food.calories)} kcal`}
              </Text>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", paddingHorizontal: 4, marginBottom: 8 },
  more: { fontFamily: FONT.bodySemi, fontSize: 10 },
  row: { gap: 8, paddingHorizontal: 4, paddingBottom: 6 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: RADIUS.pill,
    paddingVertical: 8,
    paddingLeft: 12,
    paddingRight: 14,
  },
  name: { fontFamily: FONT.bodyBold, fontSize: 12, maxWidth: 152 },
  kcal: { fontFamily: FONT.display, fontSize: 10 },
});
