import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { CalendarGrid } from "@/components/calendar-grid";
import { CoachPanel } from "@/components/coach-panel";
import { Composer } from "@/components/composer";
import { FoodSearch } from "@/components/food-search";
import { useUndo } from "@/components/undo";
import { Label, Magnet, Pill, StatusBadge, Squiggle, Sticker, StickerHeading } from "@/components/kit";
import { MacroMeters } from "@/components/macro-meters";
import { MealTimeline } from "@/components/meal-timeline";
import { ScoreDial } from "@/components/score-dial";
import { Screen } from "@/components/screen";
import { useLocal, useLocalData } from "@/lib/data/local-data";
import { syncWindow, monthRange } from "@/lib/data/sync";
import { isValidIso, longDayLabel, relativeDayLabel, todayIso, type Iso } from "@/lib/date";
import { loadJournal, type JournalScreen } from "@/lib/journal";
import { formatWeight } from "@/lib/nutrition";
import { FONT, useTheme } from "@/lib/theme";

/**
 * The Journal — the website's /history. Any day, from the phone's copy;
 * a month from before the sync window is fetched the first time it is
 * opened, and refreshed once a session after that.
 */
export default function Journal() {
  const today = todayIso();
  const [selected, setSelected] = useState<Iso>(today);
  const [month, setMonth] = useState<Iso>(today);
  const { status, openMonth, searchMeals } = useLocalData();
  const { value: data } = useLocal((db) => loadJournal(db, { selected, month, today }), `${selected}|${month}`);
  const [fetching, setFetching] = useState<"idle" | "loading" | "failed">("idle");
  const asked = useRef(new Set<string>());

  const old = monthRange(month, today).start < syncWindow(today).start;
  const missing = data?.missing ?? false;
  useEffect(() => {
    const key = month.slice(0, 7);
    if (!(missing || old) || asked.current.has(key) || status === "offline") return;
    asked.current.add(key);
    setFetching("loading");
    void openMonth(month).then((ok) => {
      setFetching(ok ? "idle" : "failed");
      if (!ok) asked.current.delete(key);
    });
  }, [month, missing, old, status, openMonth]);

  const go = (iso: Iso) => {
    setSelected(iso);
    setMonth(iso);
  };

  // Opened on a day from elsewhere — a bar on Journey, say.
  const { d } = useLocalSearchParams<{ d?: string }>();
  useEffect(() => {
    if (d && isValidIso(d) && d <= today) go(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d]);

  return (
    <Screen label="Everything you’ve logged" title="Your food journal 📖">
      <Sticker>
        <FoodSearch today={today} search={searchMeals} onOpen={go} />
        {data ? (
          <CalendarGrid
            month={month}
            selected={selected}
            today={today}
            cells={data.cells}
            days={data.monthDays}
            onSelect={setSelected}
            onMonth={setMonth}
          />
        ) : null}
      </Sticker>

      {data ? (
        <Sticker tint="violet" tilt={-0.6}>
          <Label style={{ marginBottom: 10 }}>Jump to</Label>
          <View style={styles.jumps}>
            {data.jumps.map((jump) => (
              <Jump key={jump.label} {...jump} active={jump.iso === selected} onPress={() => go(jump.iso)} />
            ))}
          </View>
        </Sticker>
      ) : null}

      {data ? (
        <Day
          data={data}
          loading={missing && fetching === "loading"}
          unreachable={missing && (status === "offline" || fetching === "failed")}
        />
      ) : null}
    </Screen>
  );
}

function Jump({ label, emoji, active, onPress }: { label: string; emoji: string; active: boolean; onPress: () => void }) {
  const p = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={({ pressed }) => [
        styles.jump,
        {
          backgroundColor: active ? p.violetSolid : p.inset,
          boxShadow: `0px 3px 0px 0px ${active ? p.primaryLip : p.violetSoft}`,
          transform: [{ scale: pressed ? 0.95 : 1 }],
        },
      ]}
    >
      <Text style={[styles.jumpText, { color: active ? "#fff" : p.inkSoft }]}>
        {emoji} {label}
      </Text>
    </Pressable>
  );
}

function Day({ data, loading, unreachable }: { data: JournalScreen; loading: boolean; unreachable: boolean }) {
  const p = useTheme();
  const { status, logText, logPhoto, askCoach, undoLog } = useLocalData();
  const undo = useUndo();
  const { day, selected, today, targets, entries } = data;
  const isToday = selected === today;
  const overUnder = Math.round(day.totals.calories - targets.calories);
  const count = day.entryCount;

  return (
    <>
      <Sticker tint={count === 0 ? "plain" : "peach"}>
        <View style={styles.dayHead}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Label>{relativeDayLabel(selected, today)}</Label>
            <Text style={[styles.h2, { color: p.ink }]}>{longDayLabel(selected)}</Text>
            <View style={styles.badges}>
              <StatusBadge status={day.status} />
              {data.weightOnDay ? (
                <View style={[styles.weight, { backgroundColor: p.inset }]}>
                  <Text style={[styles.weightText, { color: p.inkSoft }]}>
                    ⚖️ {formatWeight(data.weightOnDay.weightKg, data.profile.units)}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
          <ScoreDial score={day.score} status={day.status} size={92} />
        </View>

        {loading || unreachable ? (
          <Text style={[styles.notice, { color: p.inkSoft }]}>
            {loading
              ? "Fetching this month from Macronaut…"
              : "This month isn’t on this phone yet. Connect to see it."}
          </Text>
        ) : null}

        <Squiggle />

        <View style={styles.magnets}>
          <Magnet
            label="Energy"
            emoji="🔥"
            value={Math.round(day.totals.calories).toLocaleString()}
            hint={`of ${targets.calories.toLocaleString()}`}
            color={p.peach}
          />
          <Magnet
            label={overUnder >= 0 ? "Over" : "Under"}
            emoji={overUnder >= 0 ? "⬆️" : "⬇️"}
            value={Math.abs(overUnder).toLocaleString()}
            hint="kcal"
            color={count === 0 ? undefined : overUnder > 0 ? p.peach : p.mint}
          />
          <Magnet
            label="Protein"
            emoji="💪"
            value={`${Math.round(day.totals.protein)}g`}
            hint={`of ${targets.protein}g`}
            color={p.mint}
          />
          <Magnet label="Items" emoji="🍽️" value={count} hint={count === 0 ? "nothing yet" : undefined} />
        </View>

        {/* Today draws these already, a tab away. On an older day this is the
            only place to see how the macros landed. */}
        {count > 0 && !isToday ? (
          <>
            <Squiggle />
            <MacroMeters
              rows={[
                { kind: "protein", value: day.totals.protein, target: targets.protein },
                { kind: "carbs", value: day.totals.carbs, target: targets.carbs },
                { kind: "fat", value: day.totals.fat, target: targets.fat },
                { kind: "fiber", value: day.totals.fiber, target: targets.fiber },
                { kind: "sugar", value: day.totals.sugar, target: targets.sugar },
              ]}
            />
          </>
        ) : null}
      </Sticker>

      {/* Not on today: its note is on Today already, word for word. On an
          older day it is the only record of what was said. */}
      {isToday || count === 0 ? null : (
        <CoachPanel
          coach={data.coach}
          offline={status === "offline"}
          auto={false}
          onAsk={(c) => askCoach(c.context, c.signature, selected)}
        />
      )}

      {count === 0 ? (
        isToday ? (
          <Sticker>
            <Text style={[styles.empty, { color: p.inkSoft }]}>
              Nothing logged yet today.{" "}
              <Text onPress={() => router.navigate("/")} style={[styles.link, { color: p.violet }]}>
                Add something on Today
              </Text>
              .
            </Text>
          </Sticker>
        ) : null
      ) : (
        <Sticker>
          <StickerHeading
            emoji="🍱"
            title={`${count} thing${count > 1 ? "s" : ""}`}
            action={
              <Pill color={p.peach} soft={p.peachSoft}>
                {Math.round(day.totals.calories).toLocaleString()} kcal
              </Pill>
            }
          />
          <MealTimeline
            entries={entries}
            onRemove={undo.removeMeal}
            state={{ unsynced: data.outbox.unsynced, refused: data.outbox.refused, offline: status === "offline" }}
          />
        </Sticker>
      )}

      {/* Today has its own composer; here it is the way to backfill a missed meal. */}
      {isToday ? null : (
        <Composer
          title="Add something to this day 🍜"
          onLog={(text) => logText(text, selected)}
          onPhoto={(image, note) => logPhoto(image, note, selected)}
          onUndo={undoLog}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  jumps: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  jump: { minHeight: 44, justifyContent: "center", borderRadius: 999, paddingHorizontal: 14 },
  jumpText: { fontFamily: FONT.bodyBold, fontSize: 12 },
  dayHead: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 16 },
  h2: { fontFamily: FONT.display, fontSize: 20, lineHeight: 25, marginTop: 2 },
  badges: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 10 },
  weight: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  weightText: { fontFamily: FONT.bodyBold, fontSize: 12 },
  notice: { fontFamily: FONT.bodySemi, fontSize: 13, marginTop: 12 },
  magnets: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  empty: { fontFamily: FONT.bodySemi, fontSize: 14, lineHeight: 21 },
  link: { fontFamily: FONT.bodyBold, textDecorationLine: "underline" },
});
