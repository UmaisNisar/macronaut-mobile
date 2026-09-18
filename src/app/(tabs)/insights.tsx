import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";

import { AchievementGrid, StreakTiles, SugarSources } from "@/components/insight-cards";
import { Label, Magnet, Sticker, StickerHeading } from "@/components/kit";
import { Recap } from "@/components/recap";
import { Screen } from "@/components/screen";
import { WeekStrip } from "@/components/week-strip";
import { useLocal, useLocalData } from "@/lib/data/local-data";
import { todayIso } from "@/lib/date";
import { formatWeight } from "@/lib/nutrition";
import { loadInsights, PERIOD_META } from "@/lib/recap";
import { REPORT_PERIODS, type ReportPeriod } from "@/lib/schemas";
import { FONT, useTheme } from "@/lib/theme";

/**
 * Insights — the website's /insights: the recap, the numbers behind it,
 * where the sugar came from, streaks and the sticker book.
 */
export default function Insights() {
  const p = useTheme();
  const today = todayIso();
  const [period, setPeriod] = useState<ReportPeriod>("7d");
  const { status, writeRecap } = useLocalData();
  const { value: data } = useLocal((db) => loadInsights(db, { today, period }), period);
  const length = PERIOD_META[period].days;

  return (
    <Screen label="The bigger picture" title="Your recap ✨">
      <View style={styles.periods}>
        {REPORT_PERIODS.map((key) => {
          const on = key === period;
          return (
            <Pressable
              key={key}
              onPress={() => setPeriod(key)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={({ pressed }) => [
                styles.period,
                {
                  backgroundColor: on ? p.violetSolid : p.inset,
                  boxShadow: `0px 4px 0px 0px ${on ? p.primaryLip : p.violetSoft}`,
                  transform: [{ scale: pressed ? 0.95 : 1 }],
                },
              ]}
            >
              <Text style={[styles.periodText, { color: on ? "#fff" : p.inkSoft }]}>{PERIOD_META[key].label}</Text>
            </Pressable>
          );
        })}
      </View>

      {data ? (
        <>
          <Recap
            period={period}
            stats={data.stats}
            report={data.report}
            offline={status === "offline"}
            onWrite={() => writeRecap({ context: data.context, signature: data.signature, periodStart: data.periodStart, today })}
          />

          <Sticker tint="peach">
            <StickerHeading emoji="🔢" title="The numbers behind it" />
            <View style={styles.magnets}>
              <Magnet
                label="Avg energy"
                emoji="🔥"
                value={data.current.avgCalories.toLocaleString()}
                hint={`goal ${(data.current.avgTarget || data.targets.calories).toLocaleString()}`}
                color={p.peach}
              />
              <Magnet
                label="Avg protein"
                emoji="💪"
                value={`${data.current.avgProtein}g`}
                hint={
                  data.previous.daysLogged
                    ? `${data.stats.proteinDelta >= 0 ? "▲" : "▼"} ${Math.abs(data.stats.proteinDelta)}g`
                    : "no prior period"
                }
                color={p.mint}
              />
              <Magnet
                label="Logged"
                emoji="📖"
                value={`${data.current.daysLogged}/${data.current.totalDays}`}
                hint={`${Math.round((data.current.daysLogged / data.current.totalDays) * 100)}% covered`}
                color={p.sky}
              />
              <Magnet
                label="In the band"
                emoji="🎯"
                value={`${Math.round(data.current.consistency * 100)}%`}
                hint={`${data.current.onTargetDays} days`}
                color={p.violet}
              />
              <Magnet
                label="Weight"
                emoji="⚖️"
                value={
                  data.stats.weightDelta === null
                    ? "—"
                    : `${data.stats.weightDelta > 0 ? "+" : "−"}${Math.abs(data.stats.weightDelta)} kg`
                }
                hint={data.latestWeight ? `now ${formatWeight(data.latestWeight.weightKg, data.profile.units)}` : "no readings"}
                color={data.stats.weightDelta === null ? undefined : data.stats.weightDelta < 0 ? p.mint : p.peach}
              />
            </View>
            <Label style={{ marginTop: 20, marginBottom: 12 }}>Every day in this window</Label>
            <WeekStrip series={data.series} onOpen={(iso) => router.navigate({ pathname: "/journal", params: { d: iso } })} />
          </Sticker>

          <SugarSources
            sources={data.sugar}
            avgSugar={data.current.avgSugar}
            ceiling={data.current.avgSugarTarget || data.targets.sugar}
            daysOver={data.current.daysOverSugar}
            daysLogged={data.current.daysLogged}
            days={length}
          />

          <Sticker tint="sun" tilt={-0.6}>
            <StickerHeading emoji="🔥" title="Streaks" />
            <StreakTiles streaks={data.streaks} />
          </Sticker>

          <Sticker tilt={0.4}>
            <StickerHeading emoji="🏅" title="Sticker book" hint={`${data.unlocked.size} of ${data.total} collected`} />
            <AchievementGrid unlocked={data.unlocked} />
          </Sticker>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  periods: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  period: { borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10 },
  periodText: { fontFamily: FONT.bodyBold, fontSize: 14 },
  magnets: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
});
