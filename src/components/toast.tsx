import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, FadeOutDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { DOCK_CLEARANCE } from "@/components/dock";
import { tap } from "@/lib/haptics";
import { FONT, useTheme } from "@/lib/theme";

/**
 * The website's toasts (sonner), for the few moments that need one: what
 * just happened, and — above all — a way to take it back. Deleting and
 * one-tap logging stay one tap because a mistake costs one more, not four.
 *
 * One at a time: a new one replaces the last. It sits above the dock, never
 * over it, and leaves on its own.
 */

type Toast = { id: number; text: string; action?: { label: string; onPress: () => void } };

type ToastApi = { show: (text: string, action?: Toast["action"]) => void };

const Ctx = createContext<ToastApi | null>(null);

/** How long the offer to undo stands — the website's WINDOW_MS. */
const WINDOW_MS = 9000;
const PLAIN_MS = 3500;

export function ToastProvider({ children }: { children: ReactNode }) {
  const p = useTheme();
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);

  const show = useCallback<ToastApi["show"]>((text, action) => {
    if (timer.current) clearTimeout(timer.current);
    const id = ++seq.current;
    setToast({ id, text, action });
    timer.current = setTimeout(() => setToast((t) => (t?.id === id ? null : t)), action ? WINDOW_MS : PLAIN_MS);
  }, []);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return (
    <Ctx.Provider value={{ show }}>
      {children}
      {toast ? (
        <Animated.View
          key={toast.id}
          entering={FadeInDown.duration(220)}
          exiting={FadeOutDown.duration(180)}
          style={[styles.wrap, { bottom: insets.bottom + DOCK_CLEARANCE - 8 }]}
          accessibilityLiveRegion="polite"
        >
          <View style={[styles.toast, { backgroundColor: p.dark ? p.muted : "#2a2340", boxShadow: "0px 8px 24px rgba(20, 12, 50, 0.28)" }]}>
            <Text style={[styles.text, { color: p.dark ? p.ink : "#fff" }]} numberOfLines={2}>
              {toast.text}
            </Text>
            {toast.action ? (
              <Pressable
                onPress={() => {
                  tap();
                  toast.action?.onPress();
                  setToast(null);
                }}
                accessibilityRole="button"
                hitSlop={8}
                style={({ pressed }) => [styles.action, { opacity: pressed ? 0.6 : 1 }]}
              >
                <Text style={[styles.actionText, { color: p.dark ? p.violet : "#b9a8ff" }]}>{toast.action.label}</Text>
              </Pressable>
            ) : null}
          </View>
        </Animated.View>
      ) : null}
    </Ctx.Provider>
  );
}

export function useToast(): ToastApi {
  const value = useContext(Ctx);
  if (!value) throw new Error("useToast used outside ToastProvider");
  return value;
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 16, right: 16, alignItems: "center" },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    maxWidth: 440,
    width: "100%",
    borderRadius: 18,
    paddingLeft: 16,
    paddingRight: 8,
    paddingVertical: 8,
    minHeight: 48,
  },
  text: { flex: 1, fontFamily: FONT.bodySemi, fontSize: 14, lineHeight: 19 },
  action: { paddingHorizontal: 12, paddingVertical: 8 },
  actionText: { fontFamily: FONT.bodyBold, fontSize: 14 },
});
