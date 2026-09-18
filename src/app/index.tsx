import { useState } from "react";
import { Redirect } from "expo-router";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "@/lib/auth";
import { useLocal, useLocalData } from "@/lib/data/local-data";
import { theme } from "@/lib/theme";
import { longDayLabel, todayIso } from "@/lib/date";
import { round, STATUS_META } from "@/lib/nutrition";
import { loadToday } from "@/lib/today";

/**
 * Today, from the phone's own copy of the account.
 *
 * Nothing here waits on the network. The numbers come out of the local
 * database the moment the screen mounts, and a sync running behind it swaps
 * in newer ones when they arrive. With no signal the screen still shows the
 * day as the phone last knew it, and says so.
 */

export default function Today() {
  const { session, loading: authLoading, signOut } = useAuth();
  const { status, syncedAt, sync } = useLocalData();
  const { value: data, error } = useLocal((db) => loadToday(db, todayIso()));
  const [refreshing, setRefreshing] = useState(false);

  if (authLoading) {
    return (
      <SafeAreaView style={[styles.screen, styles.center]}>
        <ActivityIndicator color={theme.violet} />
      </SafeAreaView>
    );
  }
  if (!session) return <Redirect href="/sign-in" />;

  const onRefresh = async () => {
    setRefreshing(true);
    await sync();
    setRefreshing(false);
  };

  // Nothing on the phone and never synced: the first sync is the only way
  // there will be anything to show. Once it has run, an empty profile means
  // the account has not been set up.
  const neverSynced = syncedAt === null;
  const waiting = data === undefined || (data === null && neverSynced && status !== "offline");
  const notice =
    error ??
    (data === null && neverSynced && status === "offline"
      ? "Can’t reach Macronaut, and nothing is saved on this phone yet."
      : data === null && !neverSynced
        ? "No profile yet — finish onboarding on the web app first."
        : null);

  const eaten = data ? Math.round(data.totals.calories) : 0;
  const target = data?.targets.calories ?? 0;
  const left = Math.max(0, target - eaten);

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.violet} />
        }
      >
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.kicker}>{longDayLabel(todayIso())}</Text>
            <Text style={styles.title}>
              {data?.profile.displayName
                ? `Hey ${data.profile.displayName.split(" ")[0]}`
                : "Today"}
            </Text>
          </View>
          <Pressable onPress={signOut} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.link}>Sign out</Text>
          </Pressable>
        </View>

        {status === "offline" && data ? (
          <Text style={styles.offline}>
            Offline · showing this phone’s copy
            {syncedAt ? ` from ${stamp(syncedAt)}` : ""}
          </Text>
        ) : null}

        {notice ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Nothing to show yet</Text>
            <Text style={styles.body}>{notice}</Text>
          </View>
        ) : null}

        {waiting && !notice ? (
          <View style={[styles.card, styles.center, { height: 180 }]}>
            <ActivityIndicator color={theme.violet} />
          </View>
        ) : null}

        {data ? (
          <>
            <View style={styles.card}>
              <Text style={styles.kickerSoft}>Still got</Text>
              <Text style={styles.big}>{left.toLocaleString()}</Text>
              <Text style={styles.body}>
                kcal left · {eaten.toLocaleString()} of {target.toLocaleString()}
              </Text>
              <Text style={styles.status}>
                {STATUS_META[data.status].emoji} {STATUS_META[data.status].label} · score{" "}
                {data.score}
              </Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Macros</Text>
              <Row label="Protein" value={`${round(data.totals.protein)} / ${data.targets.protein} g`} />
              <Row label="Carbs" value={`${round(data.totals.carbs)} / ${data.targets.carbs} g`} />
              <Row label="Fat" value={`${round(data.totals.fat)} / ${data.targets.fat} g`} />
              <Row label="Fiber" value={`${round(data.totals.fiber)} / ${data.targets.fiber} g`} />
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                Today&rsquo;s plate · {data.entries.length}{" "}
                {data.entries.length === 1 ? "item" : "items"}
              </Text>
              {data.entries.length === 0 ? (
                <Text style={styles.body}>Nothing logged yet.</Text>
              ) : (
                data.entries.map((e) => (
                  <Row
                    key={e.id}
                    label={`${e.emoji} ${e.name}`}
                    value={`${Math.round(e.calories)} kcal`}
                  />
                ))
              )}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>This week</Text>
              <Row label="Eaten" value={`${data.week.eaten.toLocaleString()} kcal`} />
              <Row label="Left" value={`${data.week.remaining.toLocaleString()} kcal`} />
              <Row
                label={`A day for the next ${data.week.daysLeft}`}
                value={`${data.week.perDayLeft.toLocaleString()} kcal`}
              />
            </View>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

/** A sync time as the phone's clock reads it: "3:42 pm", or "Mon 3:42 pm". */
function stamp(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? time : `${d.toLocaleDateString([], { weekday: "short" })} ${time}`;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel} numberOfLines={1}>
        {label}
      </Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  center: { alignItems: "center", justifyContent: "center" },
  content: { padding: 20, gap: 14 },
  header: { flexDirection: "row", alignItems: "center", gap: 12 },
  kicker: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: theme.inkSoft,
  },
  kickerSoft: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: theme.inkSoft,
    textAlign: "center",
  },
  title: { fontSize: 26, fontWeight: "800", color: theme.ink },
  link: { color: theme.violet, fontWeight: "700", fontSize: 14 },
  offline: { fontSize: 12, color: theme.inkSoft, textAlign: "center" },
  card: { backgroundColor: theme.card, borderRadius: 24, padding: 18, gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: "700", color: theme.ink, marginBottom: 2 },
  big: { fontSize: 48, fontWeight: "800", color: theme.ink, textAlign: "center" },
  body: { fontSize: 13, color: theme.inkSoft, textAlign: "center" },
  status: { fontSize: 13, fontWeight: "700", color: theme.violet, textAlign: "center" },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  rowLabel: { fontSize: 14, color: theme.inkSoft, flexShrink: 1 },
  rowValue: { fontSize: 14, fontWeight: "700", color: theme.ink },
});
