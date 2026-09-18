import { useState, type ReactNode } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View, type TextStyle, type ViewStyle } from "react-native";
import { Canvas, Path } from "@shopify/react-native-skia";

import { mix } from "@/lib/color";
import { tap } from "@/lib/haptics";
import { svgPath } from "@/lib/skia";
import { STATUS_META } from "@/lib/nutrition";
import type { DayStatus } from "@/lib/schemas";
import { FONT, RADIUS, tokenColor, useTheme, type Tint } from "@/lib/theme";
import { Momo, type Mood } from "@/components/momo";

/**
 * The website's card kit — the sticker and the small pieces that sit on it.
 *
 * The sticker is the only surface in the app: a rounded card with a solid
 * "lip" under its bottom edge and a soft glow, so it reads as a cut-out
 * sitting on the page. Like the website's, it does not animate on mount; a
 * surface that is already there when you look is calmer than one arriving.
 */

/**
 * A vertical gradient as a style. Native React Native draws CSS gradients
 * itself (`experimental_backgroundImage`); the web build is plain CSS. The
 * solid colour underneath is what shows if neither is understood.
 */
export function verticalGradient(top: string, bottom: string): ViewStyle {
  const css = `linear-gradient(180deg, ${top} 0%, ${bottom} 100%)`;
  return Platform.OS === "web"
    ? ({ backgroundColor: bottom, backgroundImage: css } as ViewStyle)
    : { backgroundColor: bottom, experimental_backgroundImage: css };
}

export function horizontalGradient(from: string, to: string): ViewStyle {
  const css = `linear-gradient(90deg, ${from} 0%, ${to} 100%)`;
  return Platform.OS === "web"
    ? ({ backgroundColor: to, backgroundImage: css } as ViewStyle)
    : { backgroundColor: to, experimental_backgroundImage: css };
}

export function Sticker({
  children,
  tint = "plain",
  tilt,
  inset = true,
  style,
}: {
  children: ReactNode;
  tint?: Tint;
  /** Degrees of resting rotation, as on the site. */
  tilt?: number;
  inset?: boolean;
  style?: ViewStyle;
}) {
  const p = useTheme();
  const s = p.tints[tint];
  return (
    <View
      style={[
        {
          borderRadius: RADIUS.sticker,
          boxShadow: `0px 4px 0px 0px ${s.lip}, ${p.shadowSoft}`,
        },
        verticalGradient(s.top, s.bottom),
        inset && { padding: 20 },
        tilt ? { transform: [{ rotate: `${tilt}deg` }] } : null,
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function StickerHeading({
  emoji,
  title,
  hint,
  action,
}: {
  emoji?: string;
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  const p = useTheme();
  return (
    <View style={styles.heading}>
      <View style={styles.headingMain}>
        {emoji ? <Text style={styles.headingEmoji}>{emoji}</Text> : null}
        <View style={{ flexShrink: 1 }}>
          <Text style={[styles.h2, { color: p.ink }]}>{title}</Text>
          {hint ? <Text style={[styles.hint, { color: p.inkSoft }]}>{hint}</Text> : null}
        </View>
      </View>
      {action ?? null}
    </View>
  );
}

/** The site's `.label-cute`: small, spaced, upper-case Fredoka. */
export function Label({ children, style }: { children: ReactNode; style?: TextStyle }) {
  const p = useTheme();
  return <Text style={[styles.label, { color: p.inkSoft }, style]}>{children}</Text>;
}

export function StatusBadge({ status }: { status: DayStatus }) {
  const p = useTheme();
  const meta = STATUS_META[status];
  const c = tokenColor(p, meta.token);
  return (
    <View style={[styles.badge, { backgroundColor: mix(c, 18, p.card) }]}>
      <Text style={styles.badgeEmoji}>{meta.emoji}</Text>
      <Text style={[styles.badgeText, { color: mix(c, 78, p.ink) }]}>{meta.label}</Text>
    </View>
  );
}

/**
 * The website's primary button: solid violet on a darker lip, which it sinks
 * into when pressed.
 */
export function PrimaryButton({
  label,
  onPress,
  busy,
  disabled,
}: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress();
      }}
      disabled={busy || disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || disabled, busy }}
      style={({ pressed }) => [
        styles.primary,
        {
          boxShadow: `0px ${pressed ? 1 : 4}px 0px 0px #4f36c4`,
          transform: [{ translateY: pressed ? 3 : 0 }],
          opacity: disabled ? 0.6 : 1,
        },
      ]}
    >
      {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>{label}</Text>}
    </Pressable>
  );
}

/** A small rounded count: "954 kcal" beside a heading. */
export function Pill({ children, color, soft }: { children: ReactNode; color: string; soft: string }) {
  return (
    <View style={[styles.pill, { backgroundColor: soft }]}>
      <Text style={[styles.pillText, { color }]}>{children}</Text>
    </View>
  );
}

const SQUIGGLE =
  "M0 4 Q 10 0 20 4 T 40 4 T 60 4 T 80 4 T 100 4 T 120 4 T 140 4 T 160 4 T 180 4 T 200 4 T 220 4 T 240 4";

/** The hand-drawn divider, stretched to the card like the site's SVG. */
export function Squiggle() {
  const p = useTheme();
  const [width, setWidth] = useState(0);
  return (
    <View style={styles.squiggle} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 ? (
        <Canvas style={StyleSheet.absoluteFill}>
          <Path
            path={svgPath(SQUIGGLE)}
            style="stroke"
            strokeWidth={3}
            strokeCap="round"
            color={p.track}
            transform={[{ scaleX: width / 240 }]}
          />
        </Canvas>
      ) : null}
    </View>
  );
}

/** An empty state with Momo doing the talking. */
export function EmptyNest({
  mood = "curious",
  title,
  children,
}: {
  mood?: Mood;
  title: string;
  children?: ReactNode;
}) {
  const p = useTheme();
  return (
    <View style={styles.nest}>
      <Momo mood={mood} size={92} />
      <Text style={[styles.nestTitle, { color: p.ink }]}>{title}</Text>
      {children ? <Text style={[styles.nestBody, { color: p.inkSoft }]}>{children}</Text> : null}
    </View>
  );
}

/**
 * The website's magnet: a small tinted tile with a label, a big number and
 * an optional hint. Uncoloured tiles sit on the muted surface.
 */
export function Magnet({
  label,
  value,
  hint,
  color,
  emoji,
  style,
}: {
  label: string;
  value: string | number;
  hint?: string;
  color?: string;
  emoji?: string;
  style?: ViewStyle;
}) {
  const p = useTheme();
  return (
    <View style={[styles.magnet, { backgroundColor: color ? mix(color, 14, p.card) : p.muted }, style]}>
      <Label style={{ fontSize: 9 }}>{emoji ? `${emoji} ${label}` : label}</Label>
      <Text style={[styles.magnetValue, { color: color ?? p.ink }]}>{value}</Text>
      {hint ? <Text style={[styles.magnetHint, { color: p.inkSoft }]}>{hint}</Text> : null}
    </View>
  );
}

/**
 * A chevron, drawn rather than typed: the text glyphs (⌄ › ‹) come out as a
 * stray "v" or a speck in the display font, and differ by platform.
 */
export function Chevron({ direction, color, size = 10 }: { direction: "up" | "down" | "left" | "right"; color: string; size?: number }) {
  const rotate = { down: "45deg", up: "-135deg", left: "135deg", right: "-45deg" }[direction];
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRightWidth: 2.5,
        borderBottomWidth: 2.5,
        borderColor: color,
        borderRadius: 1.5,
        transform: [{ translateY: direction === "down" ? -size / 4 : direction === "up" ? size / 4 : 0 }, { translateX: direction === "right" ? -size / 4 : direction === "left" ? size / 4 : 0 }, { rotate }],
      }}
    />
  );
}

/** A small outlined pill button, for secondary actions on a card. */
export function SmallButton({ label, onPress, disabled, danger }: { label: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  const p = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [styles.smallButton, { borderColor: danger ? mix(p.destructive, 45, p.inset) : mix(p.violet, 30, p.inset), backgroundColor: pressed ? p.muted : p.inset, opacity: disabled ? 0.5 : 1 }]}
    >
      <Text style={[styles.smallButtonText, { color: danger ? p.destructive : p.ink }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  smallButton: { alignSelf: "flex-start", borderWidth: 2, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  smallButtonText: { fontFamily: FONT.bodyBold, fontSize: 13 },
  magnet: { flexGrow: 1, flexBasis: "45%", borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12 },
  magnetValue: { fontFamily: FONT.display, fontSize: 20, lineHeight: 22, marginTop: 4 },
  magnetHint: { fontFamily: FONT.body, fontSize: 12, marginTop: 4 },
  heading: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 16,
  },
  headingMain: { flexDirection: "row", alignItems: "flex-start", gap: 10, flexShrink: 1 },
  headingEmoji: { fontSize: 20, lineHeight: 24, marginTop: 1 },
  h2: { fontFamily: FONT.display, fontSize: 18, lineHeight: 22, letterSpacing: -0.27 },
  hint: { fontFamily: FONT.body, fontSize: 14, marginTop: 4 },
  label: {
    fontFamily: FONT.display,
    fontSize: 11,
    letterSpacing: 0.9,
    textTransform: "uppercase",
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 14,
    paddingVertical: 6,
    alignSelf: "center",
  },
  badgeEmoji: { fontSize: 14 },
  badgeText: { fontFamily: FONT.bodySemi, fontSize: 14 },
  primary: {
    height: 52,
    borderRadius: RADIUS.pill,
    backgroundColor: "#6a4ef0",
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: { color: "#fff", fontFamily: FONT.bodyBold, fontSize: 16 },
  pill: { borderRadius: RADIUS.pill, paddingHorizontal: 12, paddingVertical: 6 },
  pillText: { fontFamily: FONT.display, fontSize: 14 },
  squiggle: { height: 8, marginVertical: 20 },
  nest: { alignItems: "center", paddingHorizontal: 24, paddingVertical: 32 },
  nestTitle: { fontFamily: FONT.display, fontSize: 16, marginTop: 12, textAlign: "center" },
  nestBody: { fontFamily: FONT.body, fontSize: 14, marginTop: 6, textAlign: "center", maxWidth: 320 },
});
