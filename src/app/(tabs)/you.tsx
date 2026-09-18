import { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, Switch, Text, View } from "react-native";

import { KeyForm } from "@/components/key-form";
import { Chevron, Label, SmallButton, Squiggle, Sticker, StickerHeading } from "@/components/kit";
import { Momo } from "@/components/momo";
import { PlanEditor } from "@/components/plan-editor";
import { Screen } from "@/components/screen";
import { setAppearance, useAppearance, type Appearance } from "@/lib/appearance";
import { useAuth } from "@/lib/auth";
import { confirmSignOut, confirmThen } from "@/lib/confirm";
import type { KeyStatus } from "@/lib/data/reader";
import { useLocal, useLocalData } from "@/lib/data/local-data";
import { healthName, healthSettings, setHealth, type HealthSettings } from "@/lib/health";
import { outboxState, readGoals, readProfile } from "@/lib/db/local";
import { relativeDayLabel, shortDayLabel, todayIso } from "@/lib/date";
import { exportRows } from "@/lib/data/api";
import { recentErrors, type LoggedError } from "@/lib/error-report";
import { buildExport, type ExportKind } from "@/lib/export";
import { notificationsSupported } from "@/lib/notify";
import { hourLabel, REMINDER_HOURS } from "@/lib/reminders";
import { shareFile } from "@/lib/share-file";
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
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.meta, { color: p.inkSoft }]}>
            {formatHeight(profile.heightCm, profile.units)} · {profile.age} years
          </Text>
          {profile.email ? (
            <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.meta, { color: p.inkSoft, fontSize: 13 }]}>
              {profile.email}
            </Text>
          ) : null}
        </View>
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

      <SwitchedOn outbox={data.outbox} reminderHour={profile.reminderHour} />

      <DataCard />
    </Screen>
  );
}

/** "Momo's AI" — which key the calls go out on, and adding or removing your own. */
function AiCard() {
  const { status: sync } = useLocalData();
  const [key, setKey] = useState<KeyStatus | null>(null);
  const hint = !key ? (sync === "offline" ? "Needs a connection to check" : "Checking…") : key.source === "none" ? "Off — food is guessed from a built-in table" : `On — ${key.model}`;
  return (
    <Sticker tint="mint">
      <StickerHeading emoji="🧠" title="Momo's AI" hint={hint} />
      <KeyForm onChange={setKey} />
    </Sticker>
  );
}

/** "What's switched on": appearance, the sync, the small print, and signing out. */
function SwitchedOn({ outbox, reminderHour }: { outbox: { waiting: number; changes: number }; reminderHour: number | null }) {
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
      <Reminders hour={reminderHour} />
      {healthName ? <HealthLink name={healthName} /> : null}
      {Platform.OS === "ios" ? <SiriTip /> : null}
      <Hiccups />
      <ExportData />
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

/**
 * "Evening nudge" — the website's ReminderSettings. One notification at an
 * hour you pick, only on days nothing is logged; permission is asked from the
 * press that turns it on, never on launch.
 */
function Reminders({ hour }: { hour: number | null }) {
  const p = useTheme();
  const { setReminderHour } = useLocalData();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const pick = async (next: number | null) => {
    setPending(true);
    setProblem(await setReminderHour(next));
    setPending(false);
  };
  return (
    <>
      <Squiggle />
      <Text style={[styles.keyTitle, { color: p.ink }]}>Evening nudge</Text>
      <Text style={[styles.small, { color: p.inkSoft, marginBottom: 10 }]}>
        {hour === null
          ? "One notification, only on days you have logged nothing at all."
          : `On for ${hourLabel(hour)}. Only fires if the day is still empty.`}
        {notificationsSupported ? "" : " (Set here; this browser build does not send them.)"}
      </Text>
      <View style={styles.hours}>
        {REMINDER_HOURS.map((h) => {
          const on = hour === h;
          return (
            <Pressable
              key={h}
              onPress={() => void pick(h)}
              disabled={pending}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={[styles.hour, { backgroundColor: on ? p.violet : p.inset, boxShadow: `0px 2px 0px 0px ${on ? p.primaryLip : p.lip}`, opacity: pending ? 0.5 : 1 }]}
            >
              <Text style={[styles.smallText, { color: on ? "#fff" : p.ink }]}>{hourLabel(h)}</Text>
            </Pressable>
          );
        })}
        {hour !== null ? <SmallButton label="Turn off" onPress={() => void pick(null)} disabled={pending} /> : null}
      </View>
      {problem ? <Text style={[styles.problem, { color: p.destructive }]}>{problem}</Text> : null}
    </>
  );
}

/**
 * Apple Health or Health Connect: weigh-ins from a smart scale in, and each
 * day's calories and protein out. Both off until turned on here, and both
 * belong to this phone alone.
 */
function HealthLink({ name }: { name: string }) {
  const p = useTheme();
  const { sync } = useLocalData();
  const [settings, setSettings] = useState<HealthSettings | null>(null);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    void healthSettings().then(setSettings);
  }, []);

  const flip = async (change: Partial<Pick<HealthSettings, "readWeights" | "shareFood">>) => {
    setPending(true);
    setProblem(null);
    const trouble = await setHealth(change);
    setProblem(trouble);
    setSettings(await healthSettings());
    setPending(false);
    // Straight away, not at the next sync: the scale's readings, the days out.
    if (!trouble) void sync();
  };

  if (!settings) return null;
  return (
    <>
      <Squiggle />
      <Text style={[styles.keyTitle, { color: p.ink }]}>{name}</Text>
      <Text style={[styles.small, { color: p.inkSoft, marginBottom: 6 }]}>Only this phone talks to {name}; the website doesn’t.</Text>
      <HealthSwitch
        label="Weigh-ins from your scale"
        hint={`New weights in ${name} become weigh-ins here. Never over one you typed.`}
        value={settings.readWeights}
        disabled={pending}
        onChange={(on) => void flip({ readWeights: on })}
      />
      <HealthSwitch
        label="Share what you eat"
        hint={`Each day’s calories and protein, kept up to date in ${name}.`}
        value={settings.shareFood}
        disabled={pending}
        onChange={(on) => void flip({ shareFood: on })}
      />
      {problem ? <Text style={[styles.problem, { color: p.destructive }]}>{problem}</Text> : null}
    </>
  );
}

function HealthSwitch({ label, hint, value, disabled, onChange }: { label: string; hint: string; value: boolean; disabled: boolean; onChange: (on: boolean) => void }) {
  const p = useTheme();
  return (
    <View style={styles.switchRow}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.switchLabel, { color: p.ink }]}>{label}</Text>
        <Text style={[styles.small, { color: p.inkSoft }]}>{hint}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        accessibilityLabel={label}
        trackColor={{ true: p.violet, false: p.muted }}
        thumbColor="#fff"
      />
    </View>
  );
}

/**
 * "Hey Siri, log to Macronaut": a two-step Shortcut the person makes once,
 * dictating the meal and opening the log link with it (app/log.tsx).
 */
function SiriTip() {
  const p = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Squiggle />
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.siriHead}>
        <Text style={[styles.keyTitle, { color: p.ink, marginBottom: 0 }]}>Log with Siri</Text>
        <Chevron direction={open ? "up" : "down"} color={p.inkSoft} />
      </Pressable>
      {open ? (
        <Text selectable style={[styles.small, { color: p.inkSoft, marginTop: 8 }]}>
          In the Shortcuts app, make a new shortcut with two actions: <Text style={{ fontFamily: FONT.bodyBold }}>Dictate Text</Text>, then{" "}
          <Text style={{ fontFamily: FONT.bodyBold }}>Open URL</Text> with{" "}
          <Text style={{ fontFamily: FONT.bodyBold, color: p.ink }}>macronautmobile://log?text=</Text> followed by the Dictated Text. Name it
          “Log to Macronaut”. Then say “Hey Siri, log to Macronaut” and tell Momo what you ate.
        </Text>
      ) : null}
    </>
  );
}

const KIND_LABEL: Record<string, string> = {
  "ai-fallback": "AI unavailable — used the offline estimator",
  "ai-photo-failed": "Photo could not be read",
  render: "A screen failed to draw",
  uncaught: "Unexpected error",
  "unhandled-rejection": "Background task failed",
  "sync-refused": "A change the server would not take",
};

/**
 * "Recent hiccups" — the website's ErrorLog: what went wrong lately, from
 * either app, newest first, folded away and hidden entirely when there is
 * nothing. Read from the server, so it needs signal.
 */
function Hiccups() {
  const p = useTheme();
  const { status, revision } = useLocalData();
  const [errors, setErrors] = useState<LoggedError[] | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (status === "offline") return;
    let live = true;
    void recentErrors(10).then((list) => {
      if (live && list) setErrors(list);
    });
    return () => {
      live = false;
    };
  }, [status, revision]);
  if (!errors?.length) return null;
  return (
    <>
      <Squiggle />
      <Pressable onPress={() => setOpen((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.hiccupHead}>
        <Text style={[styles.keyTitle, { color: p.ink }]}>
          Recent hiccups <Text style={[styles.count, { color: p.inkSoft }]}> {errors.length} </Text>
        </Text>
        <Chevron direction={open ? "up" : "down"} color={p.inkSoft} size={8} />
      </Pressable>
      {open ? (
        <View style={{ gap: 6, marginTop: 8 }}>
          <Text style={[styles.small, { color: p.inkSoft }]}>
            Things that went wrong recently. Nothing here needs action from you — it exists so a problem on your phone is not
            invisible.
          </Text>
          {errors.map((e) => (
            <View key={e.id} style={[styles.hiccup, { backgroundColor: p.inset }]}>
              <Text style={[styles.hiccupTitle, { color: p.ink }]}>{KIND_LABEL[e.kind] ?? e.kind}</Text>
              <Text style={[styles.small, { color: p.inkSoft }]}>{e.message}</Text>
              <Label style={{ fontSize: 8, marginTop: 4 }}>
                {relativeDayLabel(e.createdAt.slice(0, 10), todayIso())}
                {e.path ? ` · ${e.path}` : ""}
              </Label>
            </View>
          ))}
        </View>
      ) : null}
    </>
  );
}

/**
 * "Take your data with you" — the website's three exports, built from the
 * server's rows and handed to the share sheet. Needs signal.
 */
function ExportData() {
  const p = useTheme();
  const { status } = useLocalData();
  const [busy, setBusy] = useState<ExportKind | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (kind: ExportKind) => {
    setBusy(kind);
    setProblem(null);
    try {
      const rows = await exportRows();
      setProblem(rows ? await shareFile(buildExport(kind, rows, todayIso())) : "There is nothing to export yet.");
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The export could not be made.");
    }
    setBusy(null);
  };
  const options: { kind: ExportKind; label: string }[] = [
    { kind: "all", label: "📦 Everything (JSON)" },
    { kind: "food", label: "🍽️ Food log (CSV)" },
    { kind: "weight", label: "⚖️ Weight log (CSV)" },
  ];
  return (
    <>
      <Squiggle />
      <Text style={[styles.keyTitle, { color: p.ink }]}>Take your data with you</Text>
      <Text style={[styles.small, { color: p.inkSoft, marginBottom: 10 }]}>
        Months of weigh-ins are worth more than the app around them. No lock-in, no account needed to read these.
      </Text>
      <View style={styles.hours}>
        {options.map((o) => (
          <SmallButton
            key={o.kind}
            label={busy === o.kind ? "Preparing…" : o.label}
            onPress={() => void run(o.kind)}
            disabled={busy !== null || status === "offline"}
          />
        ))}
      </View>
      {problem ? <Text style={[styles.problem, { color: p.destructive }]}>{problem}</Text> : null}
    </>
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
          danger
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
  siriHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 4 },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  switchLabel: { fontFamily: FONT.bodyBold, fontSize: 15 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: -8 },
  meta: { fontFamily: FONT.bodySemi, fontSize: 14 },
  body: { fontFamily: FONT.bodySemi, fontSize: 14, lineHeight: 21 },
  plan: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 12 },
  planValue: { fontFamily: FONT.display, fontSize: 14 },
  active: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  activeText: { color: "#fff", fontFamily: FONT.bodyBold, fontSize: 11 },
  keyTitle: { fontFamily: FONT.bodyBold, fontSize: 14 },
  small: { fontFamily: FONT.body, fontSize: 12, lineHeight: 18, marginTop: 2 },
  problem: { fontFamily: FONT.bodyBold, fontSize: 12, marginTop: 10 },
  smallText: { fontFamily: FONT.bodyBold, fontSize: 13 },
  setting: { borderRadius: 24, paddingHorizontal: 16, paddingVertical: 12, marginBottom: 10 },
  segments: { flexDirection: "row", gap: 6, marginTop: 10 },
  segment: { flex: 1, alignItems: "center", borderRadius: 999, paddingVertical: 8 },
  hours: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  hour: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  hiccupHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  count: { fontFamily: FONT.bodyBold, fontSize: 12 },
  hiccup: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
  hiccupTitle: { fontFamily: FONT.bodyBold, fontSize: 12 },
  dot: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", marginTop: 2 },
});
