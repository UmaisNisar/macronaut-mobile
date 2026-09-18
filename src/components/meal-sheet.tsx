import { useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { Label, PrimaryButton, Sticker } from "@/components/kit";
import { Chips } from "@/components/plan-editor";
import { mix } from "@/lib/color";
import { tap } from "@/lib/haptics";
import { MEAL_SLOTS, type EditFoodInput, type FoodEntry, type MealSlot } from "@/lib/schemas";
import { FONT, RADIUS, useTheme } from "@/lib/theme";

/**
 * Everything you can do to one meal, from a tap on it: the website's pencil
 * (set the numbers yourself, and Momo remembers them), moving it under
 * another heading, logging it again today, a proper reading for a guess, and
 * removing it.
 */

const SLOT_LABEL: Record<MealSlot, string> = {
  breakfast: "🌅 Breakfast",
  lunch: "☀️ Lunch",
  dinner: "🌙 Dinner",
  snack: "🍪 Snack",
  drink: "🥤 Sip",
};

const NUMBERS = [
  { key: "calories", label: "Calories", unit: "kcal" },
  { key: "protein", label: "Protein", unit: "g" },
  { key: "carbs", label: "Carbs", unit: "g" },
  { key: "fat", label: "Fat", unit: "g" },
  { key: "fiber", label: "Fibre", unit: "g" },
  { key: "sugar", label: "Sugar", unit: "g" },
] as const;
type NumberKey = (typeof NUMBERS)[number]["key"];

const shown = (n: number) => String(Math.round(n * 10) / 10);

export function MealSheet({
  entry,
  onClose,
  onEdit,
  onMove,
  onRepeat,
  onReread,
  onRemove,
}: {
  /** The meal the sheet is for; null when it is closed. */
  entry: FoodEntry | null;
  onClose: () => void;
  onEdit: (entry: FoodEntry, input: Omit<EditFoodInput, "id">) => Promise<string | null>;
  onMove: (entry: FoodEntry, meal: MealSlot) => void;
  /** Log it again today; left out where that makes no sense. */
  onRepeat?: (entry: FoodEntry) => void;
  onReread: (entry: FoodEntry) => void;
  onRemove: (entry: FoodEntry) => void;
}) {
  const [editing, setEditing] = useState(false);
  const close = () => {
    onClose();
    setTimeout(() => setEditing(false), 200);
  };
  const act = (fn: () => void) => () => {
    tap();
    fn();
    close();
  };

  return (
    <Modal visible={entry !== null} transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close" />
        {entry ? (
          <Sticker style={styles.sheet}>
            {editing ? (
              <EditForm entry={entry} onCancel={() => setEditing(false)} onSave={(input) => onEdit(entry, input)} onDone={close} />
            ) : (
              <Menu
                entry={entry}
                onEdit={() => {
                  tap();
                  setEditing(true);
                }}
                onMove={(meal) => act(() => onMove(entry, meal))()}
                onRepeat={onRepeat ? act(() => onRepeat(entry)) : undefined}
                onReread={entry.source === "estimator" ? act(() => onReread(entry)) : undefined}
                onRemove={act(() => onRemove(entry))}
              />
            )}
          </Sticker>
        ) : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Menu({
  entry,
  onEdit,
  onMove,
  onRepeat,
  onReread,
  onRemove,
}: {
  entry: FoodEntry;
  onEdit: () => void;
  onMove: (meal: MealSlot) => void;
  onRepeat?: () => void;
  onReread?: () => void;
  onRemove: () => void;
}) {
  const p = useTheme();
  return (
    <View>
      <View style={styles.head}>
        <Text style={{ fontSize: 28 }}>{entry.emoji}</Text>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={2} style={[styles.title, { color: p.ink }]}>
            {entry.name}
          </Text>
          <Text style={[styles.meta, { color: p.inkSoft }]}>
            {entry.quantity} · {Math.round(entry.calories).toLocaleString()} kcal
          </Text>
        </View>
      </View>

      <View style={styles.items}>
        <Item emoji="✏️" label="Edit the numbers" hint="Momo remembers them for next time" onPress={onEdit} />
        {onReread ? <Item emoji="🔍" label="Have the AI read it properly" hint="It was guessed offline" onPress={onReread} /> : null}
        {onRepeat ? <Item emoji="🔁" label="Log it again today" onPress={onRepeat} /> : null}
      </View>

      <Label style={{ marginTop: 16, marginBottom: 8 }}>Move to</Label>
      <Chips
        options={MEAL_SLOTS.map((m) => ({ value: m, label: SLOT_LABEL[m] }))}
        value={entry.meal}
        onChange={(v) => onMove(v as MealSlot)}
      />

      <View style={[styles.items, { marginTop: 16 }]}>
        <Item emoji="🗑️" label="Remove it" onPress={onRemove} danger />
      </View>
    </View>
  );
}

function Item({ emoji, label, hint, onPress, danger }: { emoji: string; label: string; hint?: string; onPress: () => void; danger?: boolean }) {
  const p = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.item, { backgroundColor: pressed ? mix(p.violet, 12, p.card) : p.muted }]}
    >
      <Text style={styles.itemEmoji}>{emoji}</Text>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.itemLabel, { color: danger ? p.destructive : p.ink }]}>{label}</Text>
        {hint ? <Text style={[styles.itemHint, { color: p.inkSoft }]}>{hint}</Text> : null}
      </View>
    </Pressable>
  );
}

function EditForm({
  entry,
  onCancel,
  onSave,
  onDone,
}: {
  entry: FoodEntry;
  onCancel: () => void;
  onSave: (input: Omit<EditFoodInput, "id">) => Promise<string | null>;
  onDone: () => void;
}) {
  const p = useTheme();
  const [name, setName] = useState(entry.name);
  const [quantity, setQuantity] = useState(entry.quantity);
  const [meal, setMeal] = useState<MealSlot>(entry.meal);
  const [numbers, setNumbers] = useState<Record<NumberKey, string>>({
    calories: shown(entry.calories),
    protein: shown(entry.protein),
    carbs: shown(entry.carbs),
    fat: shown(entry.fat),
    fiber: shown(entry.fiber),
    sugar: shown(entry.sugar),
  });
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const parsed = Object.fromEntries(
      NUMBERS.map(({ key }) => {
        const raw = numbers[key].trim().replace(",", ".");
        return [key, raw === "" ? Number.NaN : Number(raw)];
      }),
    ) as Record<NumberKey, number>;
    if (Object.values(parsed).some((n) => !Number.isFinite(n) || n < 0)) {
      setProblem("Every number needs to be zero or more.");
      return;
    }
    if (!name.trim()) {
      setProblem("It needs a name.");
      return;
    }
    setBusy(true);
    const error = await onSave({ name: name.trim(), quantity: quantity.trim(), meal, ...parsed });
    setBusy(false);
    if (error) {
      setProblem(error);
      return;
    }
    onDone();
  }

  const field = [styles.field, { backgroundColor: p.muted, color: p.ink }];
  return (
    <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 560 }} contentContainerStyle={{ paddingBottom: 4 }}>
      <Text style={[styles.title, { color: p.ink }]}>Set it right ✏️</Text>
      <Text style={[styles.meta, { color: p.inkSoft, marginTop: 4 }]}>
        Your numbers win. Momo will use them the next time you log {name.trim() || "this"}.
      </Text>

      <Label style={styles.label}>What</Label>
      <TextInput value={name} onChangeText={setName} maxLength={120} accessibilityLabel="Name" style={field} returnKeyType="next" />
      <Label style={styles.label}>How much</Label>
      <TextInput
        value={quantity}
        onChangeText={setQuantity}
        maxLength={80}
        placeholder="1 bowl, 200 g…"
        placeholderTextColor={mix(p.inkSoft, 60, p.muted)}
        accessibilityLabel="Quantity"
        style={field}
      />

      <View style={styles.grid}>
        {NUMBERS.map(({ key, label, unit }) => (
          <View key={key} style={styles.cell}>
            <Label style={styles.label}>{label}</Label>
            <View style={[styles.numberField, { backgroundColor: p.muted }]}>
              <TextInput
                value={numbers[key]}
                onChangeText={(v) => {
                  setNumbers((n) => ({ ...n, [key]: v }));
                  if (problem) setProblem(null);
                }}
                keyboardType="decimal-pad"
                selectTextOnFocus
                accessibilityLabel={`${label} in ${unit}`}
                style={[styles.number, { color: p.ink }]}
              />
              <Text style={[styles.unit, { color: p.inkSoft }]}>{unit}</Text>
            </View>
          </View>
        ))}
      </View>

      <Label style={styles.label}>Meal</Label>
      <Chips options={MEAL_SLOTS.map((m) => ({ value: m, label: SLOT_LABEL[m] }))} value={meal} onChange={(v) => setMeal(v as MealSlot)} />

      {problem ? <Text style={[styles.problem, { color: p.peachText }]}>{problem}</Text> : null}

      <View style={styles.actions}>
        <Pressable onPress={onCancel} accessibilityRole="button" style={styles.back}>
          <Text style={[styles.backText, { color: p.inkSoft }]}>Back</Text>
        </Pressable>
        <View style={{ flex: 1 }}>
          <PrimaryButton label="Save ✨" onPress={() => void save()} busy={busy} />
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", padding: 12, backgroundColor: "rgba(18, 12, 36, 0.45)" },
  sheet: { marginBottom: 12 },
  head: { flexDirection: "row", alignItems: "center", gap: 12 },
  title: { fontFamily: FONT.display, fontSize: 20 },
  meta: { fontFamily: FONT.bodySemi, fontSize: 13, lineHeight: 18 },
  items: { gap: 8, marginTop: 16 },
  item: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12, minHeight: 52 },
  itemEmoji: { fontSize: 20 },
  itemLabel: { fontFamily: FONT.bodyBold, fontSize: 15 },
  itemHint: { fontFamily: FONT.body, fontSize: 12, marginTop: 1 },
  label: { marginTop: 14, marginBottom: 6 },
  field: { borderRadius: RADIUS.pill, paddingHorizontal: 16, paddingVertical: 10, fontFamily: FONT.bodySemi, fontSize: 16 },
  grid: { flexDirection: "row", flexWrap: "wrap", columnGap: 10 },
  cell: { flexBasis: "30%", flexGrow: 1 },
  numberField: { flexDirection: "row", alignItems: "center", borderRadius: 16, paddingHorizontal: 12, height: 46 },
  number: { flex: 1, minWidth: 0, fontFamily: FONT.display, fontSize: 18, paddingVertical: 8 },
  unit: { fontFamily: FONT.bodyBold, fontSize: 12 },
  problem: { fontFamily: FONT.bodySemi, fontSize: 13, marginTop: 12 },
  actions: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 20 },
  back: { paddingHorizontal: 12, paddingVertical: 10 },
  backText: { fontFamily: FONT.bodyBold, fontSize: 14 },
});
