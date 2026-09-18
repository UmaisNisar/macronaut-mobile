import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";

import { JourneyPath } from "@/components/journey-path";
import { Label, Magnet, Squiggle, Sticker, StickerHeading } from "@/components/kit";
import { Screen } from "@/components/screen";
import { WeekStrip } from "@/components/week-strip";
import { WeighIn } from "@/components/weigh-in";
import { WeightChart } from "@/components/weight-chart";
import { WeightLogList } from "@/components/weight-log-list";
import { mix } from "@/lib/color";
import { useLocal, useLocalData } from "@/lib/data/local-data";
import { todayIso } from "@/lib/date";
import { loadJourney, PERIODS, RANGES, type JourneyScreen } from "@/lib/journey";
import { formatWeight, formatWeightDelta, round } from "@/lib/nutrition";
import { FONT, useTheme } from "@/lib/theme";

/**
 * Journey — the website's /progress: the road to the goal weight, the line,
 * whether the last stretch beat the one before it, and every weigh-in.
 */
export default function Journey() {
  const today = todayIso();
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>(PERIODS[1]);
  const [range, setRange] = useState<(typeof RANGES)[number]>(RANGES[0]);
  const [weighing, setWeighing] = useState(false);
  const { logWeight, askWeightCoach } = useLocalData();
  const { value: data } = useLocal(
    (db) => loadJourney(db, { today, periodDays: period.days, rangeDays: range.days }),
    `${period.key}|${range.key}`,
  );

  return (
    <Screen label="Where you’re headed" title="Your journey 🚀">
      {data ? (
        <>
          <WeighInButton onPress={() => setWeighing(true)} />
          <Body data={data} period={period} range={range} onPeriod={setPeriod} onRange={setRange} />
          <WeighIn
            open={weighing}
            onClose={() => setWeighing(false)}
            today={today}
            units={data.profile.units}
            currentKg={data.journey.currentKg}
            onSave={logWeight}
            onAsk={askWeightCoach}
          />
        </>
      ) : null}
    </Screen>
  );
}

function WeighInButton({ onPress }: { onPress: () => void }) {
  const p = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.weighIn,
        { borderColor: mix(p.violet, 35, p.inset), backgroundColor: p.inset, transform: [{ translateY: pressed ? 2 : 0 }] },
      ]}
    >
      <Text style={[styles.weighInText, { color: p.ink }]}>⚖️ Weigh in</Text>
    </Pressable>
  );
}

function Chips<T extends { key: string; label: string }>({
  items,
  active,
  onPick,
  muted,
}: {
  items: readonly T[];
  active: T;
  onPick: (item: T) => void;
  muted?: boolean;
}) {
  const p = useTheme();
  return (
    <View style={styles.chips}>
      {items.map((item) => {
        const on = item.key === active.key;
        return (
          <Pressable
            key={item.key}
            onPress={() => onPick(item)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={[styles.chip, { backgroundColor: on ? p.violetSolid : muted ? p.muted : p.inset }]}
          >
            <Text style={[styles.chipText, { color: on ? "#fff" : p.inkSoft }]}>{item.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Body({
  data,
  period,
  range,
  onPeriod,
  onRange,
}: {
  data: JourneyScreen;
  period: (typeof PERIODS)[number];
  range: (typeof RANGES)[number];
  onPeriod: (p: (typeof PERIODS)[number]) => void;
  onRange: (r: (typeof RANGES)[number]) => void;
}) {
  const p = useTheme();
  const { removeWeight } = useLocalData();
  const { journey, profile, stats } = data;
  const units = profile.units;

  return (
    <>
      <Sticker tint="mint" style={{ overflow: "hidden" }}>
        <JourneyPath journey={journey} units={units} />
        <Squiggle />
        <View style={styles.three}>
          <Magnet label="Now" emoji="🧍" value={formatWeight(journey.currentKg, units)} color={p.violet} style={styles.third} />
          <Magnet label="To go" emoji="🛣️" value={formatWeight(journey.remainingKg, units)} style={styles.third} />
          <Magnet
            label="Pace"
            emoji="⏱️"
            value={stats.ratePerWeek === null ? "—" : formatWeightDelta(stats.ratePerWeek, units)}
            hint="per week"
            style={styles.third}
          />
        </View>
        {journey.weeksLeft && !journey.reachedGoal ? (
          <Text style={[styles.body, { color: p.inkSoft }]}>
            At the pace your readings actually show, you’d get there in about{" "}
            <Text style={{ fontFamily: FONT.bodyBold, color: p.ink }}>{Math.ceil(journey.weeksLeft)} weeks</Text>. That number
            moves every time you log, which is the whole point.
          </Text>
        ) : null}
      </Sticker>

      <Sticker>
        <StickerHeading emoji="📈" title="The line" hint="Wobbles are normal. Watch the direction." />
        <Chips items={RANGES} active={range} onPick={onRange} muted />
        <View style={{ height: 12 }} />
        <WeightChart points={data.chart} targetKg={profile.targetWeightKg} units={units} />
      </Sticker>

      <Sticker tint="violet">
        <StickerHeading
          emoji="🤔"
          title="Am I actually improving?"
          hint={`Last ${period.days} days vs the ${period.days} before`}
        />
        <Chips items={PERIODS} active={period} onPick={onPeriod} />
        <View style={{ gap: 10, marginTop: 14 }}>
          {data.insights.map((insight) => {
            const tone = insight.direction === "good" ? p.mint : insight.direction === "bad" ? p.peach : p.violet;
            const lip = insight.direction === "good" ? p.mintSoft : insight.direction === "bad" ? p.peachSoft : p.violetSoft;
            return (
              <View key={insight.id} style={[styles.insight, { backgroundColor: p.inset, boxShadow: `0px 3px 0px 0px ${lip}` }]}>
                <Text style={{ fontSize: 20 }}>{insight.icon}</Text>
                <View style={{ flex: 1, minWidth: 0 }}>
                  {insight.metric ? <Text style={[styles.metric, { color: tone }]}>{insight.metric}</Text> : null}
                  <Text style={[styles.insightText, { color: p.inkSoft }]}>{insight.text}</Text>
                </View>
              </View>
            );
          })}
        </View>

        <Squiggle />

        <View style={styles.tableHead}>
          <Label style={styles.what}>What</Label>
          <Label style={styles.num}>Now</Label>
          <Label style={styles.num}>Change</Label>
        </View>
        {data.comparisons.map((row) => {
          const improved = row.invert ? row.delta < 0 : row.delta > 0;
          const worse = row.invert ? row.delta > 0 : row.delta < 0;
          return (
            <View key={row.label} style={[styles.tableRow, { borderTopColor: p.track }]}>
              <Text style={[styles.what, styles.cellLabel, { color: p.inkSoft }]}>{row.label}</Text>
              <Text style={[styles.num, styles.cell, { color: p.ink }]}>{row.now}</Text>
              <Text style={[styles.num, styles.cell, { color: improved ? p.mint : worse ? p.peach : p.inkSoft }]}>
                {row.delta === 0 ? "—" : `${row.delta > 0 ? "+" : "−"}${Math.abs(round(row.delta, 1))}`}
              </Text>
            </View>
          );
        })}

        <Squiggle />

        <Label style={{ marginBottom: 12 }}>Every day in this window</Label>
        <WeekStrip series={data.series} onOpen={(iso) => router.navigate({ pathname: "/journal", params: { d: iso } })} />
      </Sticker>

      <Sticker tint="sky">
        <StickerHeading
          emoji="⚖️"
          title="Weigh-ins"
          hint={`${data.weights.length} reading${data.weights.length === 1 ? "" : "s"} so far`}
        />
        <WeightLogList
          logs={data.weights}
          units={units}
          today={data.today}
          unsynced={data.outbox.weighIns}
          onRemove={(date) => void removeWeight(date)}
        />
      </Sticker>
    </>
  );
}

const styles = StyleSheet.create({
  weighIn: { alignSelf: "flex-start", borderWidth: 2, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10, marginTop: -4 },
  weighInText: { fontFamily: FONT.bodyBold, fontSize: 15 },
  three: { flexDirection: "row", gap: 8 },
  third: { flexBasis: 0, flexGrow: 1, paddingHorizontal: 10 },
  body: { fontFamily: FONT.bodySemi, fontSize: 14, lineHeight: 21, marginTop: 16 },
  chips: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  chip: { minHeight: 44, justifyContent: "center", borderRadius: 999, paddingHorizontal: 14 },
  chipText: { fontFamily: FONT.bodyBold, fontSize: 12 },
  insight: { flexDirection: "row", alignItems: "flex-start", gap: 12, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 14 },
  metric: { fontFamily: FONT.display, fontSize: 18, lineHeight: 20 },
  insightText: { fontFamily: FONT.bodySemi, fontSize: 14, lineHeight: 20, marginTop: 4 },
  tableHead: { flexDirection: "row", paddingBottom: 8 },
  tableRow: { flexDirection: "row", borderTopWidth: 1, paddingVertical: 10 },
  what: { flex: 1.6, fontSize: 9 },
  num: { flex: 1, textAlign: "right", fontSize: 9 },
  cellLabel: { fontFamily: FONT.bodyBold, fontSize: 14 },
  cell: { fontFamily: FONT.display, fontSize: 14 },
});
