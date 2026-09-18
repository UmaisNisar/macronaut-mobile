import { useCallback, useEffect, useState } from "react";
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
import { theme } from "@/lib/theme";
import {
  fetchDailyLogs,
  fetchFoodEntries,
  fetchGoalSnapshots,
  fetchProfile,
} from "@/lib/data/api";
import { addDays, longDayLabel, todayIso } from "@/lib/date";
import { computeTargets, round, scoreDay, STATUS_META } from "@/lib/nutrition";
import { weekBudget } from "@/lib/insights";
import type { DailyLog, FoodEntry, Macros, Profile, Targets } from "@/lib/schemas";

/**
 * Today, from the real account.
 *
 * The numbers are worked out on the device by the ported rules, from rows the
 * database hands over — the same split the website uses, where Postgres stores
 * and the app decides what the numbers mean. Nothing here is computed on a
 * server.
 *
 * It fetches on every focus for now. That is the thing the local database
 * replaces next: this screen should read from the phone and refresh behind
 * your back, not wait on the network to show you your breakfast.
 */

type Loaded = {
  profile: Profile;
  targets: Targets;
  entries: FoodEntry[];
  totals: Macros;
  score: number;
  status: keyof typeof STATUS_META;
  week: ReturnType<typeof weekBudget>;
};

const EMPTY: Macros = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0 };

function sum(entries: FoodEntry[]): Macros {
  return entries.reduce<Macros>(
    (a, e) => ({
      calories: a.calories + e.calories,
      protein: a.protein + e.protein,
      carbs: a.carbs + e.carbs,
      fat: a.fat + e.fat,
      fiber: a.fiber + e.fiber,
      sugar: a.sugar + e.sugar,
    }),
    EMPTY,
  );
}

/** The plan in force on a date — history keeps the targets it was judged by. */
function targetsFor(
  goals: { effectiveFrom: string; targets: Targets }[],
  profile: Profile,
  dateIso: string,
): Targets {
  let chosen: Targets | null = null;
  for (const g of goals) if (g.effectiveFrom <= dateIso) chosen = g.targets;
  if (chosen) return chosen;
  return computeTargets({
    age: profile.age,
    gender: profile.gender,
    heightCm: profile.heightCm,
    weightKg: profile.currentWeightKg,
    targetWeightKg: profile.targetWeightKg,
    weeklyLossKg: profile.weeklyLossKg,
    activityLevel: profile.activityLevel,
  });
}

export default function Today() {
  const { session, loading: authLoading, signOut } = useAuth();
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const today = todayIso();
    try {
      const [profile, goals, entries, days] = await Promise.all([
        fetchProfile(),
        fetchGoalSnapshots(),
        fetchFoodEntries(today, today),
        fetchDailyLogs(addDays(today, -13), today),
      ]);
      if (!profile) {
        setError("No profile yet — finish onboarding on the web app first.");
        return;
      }
      const targets = targetsFor(goals, profile, today);
      const totals = sum(entries);
      const { score, status } = scoreDay({
        totals,
        targets,
        entryCount: entries.length,
      });
      // Today's row may not exist yet; the week budget wants it either way.
      const withToday: DailyLog[] = [
        ...days.filter((d) => d.logDate !== today),
        {
          id: "today",
          userId: profile.id,
          logDate: today,
          targets,
          totals,
          entryCount: entries.length,
          score,
          status,
          coach: null,
          coachGeneratedAt: null,
          coachSignature: null,
        },
      ].sort((a, b) => a.logDate.localeCompare(b.logDate));

      setError(null);
      setData({
        profile,
        targets,
        entries,
        totals,
        score,
        status,
        week: weekBudget(withToday, today, targets.calories),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    if (session) void load();
  }, [session, load]);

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
    await load();
    setRefreshing(false);
  };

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

        {error ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>That did not load</Text>
            <Text style={styles.body}>{error}</Text>
          </View>
        ) : null}

        {!data && !error ? (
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
  card: { backgroundColor: theme.card, borderRadius: 24, padding: 18, gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: "700", color: theme.ink, marginBottom: 2 },
  big: { fontSize: 48, fontWeight: "800", color: theme.ink, textAlign: "center" },
  body: { fontSize: 13, color: theme.inkSoft, textAlign: "center" },
  status: { fontSize: 13, fontWeight: "700", color: theme.violet, textAlign: "center" },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  rowLabel: { fontSize: 14, color: theme.inkSoft, flexShrink: 1 },
  rowValue: { fontSize: 14, fontWeight: "700", color: theme.ink },
});
