import { useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, type TextStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import {
  Canvas,
  Group,
  LinearGradient,
  Oval,
  Path,
  RadialGradient,
  vec,
} from "@shopify/react-native-skia";

import { kf, useLoop, useStill } from "@/lib/motion";
import { svgPath } from "@/lib/skia";
import { FONT, useTheme } from "@/lib/theme";

/**
 * Momo, the app's companion: the website's SVG, redrawn in Skia.
 *
 * Every shape, colour and keyframe below is copied from the website's
 * `momo.tsx`, so this is the same creature rather than a lookalike. The body
 * bob, sprout sway and arm waves run on the UI thread through Reanimated; the
 * blink, glance and the occasional unprompted hop are timers, as on the site,
 * because an irregular rhythm is what makes it read as alive.
 *
 * Mood drives the eyes, the mouth, the body motion and the little props
 * around it. Screens say how it feels and Momo does the acting.
 */

export type Mood =
  | "idle"
  | "curious"
  | "thinking"
  | "excited"
  | "celebrating"
  | "caring"
  | "proud"
  | "sleepy";

const BODY =
  "M60 24 C85 24 101 43 101 66 C101 91 83 106 60 106 C37 106 19 91 19 66 C19 43 35 24 60 24 Z";
const STEM = "M60 26 C59 19 59 15 60 11";
const INK = "#372B52";

const MOTION: Record<Mood, { y: number[]; rotate: number[]; scale: number[]; seconds: number }> = {
  idle: { y: [0, -5, 0], rotate: [-1, 1, -1], scale: [1, 1, 1], seconds: 4 },
  curious: { y: [0, -3, 0], rotate: [-4, -6, -4], scale: [1, 1, 1], seconds: 3 },
  thinking: { y: [0, -2, 0], rotate: [-5, 5, -5], scale: [1, 1, 1], seconds: 1.8 },
  excited: { y: [0, -12, 0], rotate: [0, 0, 0], scale: [1, 1.04, 1], seconds: 0.7 },
  celebrating: { y: [0, -18, 0], rotate: [0, 12, -12], scale: [1, 1.06, 1], seconds: 1.1 },
  caring: { y: [0, -4, 0], rotate: [2, -2, 2], scale: [1, 1, 1], seconds: 4.5 },
  proud: { y: [0, -6, 0], rotate: [0, 0, 0], scale: [1, 1.03, 1], seconds: 2.4 },
  sleepy: { y: [0, -2, 0], rotate: [0, 0, 0], scale: [1, 1, 1], seconds: 5.5 },
};

const MOUTH: Record<Mood, { d: string; fill?: boolean; width: number; opacity?: number }> = {
  excited: { d: "M50 82 Q60 95 70 82 Q60 88 50 82 Z", fill: true, width: 2 },
  celebrating: { d: "M50 82 Q60 95 70 82 Q60 88 50 82 Z", fill: true, width: 2 },
  // Drawn as an oval below; listed so every mood has an entry.
  curious: { d: "", width: 0 },
  thinking: { d: "M52 85 Q58 81 66 85", width: 3 },
  sleepy: { d: "M54 85 Q60 89 66 85", width: 2.6, opacity: 0.7 },
  caring: { d: "M51 82 Q60 91 69 82", width: 3.2 },
  proud: { d: "M51 82 Q60 91 69 82", width: 3.2 },
  idle: { d: "M51 82 Q60 91 69 82", width: 3.2 },
};

const rad = (deg: number) => {
  "worklet";
  return (deg * Math.PI) / 180;
};

/** Momo draws a little outside its box — hops and sprouts — so the canvas has a margin. */
const PAD = 22;

export function Momo({
  mood = "idle",
  size = 120,
  bare,
  shadow = true,
  interactive = true,
}: {
  mood?: Mood;
  size?: number;
  /** Hides the floating props (magnifier, sparkles, hearts). */
  bare?: boolean;
  shadow?: boolean;
  /** Poking Momo makes it squish and grin. */
  interactive?: boolean;
}) {
  const p = useTheme();
  const still = useStill();
  const k = size / 120;

  const [blink, setBlink] = useState(false);
  const [glance, setGlance] = useState(0);
  const [poked, setPoked] = useState(false);
  const [spark, setSpark] = useState(false);

  // Blink on a loose, irregular rhythm — a fixed interval reads as mechanical.
  useEffect(() => {
    if (still) return;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        setBlink(true);
        setTimeout(() => setBlink(false), 130);
        schedule();
      }, 2200 + Math.random() * 3600);
    };
    schedule();
    return () => clearTimeout(timer);
  }, [still]);

  useEffect(() => {
    if (still || mood === "sleepy") return;
    const id = setInterval(() => setGlance(Math.round((Math.random() - 0.5) * 4)), 2600);
    return () => clearInterval(id);
  }, [still, mood]);

  // Every so often Momo does something small and unprompted.
  useEffect(() => {
    if (still) return;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        setSpark(true);
        setTimeout(() => setSpark(false), 900);
        schedule();
      }, 9000 + Math.random() * 8000);
    };
    schedule();
    return () => clearTimeout(timer);
  }, [still]);

  // The whole-creature squish, for a poke or a spark.
  const squish = useSharedValue(1);
  const tip = useSharedValue(0);
  useEffect(() => {
    if (poked) {
      squish.value = withSequence(
        withTiming(0.84, { duration: 140 }),
        withTiming(1.14, { duration: 180 }),
        withTiming(1, { duration: 230 }),
      );
      tip.value = withSequence(
        withTiming(-10, { duration: 140 }),
        withTiming(9, { duration: 180 }),
        withTiming(0, { duration: 230 }),
      );
      const t = setTimeout(() => setPoked(false), 560);
      return () => clearTimeout(t);
    }
    if (spark) {
      squish.value = withSequence(withTiming(1.06, { duration: 450 }), withTiming(1, { duration: 450 }));
      tip.value = withSequence(
        withTiming(5, { duration: 300 }),
        withTiming(-5, { duration: 300 }),
        withTiming(0, { duration: 300 }),
      );
    }
  }, [poked, spark, squish, tip]);
  const hostStyle = useAnimatedStyle(() => ({
    transform: [{ scale: squish.value }, { rotate: `${tip.value}deg` }],
  }));

  const m = MOTION[mood];
  const body = useLoop(m.seconds, !still);
  const sway = useLoop(3, !still);
  const wave = useLoop(0.7, !still && (mood === "celebrating" || mood === "excited" || mood === "caring"));

  const bodyTransform = useDerivedValue(() => [
    { translateY: kf(m.y, body.value) },
    { rotate: rad(kf(m.rotate, body.value)) },
    { scale: kf(m.scale, body.value) },
  ]);
  const shadowRx = useDerivedValue(() => (still ? 30 : kf([30, 25, 30], body.value)));
  const shadowX = useDerivedValue(() => 60 - shadowRx.value);
  const shadowW = useDerivedValue(() => shadowRx.value * 2);
  const leafTransform = useDerivedValue(() => [{ rotate: rad(kf([-18, -8, -18], sway.value)) }]);

  const waving = mood === "celebrating" || mood === "excited";
  const leftArm = useDerivedValue(() =>
    waving
      ? [{ translateY: kf([0, -8, 0], wave.value) }, { rotate: rad(kf([0, -35, 0], wave.value)) }]
      : mood === "caring"
        ? [{ rotate: rad(kf([0, -12, 0], wave.value)) }]
        : [{ rotate: 0 }],
  );
  const rightArm = useDerivedValue(() =>
    waving
      ? [{ translateY: kf([0, -8, 0], wave.value) }, { rotate: rad(kf([0, 35, 0], wave.value)) }]
      : [{ rotate: 0 }],
  );

  const excitedFace = poked || spark;
  const eyeOpen = mood === "sleepy" && !excitedFace ? 0.28 : blink ? 0.08 : 1;
  const eyeWide = mood === "curious" || mood === "excited" || excitedFace ? 1.16 : 1;
  const lookX = mood === "curious" ? 1.5 : mood === "thinking" ? -2.5 : glance;
  const lookY = mood === "curious" ? -1.5 : mood === "thinking" ? -2 : 0;
  const mouth = MOUTH[excitedFace ? "excited" : mood];
  const [b1, b2, b3] = p.momoBody;

  const canvas = (120 + PAD * 2) * k;

  const drawing = (
    <Canvas
      style={{ position: "absolute", left: -PAD * k, top: -PAD * k, width: canvas, height: canvas }}
    >
      <Group transform={[{ scale: k }, { translateX: PAD }, { translateY: PAD }]}>
        {shadow ? (
          <Oval
            x={shadowX}
            y={106}
            width={shadowW}
            height={12}
            color={p.momoShadow}
            opacity={p.momoShadowOpacity}
          />
        ) : null}

        <Group transform={bodyTransform} origin={vec(60, 100)}>
          {/* sprout */}
          <Path path={svgPath(STEM)} style="stroke" strokeWidth={3.4} strokeCap="round" color="#7FC85C" />
          <Group transform={leafTransform} origin={vec(60, 12)}>
            <Oval x={59} y={5.5} width={18} height={11} color="#93D959" />
          </Group>
          <Group transform={[{ rotate: rad(16) }]} origin={vec(52, 14)}>
            <Oval x={45.5} y={10} width={13} height={8} color="#AEE47C" />
          </Group>

          {/* body, and the light on it */}
          <Path path={svgPath(BODY)}>
            <LinearGradient start={vec(0, 24)} end={vec(0, 106)} colors={[b1, b2, b3]} positions={[0, 0.55, 1]} />
          </Path>
          <Path path={svgPath(BODY)}>
            <RadialGradient
              c={vec(19 + 0.35 * 82, 24 + 0.26 * 82)}
              r={0.45 * 82}
              colors={[`rgba(255,255,255,${p.momoShine})`, "rgba(255,255,255,0)"]}
            />
          </Path>

          {/* arms */}
          <Group transform={leftArm} origin={vec(24, 74)}>
            <Oval x={3.5} y={67} width={19} height={14} color={b2} />
          </Group>
          <Group transform={rightArm} origin={vec(96, 74)}>
            <Oval x={97.5} y={67} width={19} height={14} color={b2} />
          </Group>

          {/* cheeks */}
          <Oval x={27} y={73} width={14} height={10} color="#FF9A5C" opacity={0.32} />
          <Oval x={79} y={73} width={14} height={10} color="#FF9A5C" opacity={0.32} />

          {/* eyes */}
          <Group transform={[{ translateX: lookX }, { translateY: lookY }]}>
            {[45, 75].map((cx) => {
              const rx = 7 * eyeWide;
              const ry = 9 * eyeOpen;
              return (
                <Group key={cx}>
                  <Oval x={cx - rx} y={64 - ry} width={rx * 2} height={ry * 2} color={INK} />
                  {eyeOpen > 0.5 ? (
                    <>
                      <Oval x={cx + 2.4 - 2.6} y={60.5 - 2.6} width={5.2} height={5.2} color="#fff" />
                      <Oval x={cx - 2.2 - 1.2} y={67 - 1.2} width={2.4} height={2.4} color="#fff" opacity={0.7} />
                    </>
                  ) : null}
                  {mood === "celebrating" || mood === "proud" ? (
                    <Path
                      path={svgPath(`M${cx - 8} 65 Q${cx} 56 ${cx + 8} 65`)}
                      style="stroke"
                      strokeWidth={3.2}
                      strokeCap="round"
                      color={INK}
                    />
                  ) : null}
                </Group>
              );
            })}
          </Group>

          {/* mouth */}
          {mood === "curious" && !excitedFace ? (
            <Oval x={55.5} y={79.5} width={9} height={11} color={INK} />
          ) : null}
          {mouth.fill ? <Path path={svgPath(mouth.d)} color={INK} /> : null}
          {mouth.width > 0 ? (
            <Path
              path={svgPath(mouth.d)}
              style="stroke"
              strokeWidth={mouth.width}
              strokeCap="round"
              strokeJoin="round"
              color={INK}
              opacity={mouth.opacity ?? 1}
            />
          ) : null}
        </Group>
      </Group>
    </Canvas>
  );

  return (
    <Pressable
      onPressIn={interactive ? () => setPoked(true) : undefined}
      disabled={!interactive}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      <Animated.View style={[{ width: size, height: size }, hostStyle]}>
        {drawing}
        {bare ? null : <MoodProps mood={mood} k={k} still={still} violet={p.violet} inkSoft={p.inkSoft} />}
      </Animated.View>
    </Pressable>
  );
}

/** A floating extra: an emoji or glyph on its own keyframe loop. */
function Floater({
  children,
  left,
  top,
  fontSize,
  style,
  still,
  seconds,
  delay = 0,
  y,
  rotate,
  scale,
  opacity,
}: {
  children: ReactNode;
  left: number;
  top: number;
  fontSize: number;
  style?: TextStyle;
  still: boolean;
  seconds: number;
  delay?: number;
  y?: number[];
  rotate?: number[];
  scale?: number[];
  opacity?: number[];
}) {
  const loop = useLoop(seconds, !still, delay);
  const animated = useAnimatedStyle(() => ({
    opacity: still || !opacity ? 1 : kf(opacity, loop.value),
    transform: [
      { translateY: still || !y ? 0 : kf(y, loop.value) },
      { rotate: `${still || !rotate ? 0 : kf(rotate, loop.value)}deg` },
      { scale: still || !scale ? 1 : kf(scale, loop.value) },
    ],
  }));
  return (
    <Animated.Text style={[styles.floater, { left, top, fontSize, lineHeight: fontSize * 1.2 }, style, animated]}>
      {children}
    </Animated.Text>
  );
}

/** The little extras that sell the mood. */
function MoodProps({
  mood,
  k,
  still,
  violet,
  inkSoft,
}: {
  mood: Mood;
  k: number;
  still: boolean;
  violet: string;
  inkSoft: string;
}) {
  const s = (n: number) => n * k;
  const glyph: TextStyle = { color: violet, fontFamily: FONT.bodyHeavy };

  switch (mood) {
    case "thinking":
      return (
        <>
          <Floater left={s(94)} top={s(6)} fontSize={s(26)} still={still} seconds={2} rotate={[-12, 12, -12]} y={[0, -4, 0]}>
            🔍
          </Floater>
          {["·", "· ·", "· · ·"].map((dot, i) => (
            <Floater
              key={dot}
              left={s(4)}
              top={s(2 + i * 12)}
              fontSize={s(15)}
              style={glyph}
              still={still}
              seconds={1.4}
              delay={i * 0.25}
              opacity={[0.2, 1, 0.2]}
            >
              {dot}
            </Floater>
          ))}
        </>
      );
    case "celebrating":
      return (
        <>
          {["🎉", "✨", "⭐"].map((e, i) => (
            <Floater
              key={e}
              left={s([-6, 96, 44][i])}
              top={s([14, 6, -12][i])}
              fontSize={s(22)}
              still={still}
              seconds={1.2}
              delay={i * 0.18}
              y={[0, -12, 0]}
              rotate={[0, 18, 0]}
              scale={[0.9, 1.2, 0.9]}
            >
              {e}
            </Floater>
          ))}
        </>
      );
    case "caring":
      return (
        <Floater left={s(92)} top={s(12)} fontSize={s(20)} still={still} seconds={2.6} y={[0, -10, 0]} opacity={[0.5, 1, 0.5]}>
          💜
        </Floater>
      );
    case "curious":
      return (
        <Floater left={s(96)} top={s(8)} fontSize={s(24)} style={glyph} still={still} seconds={1.6} rotate={[-8, 8, -8]} scale={[1, 1.15, 1]}>
          ?
        </Floater>
      );
    case "sleepy":
      return (
        <Floater left={s(94)} top={s(10)} fontSize={s(18)} style={{ color: inkSoft }} still={still} seconds={3} y={[0, -10, 0]} opacity={[0, 1, 0]}>
          z
        </Floater>
      );
    default:
      return null;
  }
}

const styles = StyleSheet.create({
  floater: { position: "absolute" },
});
