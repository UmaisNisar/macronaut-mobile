import { useEffect } from "react";
import {
  cancelAnimation,
  Easing,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

/**
 * Motion's keyframe loops, on Reanimated.
 *
 * The website animates with lists like `y: [0, -5, 0]` repeated forever, each
 * step eased in and out. Here one shared value runs 0→1 on a loop, and `kf`
 * reads the keyframe list at that point — so every looping animation ported
 * from the site is one line of numbers copied across, not a re-invention.
 * All of it runs on the UI thread; nothing re-renders React per frame.
 */

/** Motion's "easeInOut": cubic-bezier(0.42, 0, 0.58, 1). */
const easeInOut = Easing.bezierFn(0.42, 0, 0.58, 1);

/** The value of a keyframe list at loop position `p` (0..1). */
export function kf(values: readonly number[], p: number): number {
  "worklet";
  const n = values.length;
  if (n === 1) return values[0];
  const x = Math.min(0.999999, Math.max(0, p)) * (n - 1);
  const i = Math.floor(x);
  const t = easeInOut(x - i);
  return values[i] + (values[i + 1] - values[i]) * t;
}

/**
 * A loop position that repeats every `seconds`, starting after `delay`.
 * Parked at 0 — the resting frame — when `running` is false.
 */
export function useLoop(seconds: number, running: boolean, delay = 0): SharedValue<number> {
  const p = useSharedValue(0);
  useEffect(() => {
    cancelAnimation(p);
    p.value = 0;
    if (!running) return;
    p.value = withDelay(
      delay * 1000,
      withRepeat(withTiming(1, { duration: seconds * 1000, easing: Easing.linear }), -1, false),
    );
    return () => cancelAnimation(p);
  }, [p, seconds, running, delay]);
  return p;
}

/** True when the phone asks for less motion; loops then rest. */
export function useStill(): boolean {
  return useReducedMotion();
}
