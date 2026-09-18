import { Pressable, StyleSheet, Text, View } from "react-native";

import { Label, Chevron } from "@/components/kit";
import { mix } from "@/lib/color";
import { addMonths, isSameMonth, monthLabel, WEEKDAY_INITIALS, type Iso } from "@/lib/date";
import { STATUS_META } from "@/lib/nutrition";
import type { DailyLog } from "@/lib/schemas";
import { FONT, tokenColor, useTheme } from "@/lib/theme";

/**
 * A month as a sheet of stickers — the website's CalendarGrid. Every logged
 * day wears the face of how it went, so a month reads as a mood before a
 * single number.
 */
export function CalendarGrid({
  month,
  selected,
  today,
  cells,
  days,
  onSelect,
  onMonth,
}: {
  month: Iso;
  selected: Iso;
  today: Iso;
  cells: Iso[];
  days: DailyLog[];
  onSelect: (iso: Iso) => void;
  onMonth: (month: Iso) => void;
}) {
  const p = useTheme();
  const byDate = new Map(days.map((d) => [d.logDate, d]));
  const prev = addMonths(month, -1);
  const next = addMonths(month, 1);
  const nextIsFuture = next > today && !isSameMonth(next, today);

  const arrow = (label: string, glyph: string, onPress: () => void) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [styles.arrow, { backgroundColor: p.muted, transform: [{ scale: pressed ? 0.9 : 1 }] }]}
    >
      <Chevron direction={glyph === "‹" ? "left" : "right"} color={p.violet} size={11} />
    </Pressable>
  );

  return (
    <View>
      <View style={styles.head}>
        {arrow("Previous month", "‹", () => onMonth(prev))}
        <Text style={[styles.month, { color: p.ink }]}>{monthLabel(month)}</Text>
        {nextIsFuture ? <View style={styles.arrow} /> : arrow("Next month", "›", () => onMonth(next))}
      </View>

      <View style={styles.row}>
        {WEEKDAY_INITIALS.map((initial, i) => (
          <View key={i} style={styles.cellWrap}>
            <Label style={styles.weekday}>{initial}</Label>
          </View>
        ))}
      </View>

      <View style={styles.grid}>
        {cells.map((iso) => {
          const day = byDate.get(iso);
          const outside = !isSameMonth(iso, month);
          const future = iso > today;
          const isSelected = iso === selected;
          const isToday = iso === today;
          const logged = (day?.entryCount ?? 0) > 0;
          const meta = STATUS_META[day?.status ?? "unlogged"];
          const background = isSelected
            ? p.violetSolid
            : logged
              ? mix(tokenColor(p, meta.token), 24, p.card)
              : p.muted;

          return (
            <View key={iso} style={styles.cellWrap}>
              <Pressable
                disabled={future}
                onPress={() => onSelect(iso)}
                accessibilityRole="button"
                accessibilityLabel={logged ? `${iso}: ${Math.round(day!.totals.calories)} kcal, ${meta.label}` : `${iso}: nothing logged`}
                accessibilityState={{ selected: isSelected }}
                style={({ pressed }) => [
                  styles.cell,
                  {
                    backgroundColor: background,
                    opacity: outside || future ? 0.45 : 1,
                    transform: [{ scale: pressed ? 0.92 : 1 }],
                    boxShadow: isSelected
                      ? `0px 3px 0px 0px ${p.primaryLip}`
                      : isToday
                        ? `0px 0px 0px 2px ${p.violet}`
                        : logged
                          ? "0px 2px 0px 0px rgba(0, 0, 0, 0.04)"
                          : undefined,
                  },
                ]}
              >
                <Text style={[styles.date, { color: isSelected ? "#fff" : p.ink, opacity: !isSelected && (outside || future) ? 0.35 : 1 }]}>
                  {Number(iso.slice(8))}
                </Text>
                <Text style={styles.face}>{logged ? meta.emoji : ""}</Text>
              </Pressable>
            </View>
          );
        })}
      </View>

      <View style={styles.legend}>
        {(["great", "solid", "over", "under"] as const).map((status) => (
          <View key={status} style={styles.legendItem}>
            <Text style={{ fontSize: 12 }}>{STATUS_META[status].emoji}</Text>
            <Label style={styles.weekday}>{STATUS_META[status].label}</Label>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 16 },
  arrow: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  arrowText: { fontFamily: FONT.bodyBold, fontSize: 22, lineHeight: 24 },
  month: { fontFamily: FONT.display, fontSize: 16 },
  row: { flexDirection: "row", marginBottom: 8 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cellWrap: { width: `${100 / 7}%`, padding: 3, alignItems: "center" },
  weekday: { fontSize: 9, textAlign: "center" },
  cell: {
    width: "100%",
    aspectRatio: 1,
    borderRadius: 16,
    padding: 5,
    alignItems: "center",
    justifyContent: "space-between",
  },
  date: { fontFamily: FONT.display, fontSize: 11, lineHeight: 12 },
  face: { fontSize: 13, lineHeight: 15 },
  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 6, marginTop: 16 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 4 },
});
