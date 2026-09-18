import { useRef, useState, type ReactNode, type RefObject } from "react";
import { useScrollToTop } from "expo-router";
import { Platform, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { DOCK_CLEARANCE } from "@/components/dock";
import { Label } from "@/components/kit";
import { useLocalData } from "@/lib/data/local-data";
import { FONT, useTheme } from "@/lib/theme";

/**
 * A tab's page: the website's header (a small label over a big title), a
 * pull-to-refresh that syncs, the offline note, and room at the bottom so the
 * dock never sits over the last card.
 */
export function Screen({
  label,
  title,
  children,
  scrollRef,
}: {
  label: string;
  title: string;
  children: ReactNode;
  scrollRef?: RefObject<ScrollView | null>;
}) {
  const p = useTheme();
  const { status, syncedAt, sync } = useLocalData();
  const [refreshing, setRefreshing] = useState(false);
  // Tapping the tab you are already on goes back to the top, as the
  // website's dock does.
  const own = useRef<ScrollView>(null);
  const ref = scrollRef ?? own;
  useScrollToTop(ref);

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <ScrollView
        ref={ref}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        // A browser counts any scroll as a drag, even the one that brings a
        // focused field into view, and would drop the keyboard it just raised.
        keyboardDismissMode={Platform.OS === "web" ? "none" : "on-drag"}
        automaticallyAdjustKeyboardInsets
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await sync();
              setRefreshing(false);
            }}
            tintColor={p.violet}
          />
        }
      >
        <View>
          <Label>{label}</Label>
          <Text style={[styles.h1, { color: p.ink }]}>{title}</Text>
        </View>
        {status === "offline" ? (
          <Text style={[styles.offline, { color: p.inkSoft }]}>
            Offline · showing this phone&rsquo;s copy{syncedAt ? ` from ${stamp(syncedAt)}` : ""}
          </Text>
        ) : null}
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

/** When the phone last heard from the server: the time, and the weekday if not today. */
export function stamp(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? time : `${d.toLocaleDateString([], { weekday: "short" })} ${time}`;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "transparent" },
  content: { padding: 16, paddingBottom: DOCK_CLEARANCE + 24, gap: 16 },
  h1: { fontFamily: FONT.display, fontSize: 24, lineHeight: 29, letterSpacing: -0.36, marginTop: 2 },
  offline: { fontFamily: FONT.body, fontSize: 12, textAlign: "center" },
});
