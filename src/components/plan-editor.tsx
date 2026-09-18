import { useMemo, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { Chevron, Label, Magnet, PrimaryButton, Squiggle } from "@/components/kit";
import { mix } from "@/lib/color";
import type { PlanChange } from "@/lib/db/local";
import { todayIso } from "@/lib/date";
import {
  ACTIVITY_COPY,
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
import { ACTIVITY_LEVELS, GENDERS, type ActivityLevel, type Gender, type Profile, type UnitSystem } from "@/lib/schemas";
import { FONT, useTheme } from "@/lib/theme";

/**
 * "Your plan" — the website's GoalEditor. The settings that never change sit
 * folded under "About you"; the two people revisit, current and target
 * weight, are always open; and the recalculated plan updates as you type.
 */

const RATES = [0.25, 0.5, 0.75, 1] as const;
export const numeric = (v: string) => {
  const n = Number.parseFloat(v.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};

export function PlanEditor({ profile, onSave }: { profile: Profile; onSave: (change: PlanChange) => Promise<string | null> }) {
  const p = useTheme();
  const [open, setOpen] = useState(false);
  const [units, setUnits] = useState<UnitSystem>(profile.units);
  const [displayName, setDisplayName] = useState(profile.displayName ?? "");
  const [age, setAge] = useState(String(profile.age));
  const [gender, setGender] = useState<Gender>(profile.gender);
  const [heightCm, setHeightCm] = useState(String(profile.heightCm));
  const [feet, setFeet] = useState(String(Math.floor(cmToIn(profile.heightCm) / 12)));
  const [inches, setInches] = useState(String(Math.round(cmToIn(profile.heightCm) % 12)));
  const show = (kg: number, u: UnitSystem) => String(round(u === "imperial" ? kgToLb(kg) : kg, 1));
  const [weight, setWeight] = useState(show(profile.currentWeightKg, profile.units));
  const [target, setTarget] = useState(show(profile.targetWeightKg, profile.units));
  const [weeklyLossKg, setWeeklyLossKg] = useState(profile.weeklyLossKg);
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>(profile.activityLevel);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ text: string; good: boolean } | null>(null);

  const resolvedHeightCm = units === "metric" ? numeric(heightCm) : inToCm(numeric(feet) * 12 + numeric(inches));
  const currentWeightKg = units === "metric" ? numeric(weight) : lbToKg(numeric(weight));
  const targetWeightKg = units === "metric" ? numeric(target) : lbToKg(numeric(target));

  const plan = useMemo(() => {
    if (currentWeightKg < 30 || resolvedHeightCm < 120) return null;
    const targets = computeTargets({
      age: clamp(Math.round(numeric(age)), 13, 100),
      gender,
      heightCm: resolvedHeightCm,
      weightKg: currentWeightKg,
      targetWeightKg: Math.min(targetWeightKg, currentWeightKg),
      weeklyLossKg,
      activityLevel,
    });
    return {
      targets,
      journey: computeJourney({
        startKg: profile.startingWeightKg,
        currentKg: currentWeightKg,
        targetKg: Math.min(targetWeightKg, currentWeightKg),
        weeklyLossKg: achievableWeeklyLoss(targets) || weeklyLossKg,
        fromIsoDate: todayIso(),
      }),
    };
  }, [activityLevel, age, currentWeightKg, gender, profile.startingWeightKg, resolvedHeightCm, targetWeightKg, weeklyLossKg]);

  function switchUnits(next: UnitSystem) {
    if (next === units) return;
    const totalIn = cmToIn(resolvedHeightCm);
    setUnits(next);
    setWeight(show(currentWeightKg, next));
    setTarget(show(targetWeightKg, next));
    setHeightCm(String(round(resolvedHeightCm, 1)));
    setFeet(String(Math.floor(totalIn / 12)));
    setInches(String(Math.round(totalIn % 12)));
  }

  async function save() {
    setPending(true);
    const problem = await onSave({
      displayName: displayName.trim() || null,
      age: clamp(Math.round(numeric(age)), 13, 100),
      gender,
      heightCm: round(resolvedHeightCm, 1),
      currentWeightKg: round(currentWeightKg, 1),
      targetWeightKg: round(targetWeightKg, 1),
      weeklyLossKg,
      activityLevel,
      units,
    });
    setPending(false);
    setMessage(
      problem
        ? { text: problem, good: false }
        : { text: "Flight plan updated. Past days keep the targets they were judged against.", good: true },
    );
  }

  const unit = units === "metric" ? "kg" : "lb";
  const field = [styles.field, { backgroundColor: p.muted, color: p.ink }];

  return (
    <View style={{ gap: 20 }}>
      <Pressable
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={[styles.fold, { backgroundColor: p.muted }]}
      >
        <Text style={[styles.foldTitle, { color: p.ink }]}>About you</Text>
        <Text style={[styles.foldMeta, { color: p.inkSoft }]}>
          {profile.age} · {units === "metric" ? `${round(resolvedHeightCm, 0)} cm` : `${feet}′${inches}″`}
        </Text>
        <Chevron direction={open ? "up" : "down"} color={p.inkSoft} size={8} />
      </Pressable>

      {open ? (
        <View style={{ gap: 16 }}>
          <Row>
            <Group label="Name">
              <TextInput value={displayName} onChangeText={setDisplayName} placeholder="Commander" maxLength={60} placeholderTextColor={mix(p.inkSoft, 60, p.muted)} style={field} />
            </Group>
            <Group label="Age">
              <TextInput value={age} onChangeText={setAge} keyboardType="number-pad" style={field} />
            </Group>
          </Row>
          <Group label="Units">
            <Chips options={[{ value: "metric", label: "Metric" }, { value: "imperial", label: "Imperial" }]} value={units} onChange={(v) => switchUnits(v as UnitSystem)} />
          </Group>
          <Group label="Sex used for BMR">
            <Chips
              options={GENDERS.map((g) => ({ value: g, label: g === "other" ? "Prefer not to say" : g === "male" ? "Male" : "Female" }))}
              value={gender}
              onChange={(v) => setGender(v as Gender)}
            />
          </Group>
          <Group label="Height">
            {units === "metric" ? (
              <Unit suffix="cm">
                <TextInput value={heightCm} onChangeText={setHeightCm} keyboardType="decimal-pad" accessibilityLabel="Height" style={[field, { flex: 1 }]} />
              </Unit>
            ) : (
              <View style={{ flexDirection: "row", gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Unit suffix="ft">
                    <TextInput value={feet} onChangeText={setFeet} keyboardType="number-pad" accessibilityLabel="Feet" style={[field, { flex: 1 }]} />
                  </Unit>
                </View>
                <View style={{ flex: 1 }}>
                  <Unit suffix="in">
                    <TextInput value={inches} onChangeText={setInches} keyboardType="number-pad" accessibilityLabel="Inches" style={[field, { flex: 1 }]} />
                  </Unit>
                </View>
              </View>
            )}
          </Group>
        </View>
      ) : null}

      <Row>
        <Group label="Current weight">
          <Unit suffix={unit}>
            <TextInput value={weight} onChangeText={setWeight} keyboardType="decimal-pad" accessibilityLabel="Current weight" style={[field, { flex: 1 }]} />
          </Unit>
        </Group>
        <Group label="Target weight">
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Nudge label="−" onPress={() => setTarget(String(round(numeric(target) - (units === "imperial" ? 1 : 0.5), 1)))} />
            <TextInput value={target} onChangeText={setTarget} keyboardType="decimal-pad" accessibilityLabel="Target weight" style={[field, { flex: 1, textAlign: "center" }]} />
            <Nudge label="+" onPress={() => setTarget(String(round(numeric(target) + (units === "imperial" ? 1 : 0.5), 1)))} />
          </View>
        </Group>
      </Row>

      <Group label="Pace">
        <PacePicker units={units} value={weeklyLossKg} onChange={setWeeklyLossKg} />
      </Group>

      <Group label="Activity level">
        <ActivityPicker value={activityLevel} onChange={setActivityLevel} />
      </Group>

      <PrimaryButton label="Save flight plan" onPress={() => void save()} busy={pending} />
      {message ? <Text style={[styles.message, { color: message.good ? p.mintText : p.peachText }]}>{message.text}</Text> : null}

      <View style={[styles.preview, { backgroundColor: p.tints.violet.bottom, boxShadow: `0px 4px 0px 0px ${p.tints.violet.lip}` }]}>
        <Label>Recalculated plan</Label>
        {plan ? (
          <View style={{ gap: 10, marginTop: 10 }}>
            <Magnet label="Daily calories" emoji="🔥" value={plan.targets.calories.toLocaleString()} color={p.peach} hint={`${plan.targets.deficit} kcal deficit`} style={styles.whole} />
            <View style={styles.pair}>
              <Magnet label="Protein" emoji="💪" value={`${plan.targets.protein}g`} color={p.mint} />
              <Magnet label="Carbs" emoji="⚡" value={`${plan.targets.carbs}g`} color={p.sky} />
              <Magnet label="Fat" emoji="🥑" value={`${plan.targets.fat}g`} color={p.sun} />
              <Magnet label="Fiber" emoji="🌱" value={`${plan.targets.fiber}g`} color={p.leaf} />
            </View>
            <Squiggle />
            <View style={styles.pair}>
              <Magnet label="BMR" value={plan.targets.bmr.toLocaleString()} />
              <Magnet label="TDEE" value={plan.targets.tdee.toLocaleString()} />
            </View>
            <Magnet
              label="Estimated journey"
              value={plan.journey.reachedGoal ? "Target reached" : plan.journey.weeksLeft ? `${Math.ceil(plan.journey.weeksLeft)} weeks` : "—"}
              hint={`${formatWeight(plan.journey.remainingKg, units)} remaining`}
              style={styles.whole}
            />
            {plan.targets.deficitClamped ? (
              <Text style={[styles.small, { color: p.peachText, fontFamily: FONT.bodyBold }]}>
                That pace would take intake below a sensible floor, so the target has been lifted. Real pace: about{" "}
                {achievableWeeklyLoss(plan.targets)} kg a week.
              </Text>
            ) : null}
            <Text style={[styles.small, { color: p.inkSoft }]}>
              Changing goals writes a new plan from today. Days already logged keep the targets they were scored against.
            </Text>
          </View>
        ) : (
          <Text style={[styles.small, { color: p.inkSoft, marginTop: 8 }]}>Fill in height and weight to see the recalculated plan.</Text>
        )}
      </View>
    </View>
  );
}

/**
 * The four paces. `filled` is onboarding's look (the choice in solid violet);
 * the plan editor marks it with a ring.
 */
export function PacePicker({ units, value, onChange, filled }: { units: UnitSystem; value: number; onChange: (kg: number) => void; filled?: boolean }) {
  const p = useTheme();
  return (
    <View style={styles.rates}>
      {RATES.map((rate) => {
        const on = value === rate;
        const solid = filled && on;
        return (
          <Pressable
            key={rate}
            onPress={() => onChange(rate)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={[
              styles.rate,
              solid
                ? { backgroundColor: p.violetSolid, borderColor: "transparent", boxShadow: `0px 3px 0px 0px ${p.primaryLip}` }
                : { backgroundColor: filled ? p.muted : p.muted, borderColor: on ? p.violet : "transparent" },
            ]}
          >
            <Text style={[styles.rateValue, { color: solid ? "#fff" : p.ink }]}>{units === "metric" ? `${rate} kg` : `${round(kgToLb(rate), 1)} lb`}</Text>
            <Label style={{ fontSize: 8, marginTop: 2, ...(solid ? { color: "#fff" } : null) }}>per week</Label>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ActivityPicker({ value, onChange, filled }: { value: ActivityLevel; onChange: (level: ActivityLevel) => void; filled?: boolean }) {
  const p = useTheme();
  return (
    <View style={{ gap: 8 }}>
      {ACTIVITY_LEVELS.map((level) => {
        const on = value === level;
        const solid = filled && on;
        return (
          <Pressable
            key={level}
            onPress={() => onChange(level)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            style={[
              styles.activity,
              solid
                ? { backgroundColor: p.violetSolid, borderColor: "transparent", boxShadow: `0px 3px 0px 0px ${p.primaryLip}` }
                : { backgroundColor: filled ? p.muted : p.muted, borderColor: on ? p.violet : "transparent" },
            ]}
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.activityLabel, { color: solid ? "#fff" : p.ink }]}>{ACTIVITY_COPY[level].label}</Text>
              <Text style={[styles.activityDetail, { color: solid ? "rgba(255,255,255,0.85)" : p.inkSoft }]}>{ACTIVITY_COPY[level].detail}</Text>
            </View>
            <View style={[styles.radio, { borderColor: on ? (solid ? "#fff" : p.violet) : mix(p.inkSoft, 40, p.muted), backgroundColor: on ? (solid ? "#fff" : p.violet) : "transparent" }]} />
          </Pressable>
        );
      })}
    </View>
  );
}

/** Side by side, sharing the width. */
export function Row({ children }: { children: ReactNode[] }) {
  return (
    <View style={{ flexDirection: "row", gap: 12 }}>
      {children.map((child, i) => (
        <View key={i} style={{ flex: 1, minWidth: 0 }}>
          {child}
        </View>
      ))}
    </View>
  );
}

export function Group({ label, children }: { label: string; children: ReactNode }) {
  const p = useTheme();
  return (
    <View>
      <Text style={[styles.groupLabel, { color: p.ink }]}>{label}</Text>
      {children}
    </View>
  );
}

export function Unit({ suffix, children }: { suffix: string; children: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      {children}
      <Label>{suffix}</Label>
    </View>
  );
}

function Nudge({ label, onPress }: { label: string; onPress: () => void }) {
  const p = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label === "−" ? "Less" : "More"} style={[styles.nudge, { backgroundColor: p.muted }]}>
      <Text style={[styles.nudgeText, { color: p.violet }]}>{label}</Text>
    </Pressable>
  );
}

export function Chips({ options, value, onChange }: { options: { value: string; label: string }[]; value: string; onChange: (v: string) => void }) {
  const p = useTheme();
  return (
    <View style={styles.chips}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={[styles.chip, { backgroundColor: on ? p.violetSolid : p.muted, boxShadow: `0px 3px 0px 0px ${on ? p.primaryLip : p.lip}` }]}
          >
            <Text style={[styles.chipText, { color: on ? "#fff" : p.inkSoft }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  fold: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderRadius: 18, paddingHorizontal: 16, paddingVertical: 12 },
  foldTitle: { fontFamily: FONT.bodyBold, fontSize: 14 },
  foldMeta: { fontFamily: FONT.bodySemi, fontSize: 12, marginLeft: "auto", marginRight: 12 },
  groupLabel: { fontFamily: FONT.bodySemi, fontSize: 14, marginBottom: 8 },
  field: { minWidth: 0, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, fontFamily: FONT.bodySemi, fontSize: 16 },
  nudge: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  nudgeText: { fontFamily: FONT.display, fontSize: 20 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { minHeight: 44, justifyContent: "center", borderRadius: 999, paddingHorizontal: 16 },
  chipText: { fontFamily: FONT.bodyBold, fontSize: 14 },
  rates: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  rate: { flexBasis: "45%", flexGrow: 1, borderRadius: 24, borderWidth: 2, paddingHorizontal: 12, paddingVertical: 10 },
  rateValue: { fontFamily: FONT.display, fontSize: 14 },
  activity: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 24, borderWidth: 2, paddingHorizontal: 14, paddingVertical: 10 },
  activityLabel: { fontFamily: FONT.bodySemi, fontSize: 14 },
  activityDetail: { fontFamily: FONT.body, fontSize: 12, marginTop: 2 },
  radio: { width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
  message: { fontFamily: FONT.bodyBold, fontSize: 13 },
  preview: { borderRadius: 28, padding: 16 },
  pair: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  whole: { flexBasis: "auto", flexGrow: 0 },
  small: { fontFamily: FONT.body, fontSize: 12, lineHeight: 18 },
});
