import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Easing, useSharedValue, withTiming } from "react-native-reanimated";
import { Canvas, Path, Shadow, Skia } from "@shopify/react-native-skia";

import { alpha } from "@/lib/color";
import { useStill } from "@/lib/motion";
import { clamp, STATUS_META } from "@/lib/nutrition";
import type { DayStatus } from "@/lib/schemas";
import { FONT, GLIDE, tokenColor, useTheme } from "@/lib/theme";

/**
 * The day's score as a 240° dial, open at the bottom — the website's
 * `ScoreDial`. It fills to the score when it appears, as on the site, and
 * the arc glows in the status colour.
 */

const SWEEP = 240;
/** The site measures from 12 o'clock; Skia from 3 o'clock. */
const START = -120 - 90;

export function ScoreDial({ score, status, size = 92 }: { score: number; status: DayStatus; size?: number }) {
  const p = useTheme();
  const still = useStill();
  const color = tokenColor(p, STATUS_META[status].token);
  const pct = clamp(score / 100, 0, 1);

  const end = useSharedValue(still ? pct : 0);
  useEffect(() => {
    end.value = still ? pct : withTiming(pct, { duration: 1100, easing: Easing.bezier(...GLIDE) });
  }, [pct, still, end]);

  const k = size / 120;
  const arc = Skia.PathBuilder.Make().addArc({ x: 60 - 44, y: 60 - 44, width: 88, height: 88 }, START, SWEEP).detach();

  return (
    <View style={{ width: size, height: size }}>
      <Canvas style={StyleSheet.absoluteFill}>
        <Path
          path={arc}
          style="stroke"
          strokeWidth={13}
          strokeCap="round"
          color={p.track}
          transform={[{ scale: k }]}
        />
        <Path
          path={arc}
          style="stroke"
          strokeWidth={13}
          strokeCap="round"
          color={color}
          start={0}
          end={end}
          transform={[{ scale: k }]}
        >
          {/* CSS drop-shadow 8px is a blur of sigma 4, in drawing units. */}
          <Shadow dx={0} dy={0} blur={4} color={alpha(color, 0.42)} />
        </Path>
      </Canvas>
      <View style={styles.center}>
        <Text style={[styles.score, { color }]}>{score}</Text>
        <Text style={[styles.label, { color: p.inkSoft }]}>score</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, pointerEvents: "none", alignItems: "center", justifyContent: "center" },
  score: { fontFamily: FONT.display, fontSize: 24, lineHeight: 26 },
  label: {
    fontFamily: FONT.display,
    fontSize: 8,
    letterSpacing: 0.64,
    textTransform: "uppercase",
    marginTop: 2,
  },
});
