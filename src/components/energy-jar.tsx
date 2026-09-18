import { useEffect } from "react";
import { Platform, StyleSheet, Text, View, type TextStyle } from "react-native";
import {
  Easing,
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import {
  Canvas,
  Circle,
  Group,
  Line,
  LinearGradient,
  Oval,
  Path,
  RadialGradient,
  DashPathEffect,
  rect,
  rrect,
  vec,
} from "@shopify/react-native-skia";

import { alpha } from "@/lib/color";
import { useLoop, useStill } from "@/lib/motion";
import { clamp, isOnTarget } from "@/lib/nutrition";
import { svgPath } from "@/lib/skia";
import { FONT, GLIDE, useTheme } from "@/lib/theme";

/**
 * Today's energy as a jar of liquid — the website's `EnergyBubble`, in Skia.
 *
 * The level rises with what you have eaten, two offset waves drift across the
 * surface, and bubbles float up through it. Going over target turns the liquid
 * warm and pushes it past the brim rather than clipping, because how far over
 * is exactly what a calorie tracker must not hide.
 *
 * Geometry, colours and timings are the website's. The waves and bubbles run
 * on the UI thread; nothing here re-renders React while it moves.
 */

const SIZE = 220;
const CX = 110;
const CY = 110;
const R = 92;
const TOP = CY - R;
const BOTTOM = CY + R;

/** One repeating wave surface, twice as wide as the jar so it can loop. */
function wavePath(amp: number, period: number): string {
  const half = period / 2;
  let d = "M 0 0";
  for (let x = 0; x < SIZE * 2; x += period) {
    d += ` q ${half / 2} ${-amp} ${half} 0 q ${half / 2} ${amp} ${half} 0`;
  }
  return `${d} L ${SIZE * 2} ${BOTTOM + 20} L 0 ${BOTTOM + 20} Z`;
}
const BACK_WAVE = wavePath(7, 110);
const FRONT_WAVE = wavePath(5, 88);

/** How high the liquid sits, 0..1.08, for a day's calories. */
export function jarLevel(calories: number, target: number): number {
  const ratio = calories / Math.max(1, target);
  // Past the brim it keeps filling, but slowly, so 200% still reads as "a lot".
  return clamp(ratio > 1 ? 1 + Math.min(0.08, (ratio - 1) * 0.16) : ratio, 0, 1.08);
}

const glide = Easing.bezier(...GLIDE);
/** CSS `ease-out`. */
const easeOut = Easing.bezierFn(0, 0, 0.58, 1);

export function EnergyJar({ calories, target, size = 240 }: { calories: number; target: number; size?: number }) {
  const p = useTheme();
  const still = useStill();
  const onTarget = isOnTarget(calories, target);
  const over = calories / Math.max(1, target) > 1;
  const remaining = Math.round(target - calories);

  // The level glides to a new value when a meal lands, but a screen opening
  // shows the day as it is — no filling animation on every visit.
  const level = useSharedValue(jarLevel(calories, target));
  useEffect(() => {
    level.value = withTiming(jarLevel(calories, target), { duration: 1100, easing: glide });
  }, [calories, target, level]);
  const surfaceY = useDerivedValue(() => BOTTOM - level.value * (BOTTOM - TOP));

  const backDrift = useLoop(6, !still);
  const frontDrift = useLoop(4, !still);
  const back = useDerivedValue(() => [
    { translateX: -110 * backDrift.value },
    { translateY: surfaceY.value + 4 },
  ]);
  const front = useDerivedValue(() => [
    { translateX: -88 * frontDrift.value },
    { translateY: surfaceY.value },
  ]);

  const [a, b] = over ? p.jarLiquidOver : p.jarLiquid;
  const liquid = <LinearGradient start={vec(0, -7)} end={vec(0, BOTTOM + 20)} colors={[a, b]} />;

  // The jar's glass, as a clip: a rounded rect as round as it is wide.
  const clip = rrect(rect(CX - R, CY - R, R * 2, R * 2), R, R);

  const k = size / SIZE;
  const plate = p.jarPlate;
  const op = p.jarPlateOpacity;
  // The browser build takes the CSS shorthand; phones take the three props.
  const label: TextStyle = !p.dark
    ? {}
    : Platform.OS === "web"
      ? ({ textShadow: "0px 1px 3px rgba(8, 4, 18, 0.9)" } as TextStyle)
      : { textShadowColor: "rgba(8, 4, 18, 0.9)", textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 };

  return (
    <View
      style={{ width: size, height: size, alignSelf: "center" }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${Math.round(calories)} of ${target} calories eaten. ${
        over ? `${Math.abs(remaining)} over` : `${remaining} left`
      }.`}
    >
      <Canvas style={StyleSheet.absoluteFill}>
        <Group transform={[{ scale: k }]}>
          {/* jar body */}
          <Circle cx={CX} cy={CY} r={R} color={p.track} />

          <Group clip={clip}>
            <Group transform={back}>
              <Path path={svgPath(BACK_WAVE)} opacity={0.45}>
                {liquid}
              </Path>
            </Group>
            <Group transform={front}>
              <Path path={svgPath(FRONT_WAVE)}>{liquid}</Path>
              <Path path={svgPath(FRONT_WAVE)} style="stroke" strokeWidth={2.5} color={p.jarMeniscus} opacity={0.65} />
            </Group>

            {calories > 0 && !still
              ? [0, 1, 2, 3, 4].map((i) => (
                  <Bubble key={i} index={i} surfaceY={surfaceY} color={p.jarBubble} />
                ))
              : null}
          </Group>

          {/* glass shine */}
          <Group transform={[{ rotate: (-24 * Math.PI) / 180 }]} origin={vec(CX - 34, CY - 44)}>
            <Oval x={CX - 34 - 16} y={CY - 44 - 26} width={32} height={52} color="#ffffff" opacity={p.jarShine} />
          </Group>

          {/* frosted label plate, so the readout has its own ground */}
          <Circle cx={CX} cy={CY} r={72}>
            <RadialGradient
              c={vec(CX, CY)}
              r={72}
              colors={[alpha(plate, op), alpha(plate, op * 0.94), alpha(plate, op * 0.6), alpha(plate, 0)]}
              positions={[0, 0.42, 0.7, 1]}
            />
          </Circle>

          {/* rim, and the dotted ring around it */}
          <Circle cx={CX} cy={CY} r={R} style="stroke" strokeWidth={7} color={p.track} />
          <Circle cx={CX} cy={CY} r={R + 8} style="stroke" strokeWidth={3} strokeCap="round" color={p.track}>
            <DashPathEffect intervals={[2, 9]} />
          </Circle>

          {/* the brim: "target" has a physical place on the jar */}
          <Line
            p1={vec(CX + R - 20, TOP)}
            p2={vec(CX + R + 2, TOP)}
            strokeWidth={3}
            strokeCap="round"
            color={p.violetSoft}
            opacity={0.55}
          />
        </Group>
      </Canvas>

      {/* readout */}
      <View style={styles.readout}>
        <Text style={[styles.kicker, { color: p.jarLabel }, label]}>
          {onTarget ? "On target" : over ? "Over by" : "Still got"}
        </Text>
        <Text
          style={[
            styles.number,
            { color: onTarget ? p.mint : over ? p.peach : p.ink },
            label,
          ]}
        >
          {onTarget ? "🎯" : Math.abs(remaining).toLocaleString()}
        </Text>
        <Text style={[styles.unit, { color: p.jarLabel }, label]}>
          {onTarget
            ? over
              ? `${Math.abs(remaining)} kcal over, still in range`
              : `${Math.abs(remaining)} kcal left, in range`
            : over
              ? "kcal over"
              : "kcal left"}
        </Text>
        <View style={[styles.tally, { backgroundColor: alpha(p.inset, 0.8) }]}>
          <Text style={[styles.tallyText, { color: p.inkSoft }]}>
            <Text style={{ color: p.peach }}>{Math.round(calories).toLocaleString()}</Text>
            {" / "}
            {target.toLocaleString()}
          </Text>
        </View>
      </View>
    </View>
  );
}

/**
 * One bubble: rises from the bottom to just under the surface, fading in and
 * out, on the website's `jar-bubble` keyframes — ease-out, 0 → 0.55 → 0.
 */
function Bubble({ index: i, surfaceY, color }: { index: number; surfaceY: SharedValue<number>; color: string }) {
  const loop = useLoop(3 + i * 0.6, true, i * 0.7);
  const x = 48 + i * 30 + (i % 2) * 8;
  const r = 3 + (i % 3);
  const cy = useDerivedValue(() => {
    const rise = Math.max(0, BOTTOM - 6 - (surfaceY.value + 8));
    return BOTTOM - 6 - rise * easeOut(loop.value);
  });
  const opacity = useDerivedValue(() => {
    const t = loop.value;
    return t < 0.5 ? 0.55 * easeOut(t / 0.5) : 0.55 * (1 - easeOut((t - 0.5) / 0.5));
  });
  return <Circle cx={x} cy={cy} r={r} color={color} opacity={opacity} />;
}

const styles = StyleSheet.create({
  readout: {
    position: "absolute", top: 0, right: 0, bottom: 0, left: 0,
    pointerEvents: "none",
    alignItems: "center",
    justifyContent: "center",
  },
  kicker: {
    fontFamily: FONT.display,
    fontSize: 10.5,
    letterSpacing: 0.84,
    textTransform: "uppercase",
  },
  number: { fontFamily: FONT.display, fontSize: 46, lineHeight: 50, marginTop: 2 },
  unit: { fontFamily: FONT.bodySemi, fontSize: 12, marginTop: 4 },
  tally: { marginTop: 8, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  tallyText: { fontFamily: FONT.bodySemi, fontSize: 11 },
});
