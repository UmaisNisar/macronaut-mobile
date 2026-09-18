import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { BottomTabBarProps } from "expo-router/js-tabs";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { kf, useLoop, useStill } from "@/lib/motion";
import { tap } from "@/lib/haptics";
import { FONT, useTheme, type Palette } from "@/lib/theme";

/**
 * The website's bottom dock: a white card floating over the page, one
 * candy-coloured pill that slides to whichever tab is open, and the open
 * tab's emoji bobbing. The pill is one element moved by a transform on the UI
 * thread — the website learned the hard way that a pill which remounts per
 * tab jumps when the page behind it is busy.
 */

export const TABS: { name: string; label: string; emoji: string; color: (p: Palette) => string }[] = [
  { name: "index", label: "Today", emoji: "🍓", color: (p) => p.violet },
  { name: "journal", label: "Journal", emoji: "📖", color: (p) => p.sky },
  { name: "journey", label: "Journey", emoji: "🚀", color: (p) => p.mint },
  { name: "insights", label: "Insights", emoji: "✨", color: (p) => p.sun },
  { name: "you", label: "You", emoji: "🌱", color: (p) => p.peach },
];

/** How much a screen must leave clear at the bottom so the dock covers nothing. */
export const DOCK_CLEARANCE = 96;

export function Dock({ state, navigation, insets }: BottomTabBarProps) {
  const p = useTheme();
  const [width, setWidth] = useState(0);
  const index = state.index;
  const slot = width / TABS.length;
  const x = useSharedValue(0);
  const still = useStill();

  useEffect(() => {
    x.value = still ? index * slot : withTiming(index * slot, { duration: 260, easing: Easing.bezier(0.33, 1, 0.68, 1) });
  }, [index, slot, still, x]);

  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      <View
        style={[
          styles.card,
          { backgroundColor: p.card, boxShadow: `0px -2px 24px -8px rgba(123, 97, 255, 0.35), 0px 4px 0px 0px ${p.lip}` },
        ]}
      >
        <View style={styles.row} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          {width > 0 ? (
            <Animated.View
              style={[styles.pill, { width: slot, backgroundColor: TABS[index]?.color(p) ?? "transparent" }, pill]}
            />
          ) : null}
          {state.routes.map((route, i) => {
            const tab = TABS.find((t) => t.name === route.name);
            if (!tab) return null;
            const active = i === index;
            return (
              <Pressable
                key={route.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={tab.label}
                onPress={() => {
                  if (!active) tap();
                  const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
                  if (!active && !event.defaultPrevented) navigation.navigate(route.name, route.params);
                }}
                style={styles.item}
              >
                <Bob active={active}>{tab.emoji}</Bob>
                <Text style={[styles.label, { color: active ? p.onCandy : p.inkSoft }]}>{tab.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

/** The open tab's emoji: `y: [0, -4, 0]` over 1.6s, as on the website. */
function Bob({ active, children }: { active: boolean; children: string }) {
  const still = useStill();
  const t = useLoop(1.6, active && !still);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: active ? kf([0, -4, 0], t.value) : 0 }],
  }));
  return <Animated.Text style={[styles.emoji, style]}>{children}</Animated.Text>;
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 0, right: 0, bottom: 0, pointerEvents: "box-none" },
  card: { marginHorizontal: 8, borderRadius: 28, padding: 6 },
  row: { flexDirection: "row", alignItems: "stretch" },
  pill: { position: "absolute", top: 0, bottom: 0, left: 0, borderRadius: 24 },
  item: { flex: 1, minHeight: 54, alignItems: "center", justifyContent: "center", gap: 2, paddingHorizontal: 4 },
  emoji: { fontSize: 18, lineHeight: 22 },
  label: { fontFamily: FONT.bodyBold, fontSize: 10 },
});
