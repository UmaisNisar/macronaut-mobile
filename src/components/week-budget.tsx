import { StyleSheet, Text, View } from "react-native";

import { horizontalGradient, Label } from "@/components/kit";
import { shortDayLabel, WEEKDAY_INITIALS } from "@/lib/date";
import type { WeekBudget } from "@/lib/insights";
import { FONT, useTheme } from "@/lib/theme";

/**
 * The week as one budget — the website's `WeekBudgetCard`.
 *
 * The headline is the per-day number, not the total left: "4,000 remaining"
 * still needs dividing before it means anything at the fridge, "1,000 a day"
 * is already the answer. The bars will open a past day once History exists.
 */

const BAR_AREA = 64;

export function WeekBudgetCard({ week }: { week: WeekBudget }) {
  const p = useTheme();
  const { weekTarget, eaten, remaining, daysLeft, perDayLeft, balance, unloggedPast, todayTarget, days } = week;

  const over = remaining <= 0;
  // Within 100 kcal of the usual day is closer than anyone eats to a number.
  const gap = todayTarget - perDayLeft;
  const roomy = gap <= 100;
  const pct = Math.min(100, Math.max(0, (eaten / Math.max(1, weekTarget)) * 100));
  const ceiling = Math.max(...days.map((d) => Math.max(d.calories, d.target)), 1);
  const settledDays = days.filter((d) => !d.isFuture && !d.isToday).length;

  return (
    <View>
      <View style={styles.header}>
        <Label>
          This week · {shortDayLabel(week.startIso)} – {shortDayLabel(week.endIso)}
        </Label>
        <Text style={[styles.small, { color: p.inkSoft }]}>
          <Text style={[styles.numeral, { color: p.ink }]}>{eaten.toLocaleString()}</Text> of{" "}
          {weekTarget.toLocaleString()} kcal
        </Text>
      </View>

      <View style={[styles.bar, { backgroundColor: p.track }]}>
        <View
          style={[
            { height: "100%", width: `${pct}%`, borderRadius: 999 },
            over ? horizontalGradient(p.peach, p.destructive) : horizontalGradient(p.violet, p.sky),
          ]}
        />
      </View>

      <View style={[styles.answer, { backgroundColor: over ? p.peachSoft : p.inset }]}>
        {over ? (
          <>
            <Text style={[styles.big, { color: p.peachText }]}>{Math.abs(remaining).toLocaleString()} over</Text>
            <Text style={[styles.note, { color: p.inkSoft }]}>
              The week&rsquo;s budget is spent with {daysLeft} {daysLeft === 1 ? "day" : "days"} still to come.
              Going lighter from here still lands the week closer than letting it run.
            </Text>
          </>
        ) : (
          <>
            <Text style={[styles.big, { color: p.violet }]}>
              {perDayLeft.toLocaleString()}
              <Text style={[styles.bigUnit, { color: p.inkSoft }]}> kcal a day</Text>
            </Text>
            <Text style={[styles.note, { color: p.inkSoft }]}>
              for the {daysLeft === 1 ? "rest of today" : `${daysLeft} days left`}
              {roomy
                ? " — about your usual, so nothing to make up."
                : `, which is ${gap.toLocaleString()} under your usual ${todayTarget.toLocaleString()}.`}
            </Text>
          </>
        )}
      </View>

      <View style={styles.bars}>
        {days.map((d, i) => {
          const h = d.logged ? Math.max(6, Math.round((d.calories / ceiling) * BAR_AREA)) : 6;
          const hot = d.calories > d.target;
          const fill = d.isFuture ? p.track : !d.logged ? p.muted : hot ? p.peach : p.violet;
          return (
            <View key={d.iso} style={styles.day}>
              <View style={{ height: BAR_AREA, width: "100%", justifyContent: "flex-end" }}>
                <View
                  style={[
                    { height: h, borderRadius: 10, backgroundColor: fill },
                    d.isToday && { boxShadow: `0px 0px 0px 1px ${p.card}, 0px 0px 0px 3px ${p.violet}` },
                  ]}
                />
              </View>
              <Text style={[styles.initial, { color: d.isToday ? p.violet : p.inkSoft }]}>
                {WEEKDAY_INITIALS[i]}
              </Text>
            </View>
          );
        })}
      </View>

      <Text style={[styles.small, { color: p.inkSoft, marginTop: 10 }]}>
        {settledDays === 0
          ? "Fresh week — nothing settled yet."
          : balance === 0
            ? "Level with plan through yesterday."
            : balance > 0
              ? `${balance.toLocaleString()} over plan through yesterday.`
              : `${Math.abs(balance).toLocaleString()} under plan through yesterday.`}
      </Text>

      {unloggedPast > 0 ? (
        <Text style={[styles.note, { color: p.peachText, marginTop: 6 }]}>
          {unloggedPast} {unloggedPast === 1 ? "day" : "days"} this week had nothing logged, and they count as
          zero — so this allowance is more generous than it should be.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    justifyContent: "space-between",
    columnGap: 12,
    rowGap: 4,
    marginBottom: 12,
  },
  small: { fontFamily: FONT.bodySemi, fontSize: 12 },
  numeral: { fontFamily: FONT.display },
  bar: { height: 14, borderRadius: 999, overflow: "hidden" },
  answer: { marginTop: 14, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12 },
  big: { fontFamily: FONT.display, fontSize: 24, lineHeight: 26 },
  bigUnit: { fontFamily: FONT.bodySemi, fontSize: 14 },
  note: { fontFamily: FONT.body, fontSize: 12, lineHeight: 19, marginTop: 6 },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 6, marginTop: 16 },
  day: { flex: 1, alignItems: "center", gap: 4 },
  initial: { fontFamily: FONT.bodyBold, fontSize: 10 },
});
