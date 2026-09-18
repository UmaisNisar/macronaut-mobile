import { useState } from "react";
import { Redirect } from "expo-router";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { EnergyJar } from "@/components/energy-jar";
import { horizontalGradient, Label, Pill, StatusBadge, Squiggle, Sticker, StickerHeading } from "@/components/kit";
import { MacroMeters } from "@/components/macro-meters";
import { MealTimeline } from "@/components/meal-timeline";
import { Momo } from "@/components/momo";
import { ScoreDial } from "@/components/score-dial";
import { WeekBudgetCard } from "@/components/week-budget";
import { useAuth } from "@/lib/auth";
import { useLocal, useLocalData } from "@/lib/data/local-data";
import { longDayLabel, todayIso } from "@/lib/date";
import { formatWeight } from "@/lib/nutrition";
import { FONT, useTheme } from "@/lib/theme";
import { loadToday, type TodayModel } from "@/lib/today";

/**
 * Today — the website's Today page, drawn natively, from the phone's copy.
 *
 * Nothing here waits on the network: the numbers come out of the local
 * database the moment the screen mounts, and a sync running behind it swaps
 * in newer ones when they arrive. The layout is the website's at phone width:
 * greeting, the jar, the plate, the week.
 *
 * Logging, the coach and the weigh-in bar come with the logging work; this
 * pass is about the page looking and feeling like Macronaut.
 */

export default function Today() {
  const p = useTheme();
  const { session, loading: authLoading, signOut } = useAuth();
  const { status, syncedAt, sync } = useLocalData();
  const { value: data, error } = useLocal((db) => loadToday(db, todayIso()));
  const [refreshing, setRefreshing] = useState(false);

  if (authLoading) return <SafeAreaView style={styles.screen} />;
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

  const firstName = data?.profile.displayName?.split(" ")[0];

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={p.violet} />}
      >
        <View style={styles.header}>
          <Momo mood={data?.mood ?? "idle"} size={62} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Label>{longDayLabel(todayIso())}</Label>
            <Text style={[styles.h1, { color: p.ink }]}>
              Hey{firstName ? ` ${firstName}` : ""}! Let&rsquo;s see how today&rsquo;s going 👀
            </Text>
          </View>
        </View>

        {status === "offline" && data ? (
          <Text style={[styles.offline, { color: p.inkSoft }]}>
            Offline · showing this phone&rsquo;s copy{syncedAt ? ` from ${stamp(syncedAt)}` : ""}
          </Text>
        ) : null}

        {notice ? (
          <Sticker>
            <StickerHeading emoji="📡" title="Nothing to show yet" hint={notice} />
          </Sticker>
        ) : null}

        {waiting && !notice ? <Placeholder /> : null}

        {data ? <Day data={data} /> : null}

        {/* Here until there is a Profile screen to hold it. */}
        <Pressable onPress={signOut} accessibilityRole="button" hitSlop={10} style={styles.signOutWrap}>
          <Text style={[styles.signOut, { color: p.inkSoft }]}>Sign out</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function Day({ data }: { data: TodayModel }) {
  const p = useTheme();
  const { totals, targets, entries, journey } = data;
  const count = entries.length;
  const delta = data.deltaVsYesterday;

  return (
    <>
      <Sticker tint="violet" style={{ overflow: "hidden" }}>
        <EnergyJar calories={totals.calories} target={targets.calories} />
        <View style={{ marginTop: 12 }}>
          <StatusBadge status={data.status} />
        </View>

        <View style={styles.scoreRow}>
          <ScoreDial score={data.score} status={data.status} size={92} />
          <Text style={[styles.scoreNote, { color: p.inkSoft }]}>
            {count === 0
              ? "The jar fills up as you log. Nothing in it yet!"
              : delta === null
                ? `${count} thing${count > 1 ? "s" : ""} logged so far today.`
                : delta === 0
                  ? "Exactly level with yesterday. Spooky."
                  : `${Math.abs(delta).toLocaleString()} kcal ${delta < 0 ? "under" : "over"} where you were yesterday.`}
          </Text>
        </View>

        <MacroMeters
          rows={[
            { kind: "protein", value: totals.protein, target: targets.protein },
            { kind: "carbs", value: totals.carbs, target: targets.carbs },
            { kind: "fat", value: totals.fat, target: targets.fat },
            { kind: "fiber", value: totals.fiber, target: targets.fiber },
            { kind: "sugar", value: totals.sugar, target: targets.sugar },
          ]}
        />
      </Sticker>

      <Sticker>
        <StickerHeading
          emoji="🍱"
          title={count === 0 ? "Today’s plate" : `${count} thing${count > 1 ? "s" : ""} today`}
          action={
            <Pill color={p.peach} soft={p.peachSoft}>
              {Math.round(totals.calories).toLocaleString()} kcal
            </Pill>
          }
        />
        <MealTimeline entries={entries} />
      </Sticker>

      <Sticker tint="berry">
        <WeekBudgetCard week={data.week} />
        <Squiggle />
        <Label>Journey</Label>
        <Text style={[styles.journey, { color: p.inkSoft }]}>
          <Text style={[styles.journeyPct, { color: p.mint }]}>{Math.round(journey.percent * 100)}%</Text> there ·{" "}
          {formatWeight(journey.remainingKg, data.profile.units)} to go
        </Text>
        <View style={[styles.journeyBar, { backgroundColor: p.inset }]}>
          <View
            style={[
              { height: "100%", borderRadius: 999, width: `${Math.max(4, journey.percent * 100)}%` },
              horizontalGradient(p.sky, p.mint),
            ]}
          />
        </View>
      </Sticker>
    </>
  );
}

/**
 * The page's shape before the first sync lands: the cards, empty and still.
 * Only ever seen once per install — after that the phone has a copy.
 */
function Placeholder() {
  return (
    <>
      <Sticker tint="violet" style={{ height: 720 }}>
        {null}
      </Sticker>
      <Sticker style={{ height: 240 }}>{null}</Sticker>
    </>
  );
}

/** A sync time as the phone's clock reads it: "3:42 pm", or "Mon 3:42 pm". */
function stamp(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? time : `${d.toLocaleDateString([], { weekday: "short" })} ${time}`;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "transparent" },
  content: { padding: 16, paddingBottom: 40, gap: 16 },
  header: { flexDirection: "row", alignItems: "center", gap: 12 },
  h1: { fontFamily: FONT.display, fontSize: 24, lineHeight: 29, letterSpacing: -0.36, marginTop: 2 },
  signOutWrap: { alignSelf: "center", marginTop: 8 },
  signOut: { fontFamily: FONT.bodyBold, fontSize: 13 },
  offline: { fontFamily: FONT.body, fontSize: 12, textAlign: "center" },
  scoreRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 20, marginBottom: 16 },
  scoreNote: { flex: 1, fontFamily: FONT.body, fontSize: 14, lineHeight: 22 },
  journey: { fontFamily: FONT.bodySemi, fontSize: 14, marginTop: 2 },
  journeyPct: { fontFamily: FONT.display },
  journeyBar: { height: 10, borderRadius: 999, overflow: "hidden", marginTop: 8 },
});
