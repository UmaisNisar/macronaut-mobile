import { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { Canvas, Circle, DashPathEffect, Group, LinearGradient, Path, vec } from "@shopify/react-native-skia";

import { Label } from "@/components/kit";
import { Momo } from "@/components/momo";
import { kf, useLoop, useStill } from "@/lib/motion";
import { formatWeight, type Journey } from "@/lib/nutrition";
import type { UnitSystem } from "@/lib/schemas";
import { svgPath } from "@/lib/skia";
import { FONT, GLIDE, useTheme } from "@/lib/theme";

/**
 * The journey as a road — the website's JourneyPath. The travelled stretch is
 * solid candy, the rest a dotted trail, and Momo stands where you are on it.
 * The words and Momo are real text and views laid over it, as they are over
 * the site's.
 *
 * The road runs *downhill*: the weight on the chip falls as you walk, so a
 * road climbing to the goal read backwards. It is the site's curve mirrored
 * (y' = 318 - y), which keeps its gentle S, with the box taller than the
 * site's 230 so Momo — a fixed 62px tall whatever the width — still has room
 * above the high end of the road on a narrow phone.
 */

const W = 720;
const H = 300;
const P0 = { x: 62, y: 150 };
const P1 = { x: 250, y: 122 };
const P2 = { x: 470, y: 244 };
const P3 = { x: 656, y: 214 };
const PATH = `M ${P0.x} ${P0.y} C ${P1.x} ${P1.y}, ${P2.x} ${P2.y}, ${P3.x} ${P3.y}`;

function cubic(t: number) {
  const u = 1 - t;
  return {
    x: u * u * u * P0.x + 3 * u * u * t * P1.x + 3 * u * t * t * P2.x + t * t * t * P3.x,
    y: u * u * u * P0.y + 3 * u * u * t * P1.y + 3 * u * t * t * P2.y + t * t * t * P3.y,
  };
}

/** Arc-length lookup, so "40% there" lands 40% along the drawn road. */
function road() {
  const STEPS = 240;
  const pts = Array.from({ length: STEPS + 1 }, (_, i) => cubic(i / STEPS));
  const cum = [0];
  for (let i = 1; i <= STEPS; i++) {
    const dx = pts[i].x - pts[i - 1].x;
    const dy = pts[i].y - pts[i - 1].y;
    cum.push(cum[i - 1] + Math.sqrt(dx * dx + dy * dy));
  }
  const total = cum[STEPS];
  return (fraction: number) => {
    const want = Math.max(0, Math.min(1, fraction)) * total;
    let i = cum.findIndex((v) => v >= want);
    if (i < 0) i = STEPS;
    return pts[i];
  };
}

const glide = Easing.bezier(...GLIDE);

export function JourneyPath({ journey, units }: { journey: Journey; units: UnitSystem }) {
  const p = useTheme();
  const still = useStill();
  const [width, setWidth] = useState(0);
  const at = useMemo(road, []);
  const pct = journey.percent;
  const me = at(pct);
  const k = width / W;

  // Walked in once when the card first appears, like the site's whileInView.
  const walked = useSharedValue(still ? pct : 0);
  useEffect(() => {
    walked.value = still ? pct : withTiming(pct, { duration: 1500, easing: glide });
  }, [pct, still, walked]);

  const bob = useLoop(2.6, !still);
  const goalBob = useAnimatedStyle(() => ({ transform: [{ translateY: kf([0, -5, 0], bob.value) * k }] }));

  const small = Math.max(9, 12 * k);
  const place = (x: number, y: number) => ({ left: x * k, top: y * k });

  return (
    <View>
      <View
        style={{ height: H * k || 1 }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${Math.round(pct * 100)}% of the way from ${journey.startKg} to ${journey.targetKg} kilograms.`}
      >
        {width > 0 ? (
          <>
            <Canvas style={StyleSheet.absoluteFill}>
              <Group transform={[{ scale: k }]}>
                {/* road still to walk */}
                <Path path={svgPath(PATH)} style="stroke" strokeWidth={14} strokeCap="round" color={p.track} />
                <Path path={svgPath(PATH)} style="stroke" strokeWidth={4} strokeCap="round" color={p.card} opacity={0.9}>
                  <DashPathEffect intervals={[1, 18]} />
                </Path>
                {/* road already walked */}
                <Path path={svgPath(PATH)} style="stroke" strokeWidth={14} strokeCap="round" start={0} end={walked}>
                  <LinearGradient
                    start={vec(P0.x, 122)}
                    end={vec(P3.x, 244)}
                    colors={[p.violet, p.sky, p.mint]}
                    positions={[0, 0.6, 1]}
                  />
                </Path>
                {/* milestones */}
                {[0.25, 0.5, 0.75].map((m) => {
                  const c = at(m);
                  const done = pct >= m;
                  return (
                    <Group key={m}>
                      <Circle cx={c.x} cy={c.y} r={done ? 13 : 10} color={done ? p.sun : p.inset} />
                      <Circle cx={c.x} cy={c.y} r={done ? 13 : 10} style="stroke" strokeWidth={3} color={done ? p.sun : p.track} />
                    </Group>
                  );
                })}
                {/* start, dimmed while Momo is still standing on it */}
                <Group opacity={pct < 0.06 ? 0.4 : 1}>
                  <Circle cx={P0.x} cy={P0.y} r={16} color={p.inset} />
                  <Circle cx={P0.x} cy={P0.y} r={16} style="stroke" strokeWidth={4} color={p.track} />
                </Group>
              </Group>
            </Canvas>

            {[0.25, 0.5, 0.75].map((m) => {
              const c = at(m);
              const done = pct >= m;
              return (
                <View key={m} style={[styles.centre, place(c.x, c.y)]}>
                  {done ? <Text style={{ fontSize: Math.max(8, 13 * k), marginTop: -Math.max(8, 13 * k) * 0.62 }}>⭐</Text> : null}
                  <Text
                    style={[
                      styles.milestone,
                      { fontSize: small, color: done ? p.sun : p.inkSoft, position: "absolute", top: 20 * k },
                    ]}
                  >
                    {m * 100}%
                  </Text>
                </View>
              );
            })}

            <View style={[styles.centre, place(P0.x, P0.y), { opacity: pct < 0.06 ? 0.4 : 1 }]}>
              <Text style={{ fontSize: Math.max(10, 16 * k), marginTop: -Math.max(10, 16 * k) * 0.62 }}>🏠</Text>
            </View>

            {/* goal, bobbing */}
            <Animated.View style={[styles.centre, place(P3.x, P3.y), goalBob]}>
              <View
                style={[
                  styles.goal,
                  { width: 40 * k + 8, height: 40 * k + 8, borderRadius: 999, backgroundColor: p.inset, borderColor: p.mintSoft },
                ]}
              >
                <Text style={{ fontSize: Math.max(12, 21 * k) }}>🎯</Text>
              </View>
            </Animated.View>

            <View style={[styles.label, { left: P0.x * k, top: H * k * (P0.y / H) + H * k * 0.12 }]}>
              <Label style={{ fontSize: 9 }}>Start</Label>
              <Text style={[styles.value, { color: p.ink }]}>{formatWeight(journey.startKg, units)}</Text>
            </View>
            <View style={[styles.label, { left: P3.x * k, top: H * k * (P3.y / H) + H * k * 0.14 }]}>
              <Label style={{ fontSize: 9 }}>Goal</Label>
              <Text style={[styles.value, { color: p.mint }]}>{formatWeight(journey.targetKg, units)}</Text>
            </View>

            {/* you are here: Momo on a pin above the road */}
            <View style={[styles.me, place(me.x, me.y)]}>
              <View style={[styles.chip, { backgroundColor: p.inset, boxShadow: `0px 3px 0px 0px ${p.lip}` }]}>
                <Text style={[styles.chipText, { color: p.ink }]}>{formatWeight(journey.currentKg, units)}</Text>
              </View>
              <View style={{ marginVertical: -4 }}>
                <Momo mood={journey.reachedGoal ? "celebrating" : "proud"} size={62} bare shadow={false} />
              </View>
              <View style={[styles.pin, { backgroundColor: p.violet }]} />
            </View>
          </>
        ) : null}
      </View>

      <View style={styles.readout}>
        <Text style={[styles.pct, { color: p.violet }]}>{Math.round(pct * 100)}%</Text>
        <Text style={[styles.pctNote, { color: p.inkSoft }]}>of the way there</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { position: "absolute", width: 0, height: 0, alignItems: "center", justifyContent: "center", overflow: "visible" },
  milestone: { fontFamily: FONT.bodyBold, width: 60, textAlign: "center" },
  goal: { position: "absolute", alignItems: "center", justifyContent: "center", borderWidth: 3 },
  label: { position: "absolute", width: 90, marginLeft: -45, alignItems: "center" },
  value: { fontFamily: FONT.display, fontSize: 14 },
  me: { position: "absolute", width: 120, marginLeft: -60, alignItems: "center", transform: [{ translateY: "-100%" }], paddingBottom: 4 },
  chip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  chipText: { fontFamily: FONT.bodyBold, fontSize: 12 },
  pin: { width: 10, height: 10, borderRadius: 2, transform: [{ rotate: "45deg" }] },
  readout: { flexDirection: "row", alignItems: "flex-end", justifyContent: "center", gap: 8, marginTop: 12 },
  pct: { fontFamily: FONT.display, fontSize: 36, lineHeight: 38 },
  pctNote: { fontFamily: FONT.bodySemi, fontSize: 14, paddingBottom: 4 },
});
