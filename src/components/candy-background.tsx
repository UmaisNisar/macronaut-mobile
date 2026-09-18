import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { BlurMask, Canvas, Circle } from "@shopify/react-native-skia";

import { useTheme } from "@/lib/theme";

/**
 * The soft blobs and food doodles behind every page — the website's
 * `CandyBackground`, same colours, sizes and places.
 *
 * Held still. On the site they drift over 26 seconds; on a phone that is a
 * full-screen blur redrawn every frame for something nobody looks at, which
 * is battery spent on nothing.
 */

type Place = { top?: number; left?: number; right?: number; bottom?: number };

const BLOBS: (Place & { size: number })[] = [
  { size: 320, top: -0.06, left: -0.08 },
  { size: 260, top: 0.12, right: -0.06 },
  { size: 300, bottom: -0.08, left: 0.1 },
  { size: 200, bottom: 0.18, right: 0.08 },
];

const DOODLES: (Place & { emoji: string; size: number })[] = [
  { emoji: "🍓", top: 0.14, left: 0.06, size: 22 },
  { emoji: "🥑", top: 0.3, right: 0.09, size: 20 },
  { emoji: "🍜", bottom: 0.26, left: 0.12, size: 21 },
  { emoji: "🥑", top: 0.62, right: 0.14, size: 19 },
  { emoji: "🥕", top: 0.08, right: 0.28, size: 18 },
  { emoji: "🫐", bottom: 0.12, right: 0.3, size: 17 },
];

export function CandyBackground() {
  const p = useTheme();
  const { width: w, height: h } = useWindowDimensions();

  const x = (place: Place, size: number) =>
    place.left !== undefined ? place.left * w : w - (place.right ?? 0) * w - size;
  const y = (place: Place, size: number) =>
    place.top !== undefined ? place.top * h : h - (place.bottom ?? 0) * h - size;

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: p.background, pointerEvents: "none" }]}>
      <Canvas style={StyleSheet.absoluteFill}>
        {BLOBS.map((b, i) => (
          <Circle
            key={i}
            cx={x(b, b.size) + b.size / 2}
            cy={y(b, b.size) + b.size / 2}
            r={b.size / 2}
            color={p.blobs[i]}
            opacity={p.blobOpacity}
          >
            {/* Tailwind's blur-3xl, 64px, is a Gaussian sigma of 32. */}
            <BlurMask blur={32} style="normal" />
          </Circle>
        ))}
      </Canvas>
      {DOODLES.map((d, i) => (
        <Text
          key={i}
          style={{
            position: "absolute",
            left: x(d, d.size),
            top: y(d, d.size),
            fontSize: d.size,
            opacity: p.doodleOpacity,
          }}
        >
          {d.emoji}
        </Text>
      ))}
    </View>
  );
}
