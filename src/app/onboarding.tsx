import { useEffect, useMemo, useState } from "react";
import { Redirect, useRouter } from "expo-router";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { KeyForm } from "@/components/key-form";
import { Label, Magnet, PrimaryButton, SmallButton, Sticker } from "@/components/kit";
import { Momo, type Mood } from "@/components/momo";
import { ActivityPicker, Chips, numeric, PacePicker } from "@/components/plan-editor";
import { useAuth } from "@/lib/auth";
import { mix } from "@/lib/color";
import { confirmSignOut } from "@/lib/confirm";
import type { KeyStatus } from "@/lib/data/reader";
import { useLocal, useLocalData } from "@/lib/data/local-data";
import { readProfile } from "@/lib/db/local";
import { todayIso } from "@/lib/date";
import {
  achievableWeeklyLoss,
  clamp,
  cmToIn,
  computeJourney,
  computeTargets,
  formatWeight,
  inToCm,
  kgToLb,
  lbToKg,
  round,
} from "@/lib/nutrition";
import type { ActivityLevel, Gender, UnitSystem } from "@/lib/schemas";
import { FONT, useTheme } from "@/lib/theme";

/**
 * Getting set up — the website's OnboardingFlow, a step at a time: who you
 * are, where you start, where you are heading, how much you move, your own
 * Gemini key, and the plan that comes out. Any signed-in account without a
 * profile lands here: a new one, one made with Google, one just started over.
 */

type Draft = {
  displayName: string;
  age: string;
  gender: Gender;
  units: UnitSystem;
  heightCm: string;
  feet: string;
  inches: string;
  weight: string;
  target: string;
  weeklyLossKg: number;
  activityLevel: ActivityLevel;
};

type StepKey = "hello" | "body" | "goal" | "move" | "ai" | "plan";

const STEPS: { key: StepKey; emoji: string; title: string; blurb: string; mood: Mood }[] = [
  { key: "hello", emoji: "👋", title: "Hi! I'm Momo", blurb: "Tell me a little about you and I'll work out your numbers.", mood: "excited" },
  { key: "body", emoji: "📏", title: "Where are we starting?", blurb: "No judgement here — this is just the starting line.", mood: "curious" },
  { key: "goal", emoji: "🎯", title: "Where are we heading?", blurb: "Pick a pace you could actually keep up.", mood: "proud" },
  { key: "move", emoji: "🏃", title: "How much do you move?", blurb: "Roughly is fine. We adjust as your real data comes in.", mood: "idle" },
  {
    key: "ai",
    emoji: "🧠",
    title: "Switch on my AI",
    blurb: "I read your meals with Google's Gemini. Bring your own free key and the AI is all yours.",
    mood: "curious",
  },
  { key: "plan", emoji: "✨", title: "Here's your plan!", blurb: "Check it over, then let's go.", mood: "celebrating" },
];

export default function Onboarding() {
  const p = useTheme();
  const router = useRouter();
  const { session, loading, signOut } = useAuth();
  const { db, keyStatus, setUp } = useLocalData();
  const { value: profile } = useLocal(readProfile);

  const [steps, setSteps] = useState(STEPS);
  const [step, setStep] = useState(0);
  const [ai, setAi] = useState<KeyStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const meta = session?.user.user_metadata ?? {};
  const [draft, setDraft] = useState<Draft>(() => ({
    displayName: (meta.full_name as string | undefined) ?? (meta.name as string | undefined) ?? session?.user.email?.split("@")[0] ?? "",
    age: "30",
    gender: "male",
    units: "metric",
    heightCm: "175",
    feet: "5",
    inches: "9",
    weight: "95",
    target: "80",
    weeklyLossKg: 0.5,
    activityLevel: "light",
  }));

  // An account already running on the server's key has nothing to add, so
  // that step goes — but only before it is reached, never out from under you.
  useEffect(() => {
    let live = true;
    void keyStatus().then((s) => {
      if (!live || typeof s === "string") return;
      setAi(s);
      if (s.source === "server") setSteps((all) => all.filter((x) => x.key !== "ai"));
    });
    return () => {
      live = false;
    };
  }, [keyStatus]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setError(null);
    setDraft((d) => ({ ...d, [key]: value }));
  };

  // Canonical values, whatever unit is being typed in.
  const heightCm = draft.units === "metric" ? numeric(draft.heightCm) : inToCm(numeric(draft.feet) * 12 + numeric(draft.inches));
  const currentWeightKg = draft.units === "metric" ? numeric(draft.weight) : lbToKg(numeric(draft.weight));
  const targetWeightKg = draft.units === "metric" ? numeric(draft.target) : lbToKg(numeric(draft.target));
  const age = clamp(Math.round(numeric(draft.age)), 13, 100);

  const plan = useMemo(() => {
    if (currentWeightKg < 30 || heightCm < 120) return null;
    const targets = computeTargets({
      age,
      gender: draft.gender,
      heightCm,
      weightKg: currentWeightKg,
      targetWeightKg: Math.min(targetWeightKg, currentWeightKg),
      weeklyLossKg: draft.weeklyLossKg,
      activityLevel: draft.activityLevel,
    });
    return {
      targets,
      journey: computeJourney({
        startKg: currentWeightKg,
        currentKg: currentWeightKg,
        targetKg: Math.min(targetWeightKg, currentWeightKg),
        weeklyLossKg: achievableWeeklyLoss(targets) || draft.weeklyLossKg,
        fromIsoDate: todayIso(),
      }),
    };
  }, [age, currentWeightKg, draft.activityLevel, draft.gender, draft.weeklyLossKg, heightCm, targetWeightKg]);

  if (loading) return <SafeAreaView style={styles.screen} />;
  if (!session) return <Redirect href="/sign-in" />;
  // Set up already (on the website, or a moment ago): nothing to do here.
  if (profile) return <Redirect href="/" />;

  const current = steps[Math.min(step, steps.length - 1)];
  const typedAge = Math.round(numeric(draft.age));

  const stepError = (() => {
    if (current.key === "hello" && (typedAge < 13 || typedAge > 100)) return "Pop in an age between 13 and 100 🙏";
    if (current.key === "body") {
      if (heightCm < 120 || heightCm > 250) return "That height looks a bit off!";
      if (currentWeightKg < 30 || currentWeightKg > 400) return "That weight looks a bit off!";
    }
    if (current.key === "goal") {
      if (targetWeightKg < 30) return "Give me a target weight 🎯";
      if (targetWeightKg > currentWeightKg) return "Macronaut is built for fat loss — aim at or below where you are now.";
    }
    return null;
  })();

  function go(next: number) {
    if (next > step && stepError) {
      setError(stepError);
      return;
    }
    setError(null);
    setStep(clamp(next, 0, steps.length - 1));
  }

  function switchUnits(next: UnitSystem) {
    if (next === draft.units) return;
    const totalIn = cmToIn(heightCm);
    const show = (kg: number) => String(round(next === "metric" ? kg : kgToLb(kg), 1));
    setDraft((d) => ({
      ...d,
      units: next,
      weight: show(currentWeightKg),
      target: show(targetWeightKg),
      heightCm: String(round(heightCm, 1)),
      feet: String(Math.floor(totalIn / 12)),
      inches: String(Math.round(totalIn % 12)),
    }));
  }

  async function launch() {
    setPending(true);
    setError(null);
    const problem = await setUp({
      displayName: draft.displayName.trim() || undefined,
      age,
      gender: draft.gender,
      heightCm: round(heightCm, 1),
      currentWeightKg: round(currentWeightKg, 1),
      targetWeightKg: round(Math.min(targetWeightKg, currentWeightKg), 1),
      weeklyLossKg: draft.weeklyLossKg,
      activityLevel: draft.activityLevel,
      units: draft.units,
    });
    setPending(false);
    if (problem) setError(problem);
    else router.replace("/");
  }

  const unit = draft.units === "metric" ? "kg" : "lb";
  const field = [styles.field, { backgroundColor: p.muted, color: p.ink }];
  const skippable = current.key === "ai" && ai?.source !== "own";
  const last = step >= steps.length - 1;

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.dots}>
            {steps.map((s, i) => (
              <Pressable
                key={s.key}
                onPress={() => go(i)}
                disabled={i > step}
                accessibilityRole="button"
                accessibilityLabel={s.title}
                accessibilityState={{ selected: i === step, disabled: i > step }}
                style={[
                  styles.dot,
                  i === step
                    ? { width: 32, backgroundColor: p.violet }
                    : { backgroundColor: mix(p.violet, i < step ? 60 : 22, p.background) },
                ]}
              />
            ))}
          </View>

          <Sticker tint="violet">
            <View style={styles.head}>
              <Momo key={current.mood} mood={current.mood} size={78} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.title, { color: p.ink }]}>
                  {current.title} {current.emoji}
                </Text>
                <Text style={[styles.blurb, { color: p.inkSoft }]}>{current.blurb}</Text>
              </View>
            </View>

            <View style={[styles.well, { backgroundColor: p.inset }]}>
              {current.key === "hello" ? (
                <View style={{ gap: 16 }}>
                  <Field label="What should I call you?" optional>
                    <TextInput
                      value={draft.displayName}
                      onChangeText={(v) => set("displayName", v)}
                      placeholder="your name"
                      placeholderTextColor={mix(p.inkSoft, 60, p.muted)}
                      maxLength={60}
                      accessibilityLabel="Name"
                      style={field}
                    />
                  </Field>
                  <Field label="How old are you?">
                    <TextInput value={draft.age} onChangeText={(v) => set("age", v)} keyboardType="number-pad" accessibilityLabel="Age" style={[field, styles.short]} />
                  </Field>
                  <Field label="For the energy maths">
                    <Chips
                      options={[
                        { value: "male", label: "Male" },
                        { value: "female", label: "Female" },
                        { value: "other", label: "Rather not say" },
                      ]}
                      value={draft.gender}
                      onChange={(v) => set("gender", v as Gender)}
                    />
                    <Text style={[styles.note, { color: p.inkSoft }]}>
                      The BMR formula uses different constants per sex. “Rather not say” averages the two.
                    </Text>
                  </Field>
                </View>
              ) : null}

              {current.key === "body" ? (
                <View style={{ gap: 16 }}>
                  <Field label="Units">
                    <Chips
                      options={[
                        { value: "metric", label: "kg / cm" },
                        { value: "imperial", label: "lb / ft" },
                      ]}
                      value={draft.units}
                      onChange={(v) => switchUnits(v as UnitSystem)}
                    />
                  </Field>
                  <Field label="How tall are you?">
                    {draft.units === "metric" ? (
                      <Suffixed suffix="cm">
                        <TextInput value={draft.heightCm} onChangeText={(v) => set("heightCm", v)} keyboardType="decimal-pad" accessibilityLabel="Height" style={[field, styles.short]} />
                      </Suffixed>
                    ) : (
                      <View style={styles.inline}>
                        <Suffixed suffix="ft">
                          <TextInput value={draft.feet} onChangeText={(v) => set("feet", v)} keyboardType="number-pad" accessibilityLabel="Feet" style={[field, styles.tiny]} />
                        </Suffixed>
                        <Suffixed suffix="in">
                          <TextInput value={draft.inches} onChangeText={(v) => set("inches", v)} keyboardType="number-pad" accessibilityLabel="Inches" style={[field, styles.tiny]} />
                        </Suffixed>
                      </View>
                    )}
                  </Field>
                  <Field label="And right now you weigh…">
                    <Suffixed suffix={unit}>
                      <TextInput value={draft.weight} onChangeText={(v) => set("weight", v)} keyboardType="decimal-pad" accessibilityLabel="Current weight" style={[field, styles.big]} />
                    </Suffixed>
                    <Text style={[styles.note, { color: p.inkSoft }]}>This becomes your starting line — everything later is measured from here.</Text>
                  </Field>
                </View>
              ) : null}

              {current.key === "goal" ? (
                <View style={{ gap: 20 }}>
                  <Field label="Goal weight">
                    <Suffixed suffix={unit}>
                      <TextInput value={draft.target} onChangeText={(v) => set("target", v)} keyboardType="decimal-pad" accessibilityLabel="Goal weight" style={[field, styles.big]} />
                    </Suffixed>
                  </Field>
                  <Field label="How fast?">
                    <PacePicker filled units={draft.units} value={draft.weeklyLossKg} onChange={(kg) => set("weeklyLossKg", kg)} />
                    {draft.weeklyLossKg >= 1 ? (
                      <Text style={[styles.callout, { backgroundColor: p.sunSoft, color: p.sunText }]}>
                        A kilo a week is a lot! It works for some people early on, but it’s harder to keep up. You can change this any
                        time.
                      </Text>
                    ) : null}
                  </Field>
                  {currentWeightKg > 0 && targetWeightKg > 0 && targetWeightKg <= currentWeightKg ? (
                    <View style={[styles.distance, { backgroundColor: p.mintSoft }]}>
                      <Label>Distance to cover</Label>
                      <Text style={[styles.distanceValue, { color: p.mint }]}>{formatWeight(currentWeightKg - targetWeightKg, draft.units)}</Text>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {current.key === "move" ? <ActivityPicker filled value={draft.activityLevel} onChange={(v) => set("activityLevel", v)} /> : null}

              {current.key === "ai" ? (
                <View style={{ gap: 16 }}>
                  <KeyForm onChange={setAi} />
                  {ai?.source !== "own" ? (
                    <Text style={[styles.callout, { backgroundColor: p.sunSoft, color: p.sunText, marginTop: 0 }]}>
                      You can skip this. Without a key I guess from a built-in food table — rougher numbers, and no photo logging. Add
                      one any time from the You tab.
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {current.key === "plan" && plan ? (
                <View style={{ gap: 12 }}>
                  <View style={[styles.energy, { backgroundColor: p.peachSoft }]}>
                    <Label>Your daily energy</Label>
                    <Text style={[styles.energyValue, { color: p.peach }]}>{plan.targets.calories.toLocaleString()}</Text>
                    <Text style={[styles.energyUnit, { color: p.inkSoft }]}>kcal a day</Text>
                  </View>
                  <View style={styles.tiles}>
                    <Magnet label="Protein" emoji="💪" value={`${plan.targets.protein}g`} color={p.mint} />
                    <Magnet label="Carbs" emoji="⚡" value={`${plan.targets.carbs}g`} color={p.sky} />
                    <Magnet label="Fat" emoji="🥑" value={`${plan.targets.fat}g`} color={p.sun} />
                    <Magnet label="Fiber" emoji="🌱" value={`${plan.targets.fiber}g`} color={p.leaf} />
                  </View>
                  <View style={styles.tiles}>
                    <Magnet label="BMR" value={plan.targets.bmr.toLocaleString()} hint="at rest" style={styles.third} />
                    <Magnet label="Burn" value={plan.targets.tdee.toLocaleString()} hint="with moving" style={styles.third} />
                    <Magnet
                      label="Journey"
                      value={plan.journey.weeksLeft ? `${Math.ceil(plan.journey.weeksLeft)} wks` : "—"}
                      hint={formatWeight(plan.journey.remainingKg, draft.units)}
                      style={styles.third}
                    />
                  </View>
                  {plan.targets.deficitClamped ? (
                    <Text style={[styles.callout, { backgroundColor: p.sunSoft, color: p.sunText, marginTop: 0 }]}>
                      That pace would push you below a sensible floor, so I nudged the target up to{" "}
                      {plan.targets.calories.toLocaleString()} kcal — about {achievableWeeklyLoss(plan.targets)} kg a week instead.
                    </Text>
                  ) : null}
                  <Text style={[styles.note, { color: p.inkSoft, marginTop: 0 }]}>
                    These are estimates from population formulas, not medical advice. Real bodies vary! I’ll learn far more from your
                    actual weight trend than from any equation.
                  </Text>
                </View>
              ) : null}
            </View>

            {error ? <Text style={[styles.error, { color: p.destructive }]}>{error}</Text> : null}

            <View style={styles.nav}>
              <Pressable
                onPress={() => go(step - 1)}
                disabled={step === 0 || pending}
                accessibilityRole="button"
                style={[styles.back, { opacity: step === 0 ? 0.4 : 1 }]}
              >
                <Text style={[styles.backText, { color: p.inkSoft }]}>← Back</Text>
              </Pressable>
              <View style={{ flex: 1, maxWidth: 220 }}>
                {last ? (
                  <PrimaryButton label="🚀 Let’s go!" onPress={() => void launch()} busy={pending} disabled={!db} />
                ) : skippable ? (
                  <SmallButton label="Skip for now →" onPress={() => go(step + 1)} />
                ) : (
                  <PrimaryButton label="Next →" onPress={() => go(step + 1)} />
                )}
              </View>
            </View>
          </Sticker>

          <Pressable onPress={() => confirmSignOut(null, signOut)} accessibilityRole="button" style={styles.leave}>
            <Text style={[styles.leaveText, { color: p.inkSoft }]}>
              Not {session.user.email ?? "you"}? <Text style={{ color: p.violet, fontFamily: FONT.bodyBold }}>Sign out</Text>
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Field({ label, optional, children }: { label: string; optional?: boolean; children: React.ReactNode }) {
  const p = useTheme();
  return (
    <View>
      <Text style={[styles.label, { color: p.ink }]}>
        {label}
        {optional ? <Text style={[styles.optional, { color: p.inkSoft }]}>  optional</Text> : null}
      </Text>
      {children}
    </View>
  );
}

function Suffixed({ suffix, children }: { suffix: string; children: React.ReactNode }) {
  const p = useTheme();
  return (
    <View style={styles.inline}>
      {children}
      <Text style={[styles.suffix, { color: p.inkSoft }]}>{suffix}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "transparent" },
  content: { paddingHorizontal: 16, paddingVertical: 24, gap: 16 },
  dots: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  head: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 16 },
  title: { fontFamily: FONT.display, fontSize: 22, lineHeight: 26 },
  blurb: { fontFamily: FONT.bodySemi, fontSize: 14, lineHeight: 20, marginTop: 4 },
  well: { borderRadius: 28, padding: 16 },
  label: { fontFamily: FONT.bodyBold, fontSize: 14, marginBottom: 8 },
  optional: { fontFamily: FONT.bodySemi, fontSize: 12 },
  field: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, fontFamily: FONT.bodySemi, fontSize: 16 },
  short: { width: 128 },
  tiny: { width: 72 },
  big: { width: 144, height: 56, fontFamily: FONT.display, fontSize: 24 },
  inline: { flexDirection: "row", alignItems: "center", gap: 8 },
  suffix: { fontFamily: FONT.bodyBold, fontSize: 14 },
  note: { fontFamily: FONT.bodySemi, fontSize: 12, lineHeight: 17, marginTop: 8 },
  callout: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, fontFamily: FONT.bodyBold, fontSize: 12, lineHeight: 17, marginTop: 12, overflow: "hidden" },
  distance: { borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12, alignItems: "center" },
  distanceValue: { fontFamily: FONT.display, fontSize: 24, marginTop: 2 },
  energy: { borderRadius: 24, paddingHorizontal: 20, paddingVertical: 16, alignItems: "center" },
  energyValue: { fontFamily: FONT.display, fontSize: 36, lineHeight: 42 },
  energyUnit: { fontFamily: FONT.bodyBold, fontSize: 12 },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  third: { flexBasis: "28%" },
  error: { fontFamily: FONT.bodyBold, fontSize: 13, marginTop: 12 },
  nav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 20 },
  back: { paddingVertical: 12, paddingHorizontal: 4 },
  backText: { fontFamily: FONT.bodyBold, fontSize: 15 },
  leave: { alignItems: "center", paddingVertical: 8 },
  leaveText: { fontFamily: FONT.bodySemi, fontSize: 13 },
});
