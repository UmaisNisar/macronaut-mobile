import { Pressable, StyleSheet, Text, View } from "react-native";

import { verticalGradient, Label } from "@/components/kit";
import { mix } from "@/lib/color";
import { relativeDayLabel, weekdayInitial, type Iso } from "@/lib/date";
import type { DaySeriesPoint } from "@/lib/insights";
import { STATUS_META } from "@/lib/nutrition";
import { FONT, tokenColor, useTheme } from "@/lib/theme";

/**
 * A row of candy bars, one per day, against a dashed goal line — the
 * website's WeekStrip. Height is calories, colour is how the day went.
 * Drawn at full height: bars growing on every visit is charming once.
 */
export function WeekStrip({
  series,
  height = 118,
  onOpen,
}: {
  series: DaySeriesPoint[];
  height?: number;
  onOpen?: (iso: Iso) => void;
}) {
  const p = useTheme();
  const ceiling = Math.max(...series.map((d) => Math.max(d.calories, d.target)), 1) * 1.15;
  const pctOf = (v: number) => (v / ceiling) * 100;
  const targetPct = pctOf(series.at(-1)?.target ?? 2000);
  const gap = series.length > 14 ? 3 : 6;

  return (
    <View>
      <View style={{ height }}>
        <View style={[styles.goal, { bottom: `${targetPct}%`, borderColor: p.track }]}>
          <View style={[styles.goalTag, { backgroundColor: p.inset }]}>
            <Label style={{ fontSize: 9, color: p.violet }}>goal</Label>
          </View>
        </View>
        <View style={[styles.bars, { gap }]}>
          {series.map((day) => {
            const meta = STATUS_META[day.status];
            const c = tokenColor(p, meta.token);
            const h = day.logged ? Math.max(6, pctOf(day.calories)) : 6;
            const label = `${relativeDayLabel(day.iso)} — ${day.logged ? `${Math.round(day.calories)} kcal, ${meta.label}` : "nothing logged"}`;
            return (
              <Pressable
                key={day.iso}
                onPress={onOpen ? () => onOpen(day.iso) : undefined}
                disabled={!onOpen}
                accessibilityRole={onOpen ? "button" : "image"}
                accessibilityLabel={label}
                style={({ pressed }) => [styles.slot, { transform: [{ translateY: pressed ? -4 : 0 }] }]}
              >
                <View
                  style={[
                    styles.bar,
                    { height: `${h}%` },
                    day.logged ? verticalGradient(mix(c, 78, p.card), c) : { backgroundColor: p.muted },
                  ]}
                >
                  {day.logged && day.status === "great" ? <Text style={styles.fire}>🔥</Text> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View style={[styles.initials, { gap }]}>
        {series.map((day) => (
          <Label key={day.iso} style={styles.initial}>
            {weekdayInitial(day.iso)}
          </Label>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  goal: { position: "absolute", left: 0, right: 0, borderTopWidth: 2, borderStyle: "dashed", zIndex: 1, pointerEvents: "none" },
  goalTag: { position: "absolute", right: 0, top: -10, borderRadius: 999, paddingHorizontal: 6 },
  bars: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0, flexDirection: "row", alignItems: "flex-end" },
  slot: { flex: 1, height: "100%", justifyContent: "flex-end" },
  bar: { width: "100%", borderRadius: 14 },
  fire: { position: "absolute", top: -18, alignSelf: "center", fontSize: 11 },
  initials: { flexDirection: "row", marginTop: 8 },
  initial: { flex: 1, textAlign: "center", fontSize: 9, fontFamily: FONT.display },
});
