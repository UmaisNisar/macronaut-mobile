import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Easing, useSharedValue, withTiming } from "react-native-reanimated";
import { Canvas, Circle, DashPathEffect, Group, Line, LinearGradient, Path, vec } from "@shopify/react-native-skia";

import { alpha } from "@/lib/color";
import { diffDays, shortDayLabel, type Iso } from "@/lib/date";
import { smoothPath, type Point } from "@/lib/geometry";
import { useStill } from "@/lib/motion";
import { formatWeight, linearFit } from "@/lib/nutrition";
import type { UnitSystem } from "@/lib/schemas";
import { svgPath } from "@/lib/skia";
import { FONT, useTheme } from "@/lib/theme";

/**
 * The weight line — the website's WeightChart, same scale rules: a smoothed
 * line over a soft fill, a dashed regression once there are three readings,
 * and the target as a dashed mint rule unless it is so far below the data
 * that it would flatten the line, in which case it is named instead.
 */

const W = 720;
const H = 260;
const PAD = { top: 24, right: 18, bottom: 34, left: 46 };

export function WeightChart({ points, targetKg, units }: { points: { iso: Iso; kg: number }[]; targetKg: number; units: UnitSystem }) {
  const p = useTheme();
  const still = useStill();
  const [width, setWidth] = useState(0);
  const drawn = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    drawn.value = still ? 1 : withTiming(1, { duration: 1200, easing: Easing.bezier(0.22, 1, 0.36, 1) });
  }, [drawn, still, points.length]);

  if (points.length === 0) {
    return (
      <View style={[styles.empty, { borderColor: p.track }]}>
        <Text style={[styles.emptyText, { color: p.inkSoft }]}>Log a weight and the trend line starts here.</Text>
      </View>
    );
  }

  const first = points[0];
  const last = points[points.length - 1];
  const span = Math.max(1, diffDays(first.iso, last.iso));
  const values = points.map((pt) => pt.kg);
  const dataMin = Math.min(...values);
  const dataMax = Math.max(...values);
  const spread = dataMax - dataMin;
  const pad = Math.max(0.6, spread * 0.25);
  const targetInView = targetKg >= dataMin - Math.max(2.5, spread * 2);
  const yMin = targetInView ? Math.min(dataMin, targetKg) - pad : dataMin - pad;
  const yMax = dataMax + pad;
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const xOf = (iso: Iso) => PAD.left + (diffDays(first.iso, iso) / span) * plotW;
  const yOf = (kg: number) => PAD.top + (1 - (kg - yMin) / (yMax - yMin)) * plotH;

  const coords: Point[] = points.map((pt) => ({ x: xOf(pt.iso), y: yOf(pt.kg) }));
  const line = smoothPath(coords);
  const area = `${line} L ${coords[coords.length - 1].x} ${PAD.top + plotH} L ${coords[0].x} ${PAD.top + plotH} Z`;
  const fit = points.length >= 3 ? linearFit(points.map((pt) => ({ x: diffDays(first.iso, pt.iso), y: pt.kg }))) : null;
  const targetY = yOf(targetKg);
  const showTarget = targetInView && targetY > PAD.top && targetY < H - PAD.bottom;
  const grid = [yMax, (yMax + yMin) / 2, yMin];
  const k = width / W;
  const labels = [first, points[Math.floor(points.length / 2)], last].filter(
    (pt, i, arr) => arr.findIndex((q) => q.iso === pt.iso) === i,
  );

  return (
    <View
      style={{ height: H * k + (targetInView ? 0 : 20) || 1 }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Weight from ${formatWeight(first.kg, units)} to ${formatWeight(last.kg, units)} across ${span} days, against a ${formatWeight(targetKg, units)} target.`}
    >
      {width > 0 ? (
        <>
          <Canvas style={StyleSheet.absoluteFill}>
            <Group transform={[{ scale: k }]}>
              {grid.map((v, i) => (
                <Line key={i} p1={vec(PAD.left, yOf(v))} p2={vec(W - PAD.right, yOf(v))} strokeWidth={1} color={p.track} />
              ))}
              {showTarget ? (
                <Line p1={vec(PAD.left, targetY)} p2={vec(W - PAD.right, targetY)} strokeWidth={1.6} color={p.mint} opacity={0.85}>
                  <DashPathEffect intervals={[7, 6]} />
                </Line>
              ) : null}
              {fit ? (
                <Line
                  p1={vec(xOf(first.iso), yOf(fit.intercept))}
                  p2={vec(xOf(last.iso), yOf(fit.intercept + fit.slope * span))}
                  strokeWidth={1.6}
                  color={p.violet}
                  opacity={0.75}
                >
                  <DashPathEffect intervals={[3, 5]} />
                </Line>
              ) : null}
              <Path path={svgPath(area)}>
                <LinearGradient
                  start={vec(0, PAD.top)}
                  end={vec(0, PAD.top + plotH)}
                  colors={[alpha(p.violet, 0.35), alpha(p.violet, 0)]}
                />
              </Path>
              <Path
                path={svgPath(line)}
                style="stroke"
                strokeWidth={4}
                strokeCap="round"
                strokeJoin="round"
                color={p.violet}
                start={0}
                end={drawn}
              />
              {coords.map((c, i) => {
                const lastOne = i === coords.length - 1;
                return (
                  <Group key={points[i].iso}>
                    <Circle cx={c.x} cy={c.y} r={lastOne ? 7 : 4} color={lastOne ? p.violet : p.card} />
                    <Circle cx={c.x} cy={c.y} r={lastOne ? 7 : 4} style="stroke" strokeWidth={3} color={p.violet} />
                  </Group>
                );
              })}
            </Group>
          </Canvas>

          {/* The bottom line's number would sit on the dates, so it goes unsaid. */}
          {grid
            .filter((v) => yOf(v) < H - PAD.bottom - 10)
            .map((v, i) => (
              <Text key={i} style={[styles.axis, { color: p.inkSoft, top: yOf(v) * k - 7, right: width - (PAD.left - 6) * k }]}>
                {v.toFixed(1)}
              </Text>
            ))}
          {showTarget ? (
            <Text style={[styles.target, { color: p.mint, top: (targetY - 8) * k - 12, right: PAD.right * k }]}>
              TARGET {formatWeight(targetKg, units)}
            </Text>
          ) : null}
          {/* Under the chart, not over the line it would otherwise cross. */}
          {!targetInView ? (
            <Text style={[styles.target, { color: p.mint, top: H * k + 4, right: PAD.right * k }]}>↓ TARGET {formatWeight(targetKg, units)} — BELOW THIS VIEW</Text>
          ) : null}
          {labels.map((pt, i, arr) => {
            const x = xOf(pt.iso) * k;
            const align = i === 0 ? "start" : i === arr.length - 1 ? "end" : "middle";
            return (
              <Text
                key={pt.iso}
                style={[
                  styles.axis,
                  { color: p.inkSoft, top: (H - 10) * k - 11 },
                  align === "start" ? { left: x } : align === "end" ? { right: width - x } : { left: x - 40, width: 80, textAlign: "center" },
                ]}
              >
                {shortDayLabel(pt.iso)}
              </Text>
            );
          })}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { height: 208, borderRadius: 24, borderWidth: 2, borderStyle: "dashed", alignItems: "center", justifyContent: "center", padding: 16 },
  emptyText: { fontFamily: FONT.body, fontSize: 14, textAlign: "center" },
  axis: { position: "absolute", fontFamily: FONT.display, fontSize: 10 },
  target: { position: "absolute", fontFamily: FONT.display, fontSize: 10, letterSpacing: 1.4 },
});
