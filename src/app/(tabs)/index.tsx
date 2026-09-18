import { useEffect, useRef, useState } from "react";
import { Redirect, useLocalSearchParams, useScrollToTop } from "expo-router";
import { Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { CoachPanel } from "@/components/coach-panel";
import { Composer } from "@/components/composer";
import { DOCK_CLEARANCE } from "@/components/dock";
import { stamp } from "@/components/screen";
import { EnergyJar } from "@/components/energy-jar";
import { LogAgain } from "@/components/log-again";
import {
  horizontalGradient,
  Label,
  Pill,
  PrimaryButton,
  StatusBadge,
  Squiggle,
  Sticker,
  StickerHeading,
} from "@/components/kit";
import { MacroMeters } from "@/components/macro-meters";
import { MealTimeline } from "@/components/meal-timeline";
import { Momo } from "@/components/momo";
import { ScoreDial } from "@/components/score-dial";
import { WeekBudgetCard } from "@/components/week-budget";
import { useUndo } from "@/components/undo";
import { useAuth } from "@/lib/auth";
import { useLocal, useLocalData, type Badge, type LogResult } from "@/lib/data/local-data";
import { longDayLabel, todayIso } from "@/lib/date";
import { formatWeight } from "@/lib/nutrition";
import { FONT, useTheme } from "@/lib/theme";
import { loadToday, type TodayScreen } from "@/lib/today";
import { readPhotoQueue } from "@/lib/photo-queue";

/**
 * Today — the website's Today page, drawn natively, from the phone's copy.
 *
 * Nothing here waits on the network: the numbers come out of the local
 * database the moment the screen mounts, and a sync running behind it swaps
 * in newer ones when they arrive. The layout is the website's at phone width:
 * greeting, the jar, the plate, the week.
 *
 * Logging writes to the phone first and shows at once; the sync behind the
 * screen carries it up. The coach note is written by the write-coach function
 * and kept on the day like any other write. The weigh-in bar is still to come.
 */

export default function Today() {
  const p = useTheme();
  const { session, loading: authLoading } = useAuth();
  const { status, syncedAt, sync } = useLocalData();
  const { value: data, error } = useLocal((db) => loadToday(db, todayIso()));
  const [refreshing, setRefreshing] = useState(false);
  const scroller = useRef<ScrollView>(null);
  useScrollToTop(scroller);
  const start = useStartRequest();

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
        ? "This account isn’t set up yet — taking you to setup…"
        : null);

  const firstName = data?.profile.displayName?.split(" ")[0];

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <ScrollView
        ref={scroller}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        // A browser counts any scroll as a drag, even the one that brings a
        // focused field into view, and would drop the keyboard it just raised.
        keyboardDismissMode={Platform.OS === "web" ? "none" : "on-drag"}
        automaticallyAdjustKeyboardInsets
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

        {data ? <Day data={data} start={start} /> : null}

      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * A request to start logging at once, from a widget, a quick action or a
 * link: `/?compose=type|photo|scan&at=<time>`, and `&text=` for words to put
 * in the composer (something shared from another app). Each request carries the time
 * it was made and is taken once, so coming back to Today later — with the
 * same address still behind it — does not start it again. (Clearing the
 * address instead redraws the screen from scratch, which undid the start.)
 */
let lastStart = "";
type StartRequest = { with: "type" | "photo" | "scan"; at: number; text?: string };
function useStartRequest(): StartRequest | undefined {
  const { compose, at, text } = useLocalSearchParams<{ compose?: string; at?: string; text?: string }>();
  const [start, setStart] = useState<StartRequest | undefined>();
  useEffect(() => {
    if (compose !== "type" && compose !== "photo" && compose !== "scan") return;
    const id = `${compose}@${at ?? ""}`;
    if (id === lastStart) return;
    lastStart = id;
    setStart({ with: compose, at: Number(at) || Date.now(), text: text || undefined });
  }, [compose, at, text]);
  return start;
}

/**
 * Says when some of today came from the food table rather than the model —
 * the website's EstimateNotice. Without it a keyword guess and a proper
 * reading look alike, and a strange number looks like the app being flaky.
 */
function GuessNotice({ count }: { count: number }) {
  const p = useTheme();
  if (!count) return null;
  return (
    <View style={[styles.guessNotice, { backgroundColor: p.sunSoft }]}>
      <Text style={styles.guessEmoji}>🤔</Text>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.guessTitle, { color: p.ink }]}>
          {count === 1 ? "One item was" : `${count} items were`} guessed offline
        </Text>
        <Text style={[styles.guessHint, { color: p.inkSoft }]}>
          {count === 1 ? "It came from Momo’s built-in food table, so it’s rough. Tap " : "They came from Momo’s built-in food table, so they’re rough. Tap "}
          <Text style={{ fontFamily: FONT.bodyBold, color: p.sunText }}>GUESS · RETRY</Text>
          {count === 1 ? " to have the AI take another go." : " on one to have the AI take another go."}
        </Text>
      </View>
    </View>
  );
}

function Day({ data, start }: { data: TodayScreen; start?: StartRequest }) {
  const p = useTheme();
  const { status, logText, logPhoto, logBarcode, logAgain, askCoach, undoLog, discardRefused } = useLocalData();
  const undo = useUndo();
  const today = todayIso();
  const [unlocked, setUnlocked] = useState<Badge[]>([]);
  const celebrate = (badges: Badge[]) => {
    if (badges.length) setUnlocked(badges);
  };
  const withBadges = async (pending: Promise<LogResult>) => {
    const result = await pending;
    if ("unlocked" in result) celebrate(result.unlocked);
    return result;
  };
  const refused = data.outbox.refused.size;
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

      {refused > 0 ? (
        <Sticker tint="peach">
          <StickerHeading
            emoji="⚠️"
            title={`${refused} meal${refused === 1 ? "" : "s"} couldn’t be saved`}
            hint="Macronaut refused them, so they are only on this phone. Their reason is under each one."
          />
          <PrimaryButton label="Remove them" onPress={() => void discardRefused()} />
        </Sticker>
      ) : null}

      {unlocked.length ? <Unlocked badges={unlocked} onClose={() => setUnlocked([])} /> : null}

      <View style={{ gap: 12 }}>
        <LogAgain
          foods={data.frequent}
          onRepeat={(food) => {
            const source = data.recent.get(food.entryId);
            if (source)
              void logAgain(source, today).then(({ added, unlocked }) => {
                celebrate(unlocked);
                undo.logged(added, "Logged again:");
              });
          }}
        />
        <Composer
          onLog={(text) => withBadges(logText(text, today))}
          onPhoto={(image, note) => withBadges(logPhoto(image, note, today))}
          onBarcode={(code) => withBadges(logBarcode(code, today))}
          onUndo={undoLog}
          start={start}
        />
      </View>

      <PhotoQueue />

      <CoachPanel
        coach={data.coach}
        offline={status === "offline"}
        onAsk={(c) => askCoach(c.context, c.signature, today)}
      />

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
        <GuessNotice count={entries.filter((e) => e.source === "estimator").length} />
        <MealTimeline
          entries={entries}
          onRemove={undo.removeMeal}
          state={{ unsynced: data.outbox.unsynced, refused: data.outbox.refused, offline: status === "offline" }}
        />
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
 * Photos taken offline — the website's offline outbox strip: how many are
 * waiting, that they are being read, and any that were read and could not be
 * used, with their reason and a way to clear them.
 */
function PhotoQueue() {
  const p = useTheme();
  const { readingPhotos, dismissPhotos } = useLocalData();
  const { value: queue } = useLocal(readPhotoQueue);
  if (!queue?.length) return null;
  const waiting = queue.filter((q) => !q.error).length;
  const failed = queue.filter((q) => q.error);
  return (
    <View style={{ gap: 10 }}>
      {waiting ? (
        <View style={[styles.queue, { backgroundColor: p.card, boxShadow: `0px 3px 0px 0px ${p.lip}` }]}>
          <Text style={{ fontSize: 20 }}>{readingPhotos ? "🔄" : "📥"}</Text>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.queueTitle, { color: p.ink }]}>
              {readingPhotos ? "Reading your offline photos…" : `${waiting} photo${waiting > 1 ? "s" : ""} waiting to be read`}
            </Text>
            <Text style={[styles.queueBody, { color: p.inkSoft }]}>
              {readingPhotos ? "Hang on a moment." : "Saved on this phone. Momo reads them as soon as you have signal."}
            </Text>
          </View>
        </View>
      ) : null}
      {failed.length ? (
        <Sticker tint="peach">
          <StickerHeading
            emoji="📷"
            title={`${failed.length} offline photo${failed.length > 1 ? "s" : ""} couldn’t be logged`}
            hint={failed[0].error ?? undefined}
          />
          <PrimaryButton label="Clear" onPress={() => void dismissPhotos()} />
        </Sticker>
      ) : null}
    </View>
  );
}

/** A badge earned by the meal just logged — the website's "Achievement unlocked!". */
function Unlocked({ badges, onClose }: { badges: Badge[]; onClose: () => void }) {
  const p = useTheme();
  return (
    <Sticker tint="sun" style={{ padding: 16 }} inset={false}>
      <View style={styles.unlockedHead}>
        <Label>Achievement unlocked! 🎉</Label>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Dismiss" hitSlop={10}>
          <Text style={[styles.close, { color: p.inkSoft }]}>✕</Text>
        </Pressable>
      </View>
      {badges.map((b) => (
        <View key={b.key} style={styles.badgeRow}>
          <Text style={styles.badgeEmoji}>{b.emoji}</Text>
          <Text style={[styles.badgeName, { color: p.ink }]}>{b.name}</Text>
        </View>
      ))}
    </Sticker>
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

const styles = StyleSheet.create({
  guessNotice: { flexDirection: "row", alignItems: "flex-start", gap: 10, borderRadius: 18, padding: 12, marginBottom: 14 },
  guessEmoji: { fontSize: 20, lineHeight: 24 },
  guessTitle: { fontFamily: FONT.bodyBold, fontSize: 14 },
  guessHint: { fontFamily: FONT.body, fontSize: 12, lineHeight: 17, marginTop: 2 },
  queue: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 12 },
  queueTitle: { fontFamily: FONT.bodyBold, fontSize: 14 },
  queueBody: { fontFamily: FONT.bodySemi, fontSize: 12, marginTop: 2 },
  screen: { flex: 1, backgroundColor: "transparent" },
  content: { padding: 16, paddingBottom: DOCK_CLEARANCE + 24, gap: 16 },
  header: { flexDirection: "row", alignItems: "center", gap: 12 },
  h1: { fontFamily: FONT.display, fontSize: 24, lineHeight: 29, letterSpacing: -0.36, marginTop: 2 },
  offline: { fontFamily: FONT.body, fontSize: 12, textAlign: "center" },
  scoreRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 20, marginBottom: 16 },
  scoreNote: { flex: 1, fontFamily: FONT.body, fontSize: 14, lineHeight: 22 },
  journey: { fontFamily: FONT.bodySemi, fontSize: 14, marginTop: 2 },
  journeyPct: { fontFamily: FONT.display },
  journeyBar: { height: 10, borderRadius: 999, overflow: "hidden", marginTop: 8 },
  unlockedHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  close: { fontFamily: FONT.bodyBold, fontSize: 14 },
  badgeRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 4 },
  badgeEmoji: { fontSize: 28 },
  badgeName: { fontFamily: FONT.display, fontSize: 18 },
});
