import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

import { horizontalGradient } from "@/components/kit";
import { mix } from "@/lib/color";
import { useStill } from "@/lib/motion";
import { clamp } from "@/lib/nutrition";
import { FONT, GLIDE, useTheme, type Palette } from "@/lib/theme";

/**
 * Five macro tanks — the website's `MacroMeters`.
 *
 * Each fill is scaled rather than widened, as on the site: a transform never
 * asks for layout, so five bars filling at once cost nothing. They fill on
 * arrival with the site's timing — 900ms, each a beat after the last.
 */

export type MacroKind = "protein" | "carbs" | "fat" | "fiber" | "sugar";
export type MacroRow = { kind: MacroKind; value: number; target: number };

export function macroStyle(p: Palette, kind: MacroKind) {
  return {
    protein: { name: "Protein", emoji: "💪", color: p.mint, soft: p.mintSoft },
    carbs: { name: "Carbs", emoji: "⚡", color: p.sky, soft: p.skySoft },
    fat: { name: "Fat", emoji: "🥑", color: p.sun, soft: p.sunSoft },
    fiber: { name: "Fiber", emoji: "🌱", color: p.leaf, soft: p.leafSoft },
    sugar: { name: "Sugar", emoji: "🍬", color: p.berry, soft: p.berrySoft },
  }[kind];
}

export function MacroMeters({ rows }: { rows: MacroRow[] }) {
  return (
    <View style={{ gap: 16 }}>
      {rows.map((row, i) => (
        <Meter key={row.kind} row={row} index={i} />
      ))}
    </View>
  );
}

function Meter({ row, index }: { row: MacroRow; index: number }) {
  const p = useTheme();
  const still = useStill();
  const s = macroStyle(p, row.kind);
  const pct = clamp(row.value / Math.max(1, row.target), 0, 1);
  const over = row.value > row.target * 1.15;
  // A star means "nailed it", so overshooting does not earn one.
  const hit = row.value >= row.target * 0.95 && !over;
  const fill = Math.max(pct, row.value > 0 ? 0.07 : 0);

  const scale = useSharedValue(still ? fill : 0);
  useEffect(() => {
    scale.value = still
      ? fill
      : withDelay(150 + index * 90, withTiming(fill, { duration: 900, easing: Easing.bezier(...GLIDE) }));
  }, [fill, index, still, scale]);
  const fillStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: scale.value }] }));

  const shown = row.value > 0 && row.value < 10 ? row.value.toFixed(1) : String(Math.round(row.value));

  return (
    <View style={styles.row}>
      <View style={[styles.token, { backgroundColor: s.soft }]}>
        <Text style={styles.tokenEmoji}>{s.emoji}</Text>
        {hit ? <Text style={styles.star}>⭐</Text> : null}
      </View>

      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={styles.top}>
          <Text style={[styles.name, { color: p.ink }]} numberOfLines={1}>
            {s.name}
          </Text>
          <Text style={[styles.amount, { color: p.inkSoft }]}>
            <Text style={{ color: s.color }}>{shown}</Text>
            {` / ${Math.round(row.target)}g`}
          </Text>
        </View>

        <View style={[styles.tank, { backgroundColor: s.soft }]}>
          <Animated.View
            style={[
              styles.fill,
              over ? horizontalGradient(s.color, p.peach) : horizontalGradient(mix(s.color, 62, p.card), s.color),
              fillStyle,
            ]}
          >
            <View style={styles.gloss} />
          </Animated.View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  token: { width: 40, height: 40, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  tokenEmoji: { fontSize: 18 },
  star: { position: "absolute", top: -6, right: -6, fontSize: 12 },
  top: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 6,
  },
  name: { fontFamily: FONT.bodySemi, fontSize: 14, flexShrink: 1 },
  amount: { fontFamily: FONT.display, fontSize: 14 },
  tank: { height: 14, borderRadius: 999, overflow: "hidden" },
  fill: { height: "100%", width: "100%", borderRadius: 999, transformOrigin: "left" },
  gloss: {
    position: "absolute",
    left: 4,
    right: 4,
    top: 3,
    height: 3,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.35)",
  },
});
