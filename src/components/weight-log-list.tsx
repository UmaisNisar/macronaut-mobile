import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Chevron, EmptyNest, Label } from "@/components/kit";
import { diffDays, relativeDayLabel, shortDayLabel, type Iso } from "@/lib/date";
import { formatWeight, round } from "@/lib/nutrition";
import type { UnitSystem, WeightLog } from "@/lib/schemas";
import { FONT, useTheme } from "@/lib/theme";

/**
 * Every weigh-in, newest first, each with its change from the one before —
 * the website's WeightLogList. A reading with a note or a word from Momo
 * opens to show it.
 */
export function WeightLogList({
  logs,
  units,
  today,
  unsynced,
  onRemove,
}: {
  logs: WeightLog[];
  units: UnitSystem;
  today: Iso;
  /** Dates whose reading is still on its way to the server. */
  unsynced: Set<string>;
  onRemove: (log: WeightLog) => void;
}) {
  if (!logs.length) {
    return (
      <EmptyNest mood="curious" title="No weigh-ins yet">
        Pop one in and Momo will start drawing your line.
      </EmptyNest>
    );
  }
  const rows = [...logs].reverse().map((log, i, arr) => {
    const older = arr[i + 1];
    return { log, delta: older ? round(log.weightKg - older.weightKg, 1) : null };
  });
  return (
    <View style={{ gap: 8 }}>
      {rows.map(({ log, delta }) => (
        <Row key={log.loggedOn} log={log} delta={delta} units={units} today={today} waiting={unsynced.has(log.loggedOn)} onRemove={onRemove} />
      ))}
    </View>
  );
}

function Row({
  log,
  delta,
  units,
  today,
  waiting,
  onRemove,
}: {
  log: WeightLog;
  delta: number | null;
  units: UnitSystem;
  today: Iso;
  waiting: boolean;
  onRemove: (log: WeightLog) => void;
}) {
  const p = useTheme();
  const [open, setOpen] = useState(false);
  const hasDetail = Boolean(log.coach || log.note);
  const down = delta !== null && delta < 0;
  const up = delta !== null && delta > 0;
  const soft = down ? p.mintSoft : up ? p.peachSoft : p.muted;

  return (
    <View style={[styles.row, { backgroundColor: p.card, boxShadow: `0px 3px 0px 0px ${down ? p.mintSoft : up ? p.peachSoft : p.track}` }]}>
      <View style={styles.line}>
        <View style={[styles.icon, { backgroundColor: soft }]}>
          <Text style={{ fontSize: 16 }}>{down ? "📉" : up ? "📈" : "⚖️"}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.kg, { color: p.ink }]}>{formatWeight(log.weightKg, units)}</Text>
          <Label style={{ fontSize: 9, marginTop: 4 }}>
            {dayLabel(log.loggedOn, today)}
            {waiting ? " · ⏳ on this phone" : ""}
          </Label>
        </View>
        {delta !== null ? (
          <View style={[styles.delta, { backgroundColor: soft }]}>
            <Text style={[styles.deltaText, { color: down ? p.mintText : up ? p.peachText : p.inkSoft }]}>
              {delta === 0 ? "same" : `${down ? "−" : "+"}${Math.abs(delta)} kg`}
            </Text>
          </View>
        ) : (
          <Label style={{ fontSize: 9 }}>first!</Label>
        )}
        {hasDetail ? (
          <Pressable
            onPress={() => setOpen((v) => !v)}
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            accessibilityLabel="Show Momo's note"
            hitSlop={6}
            style={styles.button}
          >
            <Chevron direction={open ? "up" : "down"} color={p.inkSoft} size={8} />
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => onRemove(log)}
          accessibilityRole="button"
          accessibilityLabel={`Delete reading from ${log.loggedOn}`}
          hitSlop={6}
          style={styles.button}
        >
          <Text style={[styles.glyph, { color: p.inkSoft }]}>✕</Text>
        </Pressable>
      </View>
      {open && hasDetail ? (
        <View style={[styles.detail, { backgroundColor: p.muted }]}>
          {log.note ? <Text style={[styles.note, { color: p.inkSoft }]}>“{log.note}”</Text> : null}
          {log.coach ? (
            <>
              <Text style={[styles.headline, { color: p.ink }]}>{log.coach.headline}</Text>
              <Text style={[styles.message, { color: p.inkSoft }]}>{log.coach.message}</Text>
            </>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * "Yesterday · Thu, Sep 17" for the last week, where the weekday alone is
 * not enough; just "Fri, Sep 11" after that, which already says it all.
 */
function dayLabel(date: Iso, today: Iso): string {
  const relative = relativeDayLabel(date, today);
  return diffDays(date, today) < 7 ? `${relative} · ${shortDayLabel(date)}` : relative;
}

const styles = StyleSheet.create({
  row: { borderRadius: 22, paddingHorizontal: 14, paddingVertical: 10 },
  line: { flexDirection: "row", alignItems: "center", gap: 10 },
  icon: { width: 40, height: 40, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  kg: { fontFamily: FONT.display, fontSize: 16, lineHeight: 18 },
  delta: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  deltaText: { fontFamily: FONT.display, fontSize: 12 },
  button: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  glyph: { fontFamily: FONT.bodyBold, fontSize: 14 },
  detail: { marginTop: 10, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12 },
  note: { fontFamily: FONT.bodySemi, fontSize: 12, fontStyle: "italic" },
  headline: { fontFamily: FONT.bodyBold, fontSize: 14, marginTop: 4 },
  message: { fontFamily: FONT.bodySemi, fontSize: 12, lineHeight: 18, marginTop: 4 },
});
