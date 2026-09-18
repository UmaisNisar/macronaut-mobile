import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { computeTargets, scoreDay, STATUS_META } from "@/lib/nutrition";
import { estimateFromText } from "@/lib/ai/estimator";
import { weekBudget } from "@/lib/insights";
import { todayIso, addDays } from "@/lib/date";
import type { DailyLog, Macros } from "@/lib/schemas";

/**
 * Proof the rules run on a phone.
 *
 * Every number here is produced by the ported logic — the same functions the
 * website uses, with the same tests behind them — rather than typed in. It is
 * scaffolding for the real screens, and it exists so that "the spine works"
 * is something you can see rather than something I claim.
 */

const PROFILE = {
  age: 31,
  gender: "male" as const,
  heightCm: 175,
  weightKg: 95.4,
  targetWeightKg: 82,
  weeklyLossKg: 0.5,
  activityLevel: "light" as const,
};

const MEAL = "chicken biryani with raita and a mango lassi";

export default function Spine() {
  const targets = computeTargets(PROFILE);
  const guess = estimateFromText(MEAL);

  const totals = guess.foods.reduce<Macros>(
    (sum, f) => ({
      calories: sum.calories + f.calories,
      protein: sum.protein + f.protein,
      carbs: sum.carbs + f.carbs,
      fat: sum.fat + f.fat,
      fiber: sum.fiber + f.fiber,
      sugar: sum.sugar + f.sugar,
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0 },
  );

  const today = todayIso();
  const { score, status } = scoreDay({
    totals,
    targets,
    entryCount: guess.foods.length,
  });

  // A week where only the last few days were logged, to exercise the budget.
  const days: DailyLog[] = [4, 3, 2, 1, 0].map((back) => ({
    id: `d-${back}`,
    userId: "spine",
    logDate: addDays(today, -back),
    targets,
    totals: back === 0 ? totals : { ...totals, calories: 1800 + back * 120 },
    entryCount: 3,
    score,
    status,
    coach: null,
    coachGeneratedAt: null,
    coachSignature: null,
  }));
  const week = weekBudget(days, today, targets.calories);

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.kicker}>Macronaut · native</Text>
        <Text style={styles.title}>The rules run here</Text>
        <Text style={styles.body}>
          Computed on this device by the ported logic, not hard-coded.
        </Text>

        <Section title="Your numbers">
          <Row label="Energy" value={`${targets.calories.toLocaleString()} kcal`} />
          <Row label="Protein" value={`${targets.protein} g`} />
          <Row label="Carbs" value={`${targets.carbs} g`} />
          <Row label="Fat" value={`${targets.fat} g`} />
          <Row label="Burn (TDEE)" value={`${targets.tdee.toLocaleString()} kcal`} />
        </Section>

        <Section title={`Offline estimate of "${MEAL}"`}>
          {guess.foods.map((food) => (
            <Row
              key={food.name}
              label={`${food.emoji} ${food.name}`}
              value={`${Math.round(food.calories)} kcal`}
            />
          ))}
          <Row label="Day score" value={`${score} · ${STATUS_META[status].label}`} />
        </Section>

        <Section title="This week">
          <Row label="Week target" value={`${week.weekTarget.toLocaleString()} kcal`} />
          <Row label="Eaten" value={`${week.eaten.toLocaleString()} kcal`} />
          <Row label="Left" value={`${week.remaining.toLocaleString()} kcal`} />
          <Row label="A day from here" value={`${week.perDayLeft.toLocaleString()} kcal`} />
        </Section>
      </ScrollView>
    </SafeAreaView>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F7F5FF" },
  content: { padding: 20, gap: 16 },
  kicker: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.4,
    textTransform: "uppercase",
    color: "#7B61FF",
  },
  title: { fontSize: 28, fontWeight: "800", color: "#211A3C" },
  body: { fontSize: 14, color: "#6B6489", marginBottom: 4 },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    padding: 18,
    gap: 10,
  },
  cardTitle: { fontSize: 15, fontWeight: "700", color: "#211A3C", marginBottom: 2 },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  rowLabel: { fontSize: 14, color: "#6B6489", flexShrink: 1 },
  rowValue: { fontSize: 14, fontWeight: "700", color: "#211A3C" },
});
