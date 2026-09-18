import { useEffect, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { Label, PrimaryButton, Squiggle, Sticker, StickerHeading } from "@/components/kit";
import { Momo } from "@/components/momo";
import { PlanEditor } from "@/components/plan-editor";
import { Screen } from "@/components/screen";
import { setAppearance, useAppearance, type Appearance } from "@/lib/appearance";
import { useAuth } from "@/lib/auth";
import { mix } from "@/lib/color";
import { confirmSignOut, confirmThen } from "@/lib/confirm";
import type { KeyStatus } from "@/lib/data/reader";
import { useLocal, useLocalData } from "@/lib/data/local-data";
import { outboxState, readGoals, readProfile } from "@/lib/db/local";
import { shortDayLabel, todayIso } from "@/lib/date";
import { formatHeight, formatWeight } from "@/lib/nutrition";
import { FONT, useTheme } from "@/lib/theme";

/**
 * You — the website's /profile: the plan, Momo's AI and whose key it runs on,
 * the plan's history, how the app looks, signing out, and starting over.
 */
export default function You() {
  const p = useTheme();
  const { savePlan } = useLocalData();
  const { value: data } = useLocal(async (db) => {
    const [profile, goals, outbox] = await Promise.all([readProfile(db), readGoals(db), outboxState(db)]);
    return profile ? { profile, history: [...goals].reverse().slice(0, 6), outbox } : null;
  });
  if (!data) return <Screen label="Your bits and pieces" title="You 🌸">{null}</Screen>;
  const { profile, history } = data;

  return (
    <Screen label="Your bits and pieces" title={`${profile.displayName || "You"} 🌸`}>
      <View style={styles.header}>
        <Momo mood="idle" size={64} />
        <Text style={[styles.meta, { color: p.inkSoft }]}>
          {formatHeight(profile.heightCm, profile.units)} · {profile.age} years{profile.email ? ` · ${profile.email}` : ""}
        </Text>
      </View>

      <Sticker tint="violet">
        <StickerHeading
          emoji="🎯"
          title="Your plan"
          hint="Change anything — past days keep their own targets"
          action={<Label>since {shortDayLabel(profile.onboardedAt?.slice(0, 10) ?? todayIso())}</Label>}
        />
        <PlanEditor key={`${profile.currentWeightKg}|${profile.targetWeightKg}|${profile.units}`} profile={profile} onSave={savePlan} />
      </Sticker>

      <AiCard />

      <Sticker tint="violet" tilt={-0.5}>
        <StickerHeading emoji="📜" title="Plan history" />
        {history.length <= 1 ? (
          <Text style={[styles.body, { color: p.inkSoft }]}>
            Just the one plan so far. When you change a goal, the old one gets kept here so your old days still mean what
            they meant.
          </Text>
        ) : (
          <View style={{ gap: 8 }}>
            {history.map((goal, i) => (
              <View key={goal.id} style={[styles.plan, { backgroundColor: p.inset }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.planValue, { color: p.ink }]}>
                    {goal.targets.calories.toLocaleString()} kcal · {goal.targets.protein}g protein
                  </Text>
                  <Label style={{ fontSize: 9, marginTop: 4 }}>
                    from {shortDayLabel(goal.effectiveFrom)} · {formatWeight(goal.weightKg, profile.units)} →{" "}
                    {formatWeight(goal.targetWeightKg, profile.units)}
                  </Label>
                </View>
                {i === 0 ? (
                  <View style={[styles.active, { backgroundColor: p.violetSolid }]}>
                    <Text style={styles.activeText}>active</Text>
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        )}
      </Sticker>

      <SwitchedOn outbox={data.outbox} />

      <DataCard />
    </Screen>
  );
}

/** "Momo's AI" — which key the calls go out on, and adding or removing your own. */
function AiCard() {
  const p = useTheme();
  const { status: sync, keyStatus, saveKey, removeKey } = useLocalData();
  const [key, setKey] = useState<KeyStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (sync === "offline") return;
    let live = true;
    void keyStatus().then((s) => {
      if (!live) return;
      if (typeof s === "string") setProblem(s);
      else {
        setKey(s);
        setEditing(s.source === "none");
      }
    });
    return () => {
      live = false;
    };
  }, [keyStatus, sync]);

  const apply = (s: KeyStatus | string, after?: () => void) => {
    if (typeof s === "string") {
      setProblem(s);
      return;
    }
    setProblem(null);
    setKey(s);
    after?.();
    // With no key left, the way to add one is shown straight away.
    if (s.source === "none") setEditing(true);
  };

  const hint = !key ? (sync === "offline" ? "Needs a connection to check" : "Checking…") : key.source === "none" ? "Off — food is guessed from a built-in table" : `On — ${key.model}`;

  return (
    <Sticker tint="mint">
      <StickerHeading emoji="🧠" title="Momo's AI" hint={hint} />
      {key?.source === "none" && key.unreadable && key.hint ? (
        <Text style={[styles.warn, { backgroundColor: p.sunSoft, color: p.sunText }]}>
          The key ending in {key.hint} can no longer be read on this server. Paste it again to switch the AI back on.
        </Text>
      ) : null}

      {key?.source === "own" && !editing ? (
        <View style={[styles.keyRow, { backgroundColor: p.mintSoft }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.keyTitle, { color: p.ink }]}>✓ Your key is saved</Text>
            <Text style={[styles.small, { color: p.inkSoft }]}>Ending in {key.hint} · stored encrypted</Text>
          </View>
          <SmallButton label="Replace" onPress={() => setEditing(true)} />
          <SmallButton
            label="Remove"
            onPress={async () => {
              setPending(true);
              apply(await removeKey(), () => setEditing(false));
              setPending(false);
            }}
            disabled={pending}
          />
        </View>
      ) : null}

      {key?.source === "server" && !editing ? (
        <View style={[styles.keyRow, { backgroundColor: p.muted }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.keyTitle, { color: p.ink }]}>Using this server’s key</Text>
            <Text style={[styles.small, { color: p.inkSoft }]}>Add your own to spend your quota instead.</Text>
          </View>
          <SmallButton label="Use my own" onPress={() => setEditing(true)} />
        </View>
      ) : null}

      {editing ? (
        <View style={{ gap: 10 }}>
          {key?.source === "none" ? (
            <View style={{ gap: 8 }}>
              {[
                <Text key="1">
                  Open{" "}
                  <Text style={{ color: p.violet, fontFamily: FONT.bodyBold, textDecorationLine: "underline" }} onPress={() => void Linking.openURL("https://aistudio.google.com/apikey")}>
                    Google AI Studio
                  </Text>{" "}
                  and sign in with any Google account.
                </Text>,
                <Text key="2">
                  Press <Text style={{ fontFamily: FONT.bodyBold }}>Create API key</Text>. It is free, with no card needed.
                </Text>,
                <Text key="3">Copy the key and paste it below.</Text>,
              ].map((step, i) => (
                <View key={i} style={styles.step}>
                  <View style={[styles.stepNo, { backgroundColor: p.violetSoft }]}>
                    <Text style={[styles.stepNoText, { color: p.violet }]}>{i + 1}</Text>
                  </View>
                  <Text style={[styles.stepText, { color: p.ink }]}>{step}</Text>
                </View>
              ))}
            </View>
          ) : null}
          <TextInput
            value={value}
            onChangeText={(v) => {
              setValue(v);
              setProblem(null);
            }}
            placeholder="Paste your key"
            placeholderTextColor={mix(p.inkSoft, 60, p.inset)}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Gemini API key"
            style={[styles.keyField, { backgroundColor: p.inset, color: p.ink }]}
          />
          <PrimaryButton
            label={pending ? "Checking with Google…" : "Check and save"}
            busy={pending}
            disabled={!value.trim() || sync === "offline"}
            onPress={async () => {
              setPending(true);
              apply(await saveKey(value), () => {
                setValue("");
                setEditing(false);
              });
              setPending(false);
            }}
          />
          {key && key.source !== "none" ? <SmallButton label="Cancel" onPress={() => setEditing(false)} /> : null}
        </View>
      ) : null}

      {problem ? <Text style={[styles.problem, { color: p.destructive }]}>{problem}</Text> : null}
    </Sticker>
  );
}

function SmallButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  const p = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [styles.small_, { borderColor: mix(p.violet, 30, p.inset), backgroundColor: pressed ? p.muted : p.inset, opacity: disabled ? 0.5 : 1 }]}
    >
      <Text style={[styles.smallText, { color: p.ink }]}>{label}</Text>
    </Pressable>
  );
}

/** "What's switched on": appearance, the sync, the small print, and signing out. */
function SwitchedOn({ outbox }: { outbox: { waiting: number; changes: number } }) {
  const p = useTheme();
  const { signOut } = useAuth();
  const { status } = useLocalData();
  const appearance = useAppearance();
  const options: { value: Appearance; label: string }[] = [
    { value: "system", label: "System" },
    { value: "light", label: "☀️ Light" },
    { value: "dark", label: "🌙 Dark" },
  ];
  return (
    <Sticker tilt={0.5}>
      <StickerHeading emoji="🔌" title="What's switched on" />
      <View style={[styles.setting, { backgroundColor: p.muted }]}>
        <Text style={[styles.keyTitle, { color: p.ink }]}>Appearance</Text>
        <Text style={[styles.small, { color: p.inkSoft }]}>Follows your phone unless you pick one</Text>
        <View style={styles.segments}>
          {options.map((o) => {
            const on = o.value === appearance;
            return (
              <Pressable
                key={o.value}
                onPress={() => setAppearance(o.value)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={[styles.segment, { backgroundColor: on ? p.violetSolid : p.inset }]}
              >
                <Text style={[styles.smallText, { color: on ? "#fff" : p.inkSoft }]}>{o.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View style={[styles.setting, { backgroundColor: p.muted, flexDirection: "row", gap: 12, alignItems: "flex-start" }]}>
        <View style={[styles.dot, { backgroundColor: status === "offline" ? p.track : p.mint }]}>
          <Text style={{ color: "#fff", fontFamily: FONT.bodyBold, fontSize: 12 }}>{status === "offline" ? "–" : "✓"}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.keyTitle, { color: p.ink }]}>Supabase</Text>
          <Text style={[styles.small, { color: p.inkSoft }]}>
            {status === "offline" ? "Offline — changes wait on this phone and send themselves later" : "Connected — your data syncs across devices"}
          </Text>
        </View>
      </View>
      <Squiggle />
      <Text style={[styles.small, { color: p.inkSoft }]}>
        Momo gives estimates using population formulas and a language model. They’re great for spotting trends over weeks,
        but they are not medical advice — chat to a professional before making big changes, especially with a health
        condition.
      </Text>
      <View style={{ marginTop: 16 }}>
        <SmallButton label="Sign out" onPress={() => confirmSignOut(outbox, signOut)} />
      </View>
    </Sticker>
  );
}

/** "Data": starting over, or leaving, each asked twice. */
function DataCard() {
  const p = useTheme();
  const { resetAccount, deleteAccount, status } = useLocalData();
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const run = async (action: () => Promise<string | null>) => {
    setPending(true);
    setProblem(await action());
    setPending(false);
  };
  return (
    <Sticker tint="sun">
      <StickerHeading emoji="🧹" title="Data" />
      <Text style={[styles.body, { color: p.inkSoft }]}>
        Starting over removes every meal, weigh-in, plan and badge, and keeps your sign-in. Deleting your account removes
        all of that and the sign-in too. Neither can be undone.
      </Text>
      <View style={{ gap: 10, marginTop: 12 }}>
        <SmallButton
          label="Start over"
          disabled={pending || status === "offline"}
          onPress={() =>
            confirmThen("Start over?", "Every meal, weigh-in, plan and badge will be removed, here and on the website.", { go: "Start over", stay: "Keep everything" }, () =>
              void run(resetAccount),
            )
          }
        />
        <SmallButton
          label="Delete my account"
          disabled={pending || status === "offline"}
          onPress={() =>
            confirmThen("Delete your account?", "Your data and your sign-in will be removed for good.", { go: "Delete it", stay: "Keep my account" }, () =>
              confirmThen("Really delete it?", "This cannot be undone.", { go: "Delete for good", stay: "Keep my account" }, () => void run(deleteAccount)),
            )
          }
        />
      </View>
      {problem ? <Text style={[styles.problem, { color: p.destructive }]}>{problem}</Text> : null}
    </Sticker>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: -8 },
  meta: { flex: 1, fontFamily: FONT.bodySemi, fontSize: 14 },
  body: { fontFamily: FONT.bodySemi, fontSize: 14, lineHeight: 21 },
  plan: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 12 },
  planValue: { fontFamily: FONT.display, fontSize: 14 },
  active: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  activeText: { color: "#fff", fontFamily: FONT.bodyBold, fontSize: 11 },
  warn: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, fontFamily: FONT.bodyBold, fontSize: 12, marginBottom: 12, overflow: "hidden" },
  keyRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 12 },
  keyTitle: { fontFamily: FONT.bodyBold, fontSize: 14 },
  small: { fontFamily: FONT.body, fontSize: 12, lineHeight: 18, marginTop: 2 },
  step: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  stepNo: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  stepNoText: { fontFamily: FONT.display, fontSize: 12 },
  stepText: { flex: 1, fontFamily: FONT.bodySemi, fontSize: 14, lineHeight: 20, paddingTop: 2 },
  keyField: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, fontFamily: FONT.bodySemi, fontSize: 15 },
  problem: { fontFamily: FONT.bodyBold, fontSize: 12, marginTop: 10 },
  small_: { alignSelf: "flex-start", borderWidth: 2, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  smallText: { fontFamily: FONT.bodyBold, fontSize: 13 },
  setting: { borderRadius: 24, paddingHorizontal: 16, paddingVertical: 12, marginBottom: 10 },
  segments: { flexDirection: "row", gap: 6, marginTop: 10 },
  segment: { flex: 1, alignItems: "center", borderRadius: 999, paddingVertical: 8 },
  dot: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", marginTop: 2 },
});
