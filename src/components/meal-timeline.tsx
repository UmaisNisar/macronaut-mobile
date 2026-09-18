import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";

import { EmptyNest } from "@/components/kit";
import { MealSheet } from "@/components/meal-sheet";
import { useToast } from "@/components/toast";
import { useUndo } from "@/components/undo";
import { mix } from "@/lib/color";
import { useLocalData } from "@/lib/data/local-data";
import { todayIso } from "@/lib/date";
import { saved, tap } from "@/lib/haptics";
import { MEAL_SLOTS, type FoodEntry, type MealSlot } from "@/lib/schemas";
import { FONT, RADIUS, useTheme, type Palette } from "@/lib/theme";

/**
 * Today's plate, grouped by meal — the website's `MealTimeline`.
 *
 * A tap on a meal opens what can be done to it (meal-sheet.tsx); a swipe to
 * the left removes it; and one the food table guessed can be sent to the
 * model for a proper reading from its GUESS tag. A meal still waiting to reach the server says so
 * while the phone is offline, and one the server refused says why, so
 * nothing on this list is quietly not saved.
 */

export type MealState = {
  /** Meals only this phone has so far. */
  unsynced?: Set<string>;
  /** Meals the server refused, with its reason. */
  refused?: Map<string, string>;
  /** Only worth saying "waiting" when there is no signal to send it on. */
  offline?: boolean;
};

function mealMeta(p: Palette, meal: MealSlot) {
  return {
    breakfast: { label: "Breakfast", emoji: "🌅", color: p.peach, soft: p.peachSoft },
    lunch: { label: "Lunch", emoji: "☀️", color: p.sun, soft: p.sunSoft },
    dinner: { label: "Dinner", emoji: "🌙", color: p.violet, soft: p.violetSoft },
    snack: { label: "Snacks", emoji: "🍪", color: p.violet, soft: p.violetSoft },
    drink: { label: "Sips", emoji: "🥤", color: p.sky, soft: p.skySoft },
  }[meal];
}

function confidenceDot(p: Palette, c: FoodEntry["confidence"]) {
  return { high: p.mint, medium: p.sun, low: p.peach }[c];
}

export function MealTimeline({
  entries,
  onRemove,
  state = {},
}: {
  entries: FoodEntry[];
  onRemove?: (entry: FoodEntry) => void;
  state?: MealState;
}) {
  const p = useTheme();
  const { reread, editMeal, moveMeal, logAgain } = useLocalData();
  const toast = useToast();
  const undo = useUndo();
  const [open, setOpen] = useState<FoodEntry | null>(null);
  const [trying, setTrying] = useState<ReadonlySet<string>>(new Set());

  async function retry(entry: FoodEntry) {
    tap();
    setTrying((t) => new Set(t).add(entry.id));
    const result = await reread(entry);
    setTrying((t) => {
      const next = new Set(t);
      next.delete(entry.id);
      return next;
    });
    if ("error" in result) {
      toast.show(result.error);
      return;
    }
    saved();
    toast.show(`Momo re-read it: ${result.entry.name} · ${Math.round(result.entry.calories)} kcal`);
  }

  const groups = MEAL_SLOTS.map((meal) => ({ meal, items: entries.filter((e) => e.meal === meal) })).filter(
    (g) => g.items.length > 0,
  );

  if (!entries.length) {
    return (
      <EmptyNest mood="curious" title="Nothing here yet!">
        Tell Momo what you ate and it&rsquo;ll fill this page with little food stickers.
      </EmptyNest>
    );
  }

  return (
    <View style={{ gap: 20 }}>
      {groups.map(({ meal, items }) => {
        const meta = mealMeta(p, meal);
        const kcal = items.reduce((a, e) => a + e.calories, 0);
        return (
          <View key={meal}>
            <View style={styles.groupHead}>
              <View style={[styles.mealPill, { backgroundColor: meta.soft }]}>
                <Text style={styles.mealEmoji}>{meta.emoji}</Text>
                <Text style={[styles.mealLabel, { color: p.ink }]}>{meta.label}</Text>
              </View>
              <View style={[styles.rule, { backgroundColor: p.muted }]} />
              <Text style={[styles.groupKcal, { color: p.inkSoft }]}>{Math.round(kcal).toLocaleString()} kcal</Text>
            </View>
            <View style={{ gap: 8 }}>
              {items.map((entry) => (
                <FoodSticker
                  key={entry.id}
                  entry={entry}
                  soft={meta.soft}
                  onRemove={onRemove}
                  onOpen={onRemove ? setOpen : undefined}
                  trying={trying.has(entry.id)}
                  onRetry={() => void retry(entry)}
                  note={
                    state.refused?.has(entry.id)
                      ? { text: `Not saved: ${state.refused.get(entry.id)}`, alarm: true }
                      : state.offline && state.unsynced?.has(entry.id)
                        ? { text: "⏳ On this phone — sends when you’re back online", alarm: false }
                        : null
                  }
                />
              ))}
            </View>
          </View>
        );
      })}
      {onRemove ? (
        <MealSheet
          entry={open}
          onClose={() => setOpen(null)}
          onEdit={async (entry, input) => {
            const problem = await editMeal(entry, input);
            if (!problem) {
              saved();
              toast.show(`Saved — Momo will remember ${input.name}`);
            }
            return problem;
          }}
          onMove={(entry, meal) => void moveMeal(entry, meal)}
          onRepeat={(entry) =>
            void logAgain(entry, todayIso()).then(({ added }) => undo.logged(added, "Logged again:"))
          }
          onReread={(entry) => void retry(entry)}
          onRemove={onRemove}
        />
      ) : null}
    </View>
  );
}

function FoodSticker({
  entry,
  soft,
  onRemove,
  onOpen,
  trying,
  onRetry,
  note,
}: {
  entry: FoodEntry;
  soft: string;
  onRemove?: (entry: FoodEntry) => void;
  /** Open the meal's sheet; left out where the list is only for looking. */
  onOpen?: (entry: FoodEntry) => void;
  trying: boolean;
  onRetry: () => void;
  note: { text: string; alarm: boolean } | null;
}) {
  const p = useTheme();
  const sticker = (
    <Pressable
      onPress={onOpen ? () => onOpen(entry) : undefined}
      onLongPress={
        onOpen
          ? () => {
              tap();
              onOpen(entry);
            }
          : undefined
      }
      disabled={!onOpen}
      // One element for a screen reader, with removing and re-reading as its
      // actions. In a browser a button may not hold buttons, so there it is
      // only clickable.
      accessibilityRole={onOpen && Platform.OS !== "web" ? "button" : undefined}
      accessibilityLabel={onOpen ? `${entry.name}, ${Math.round(entry.calories)} kcal. Edit, move or remove` : undefined}
      accessibilityActions={
        onOpen
          ? [
              { name: "activate" },
              ...(onRemove ? [{ name: "remove", label: "Remove" }] : []),
              ...(entry.source === "estimator" ? [{ name: "retry", label: "Have the AI read it again" }] : []),
            ]
          : undefined
      }
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "activate") onOpen?.(entry);
        else if (e.nativeEvent.actionName === "remove") onRemove?.(entry);
        else if (e.nativeEvent.actionName === "retry") onRetry();
      }}
      style={({ pressed }) => [
        styles.food,
        { backgroundColor: pressed ? mix(soft, 35, p.card) : p.card, boxShadow: `0px 3px 0px 0px ${soft}` },
      ]}
    >
      <View style={[styles.foodEmoji, { backgroundColor: soft }]}>
        <Text style={{ fontSize: 20 }}>{entry.emoji}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        {/* One line of text, so the confidence dot wraps with the words
            instead of dropping onto a line of its own. */}
        <Text style={[styles.foodName, { color: p.ink }]}>
          {entry.name}
          <Text style={[styles.quantity, { color: p.inkSoft }]}>{`  ${entry.quantity}`}</Text>
          <Text
            style={[styles.dotText, { color: confidenceDot(p, entry.confidence) }]}
            accessibilityLabel={`${entry.confidence} confidence`}
          >{"  ●"}</Text>
        </Text>
        <View style={styles.chips}>
          {/* A guess, not a reading — and the tag is the way out of it: a
              label that names a problem and offers no fix is a complaint. */}
          {entry.source === "estimator" ? (
            <Pressable
              onPress={onRetry}
              disabled={trying}
              accessibilityRole="button"
              accessibilityLabel={`${entry.name} was guessed offline. Have Momo’s AI read it again`}
              accessibilityState={{ busy: trying, disabled: trying }}
              hitSlop={8}
              style={({ pressed }) => [
                styles.guess,
                { backgroundColor: pressed ? mix(p.sun, 45, p.card) : p.sunSoft, opacity: trying ? 0.6 : 1 },
              ]}
            >
              <Text style={[styles.guessText, { color: p.sunText }]}>{trying ? "TRYING…" : "GUESS · RETRY"}</Text>
            </Pressable>
          ) : null}
          <Chip label="P" value={entry.protein} color={p.mint} />
          <Chip label="C" value={entry.carbs} color={p.sky} />
          <Chip label="F" value={entry.fat} color={p.sun} />
          {entry.fiber > 0 ? <Chip label="Fib" value={entry.fiber} color={p.leaf} /> : null}
        </View>
        {note ? (
          <Text style={[styles.note, { color: note.alarm ? p.destructive : p.inkSoft }]}>{note.text}</Text>
        ) : null}
      </View>
      <Text style={[styles.foodKcal, { color: p.peach }]}>{Math.round(entry.calories)}</Text>
      {onRemove ? (
        <Pressable
          onPress={() => onRemove(entry)}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${entry.name}`}
          hitSlop={6}
          style={({ pressed }) => [styles.remove, pressed && { backgroundColor: p.muted }]}
        >
          <Text style={[styles.removeGlyph, { color: p.inkSoft }]}>✕</Text>
        </Pressable>
      ) : null}
    </Pressable>
  );
  if (!onRemove) return sticker;
  // Swiped far enough to the left, it goes — with the same undo as the ✕.
  return (
    <ReanimatedSwipeable
      friction={1.6}
      rightThreshold={96}
      overshootRight={false}
      renderRightActions={() => (
        <View style={[styles.swipe, { backgroundColor: p.destructive }]}>
          <Text style={styles.swipeText}>Remove</Text>
        </View>
      )}
      onSwipeableOpen={() => onRemove(entry)}
    >
      {sticker}
    </ReanimatedSwipeable>
  );
}

function Chip({ label, value, color }: { label: string; value: number; color: string }) {
  const p = useTheme();
  return (
    <View style={[styles.chip, { backgroundColor: mix(color, 16, p.card) }]}>
      <Text style={[styles.chipText, { color: mix(color, 82, p.ink) }]}>
        {label} {Math.round(value * 10) / 10}g
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  groupHead: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 },
  mealPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  mealEmoji: { fontSize: 14 },
  mealLabel: { fontFamily: FONT.bodyBold, fontSize: 14 },
  rule: { flex: 1, height: 3, borderRadius: 999 },
  groupKcal: { fontFamily: FONT.display, fontSize: 14 },
  food: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: RADIUS.flat,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  foodEmoji: { width: 44, height: 44, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  foodName: { fontFamily: FONT.bodyBold, fontSize: 14, lineHeight: 19 },
  quantity: { fontFamily: FONT.body, fontSize: 12 },
  dotText: { fontSize: 8 },
  guess: { borderRadius: 999, paddingHorizontal: 6, paddingVertical: 2, alignSelf: "center" },
  guessText: { fontFamily: FONT.bodyBold, fontSize: 9 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 4 },
  chip: { borderRadius: 999, paddingHorizontal: 6, paddingVertical: 2 },
  chipText: { fontFamily: FONT.display, fontSize: 10 },
  foodKcal: { fontFamily: FONT.display, fontSize: 16 },
  note: { fontFamily: FONT.bodySemi, fontSize: 11, marginTop: 4 },
  remove: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", marginLeft: -4 },
  swipe: { flex: 1, minWidth: 110, borderRadius: RADIUS.flat, marginLeft: 8, alignItems: "flex-end", justifyContent: "center", paddingHorizontal: 20 },
  swipeText: { fontFamily: FONT.bodyBold, fontSize: 14, color: "#fff" },
  removeGlyph: { fontFamily: FONT.bodyBold, fontSize: 13 },
});
