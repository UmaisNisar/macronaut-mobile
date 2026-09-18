import { StyleSheet, Text, View } from "react-native";

import { Label, Sticker, StickerHeading } from "@/components/kit";
import { ACHIEVEMENTS, type AchievementTier } from "@/lib/achievements";
import { shortDayLabel, type Iso } from "@/lib/date";
import type { SugarSource } from "@/lib/insights";
import { FONT, useTheme, type Palette } from "@/lib/theme";

/**
 * Two of Insights' cards, as the website draws them: where the sugar came
 * from, and the sticker book of badges.
 */

export function SugarSources({
  sources,
  avgSugar,
  ceiling,
  daysOver,
  daysLogged,
  days,
}: {
  sources: SugarSource[];
  avgSugar: number;
  ceiling: number;
  daysOver: number;
  daysLogged: number;
  days: number;
}) {
  const p = useTheme();
  if (!sources.length) {
    return (
      <Sticker tint="berry">
        <StickerHeading emoji="🍬" title="Where your sugar came from" />
        <Text style={[styles.body, { color: p.inkSoft }]}>
          Nothing with sugar in it logged over the last {days} days — or not enough detail to tell yet. Keep logging and
          this fills itself in.
        </Text>
      </Sticker>
    );
  }
  const over = ceiling > 0 && avgSugar > ceiling;
  return (
    <Sticker tint="berry">
      <StickerHeading emoji="🍬" title="Where your sugar came from" hint={`last ${days} days`} />
      <View style={styles.headline}>
        <Text style={[styles.big, { color: over ? p.peach : p.ink }]}>{avgSugar} g</Text>
        <Text style={[styles.per, { color: p.inkSoft }]}>a day{ceiling > 0 ? ` against a ${ceiling} g ceiling` : ""}</Text>
        {daysOver > 0 ? (
          <View style={[styles.over, { backgroundColor: p.inset }]}>
            <Text style={[styles.overText, { color: p.inkSoft }]}>
              over on {daysOver} of {daysLogged}
            </Text>
          </View>
        ) : null}
      </View>
      <View style={{ gap: 10 }}>
        {sources.map((source) => (
          <View key={source.name} style={styles.source}>
            <Text style={{ fontSize: 20 }}>{source.emoji}</Text>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={styles.sourceTop}>
                <Text numberOfLines={1} style={[styles.name, { color: p.ink, flex: 1 }]}>
                  {source.name}
                </Text>
                <Text numberOfLines={1} style={[styles.grams, { color: p.ink, flexShrink: 0 }]}>
                  {source.sugar} g
                </Text>
              </View>
              <View style={[styles.bar, { backgroundColor: p.muted }]}>
                <View style={{ height: "100%", borderRadius: 999, width: `${Math.max(4, Math.round(source.share * 100))}%`, backgroundColor: p.berry }} />
              </View>
              <Text style={[styles.share, { color: p.inkSoft }]}>
                {Math.round(source.share * 100)}% of your sugar{source.times > 1 ? ` · ${source.times} times` : ""}
              </Text>
            </View>
          </View>
        ))}
      </View>
      <Text style={[styles.note, { color: p.inkSoft, backgroundColor: p.inset }]}>
        These are <Text style={{ fontFamily: FONT.bodyBold }}>total</Text> sugars, so the fruit in your porridge and the
        lactose in milk are counted here alongside anything added. A high number is worth understanding, not worth
        panicking about.
      </Text>
    </Sticker>
  );
}

const TIER: Record<AchievementTier, { color: (p: Palette) => string; soft: (p: Palette) => string }> = {
  bronze: { color: (p) => p.peach, soft: (p) => p.peachSoft },
  silver: { color: (p) => p.sky, soft: (p) => p.skySoft },
  gold: { color: (p) => p.sun, soft: (p) => p.sunSoft },
};

export function AchievementGrid({ unlocked }: { unlocked: Map<string, Iso> }) {
  const p = useTheme();
  return (
    <View style={styles.grid}>
      {ACHIEVEMENTS.map((a) => {
        const on = unlocked.get(a.key);
        const tier = TIER[a.tier];
        return (
          <View
            key={a.key}
            style={[
              styles.badge,
              { backgroundColor: on ? p.inset : p.muted, opacity: on ? 1 : 0.85, boxShadow: on ? `0px 4px 0px 0px ${tier.soft(p)}` : undefined },
            ]}
          >
            <View style={[styles.medal, { backgroundColor: on ? tier.soft(p) : p.muted, opacity: on ? 1 : 0.45 }]}>
              <Text style={{ fontSize: on ? 24 : 14 }}>{on ? a.emoji : "🔒"}</Text>
            </View>
            <Text style={[styles.badgeName, { color: on ? p.ink : p.inkSoft }]}>{a.name}</Text>
            <Text style={[styles.badgeDesc, { color: p.inkSoft }]}>{a.description}</Text>
            {on ? <Label style={{ fontSize: 8, marginTop: 6, color: tier.color(p) }}>{shortDayLabel(on)}</Label> : null}
          </View>
        );
      })}
    </View>
  );
}

export function StreakTiles({ streaks }: { streaks: { logging: number; consistency: number; longestLogging: number; totalDaysLogged: number } }) {
  const p = useTheme();
  const tiles = [
    { emoji: "🔥", value: streaks.logging, label: "day streak" },
    { emoji: "🎯", value: streaks.consistency, label: "days in band" },
    { emoji: "🏆", value: streaks.longestLogging, label: "best ever" },
    { emoji: "📖", value: streaks.totalDaysLogged, label: "days total" },
  ];
  return (
    <View style={styles.grid}>
      {tiles.map((s) => (
        <View key={s.label} style={[styles.streak, { backgroundColor: p.inset }]}>
          <Text style={{ fontSize: 20 }}>{s.emoji}</Text>
          <Text style={[styles.streakValue, { color: p.ink }]}>{s.value}</Text>
          <Label style={{ fontSize: 8, marginTop: 4 }}>{s.label}</Label>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { fontFamily: FONT.bodySemi, fontSize: 14, lineHeight: 21, marginTop: 4 },
  headline: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 8, rowGap: 4, marginBottom: 16 },
  big: { fontFamily: FONT.display, fontSize: 30, lineHeight: 32 },
  per: { fontFamily: FONT.bodySemi, fontSize: 14 },
  over: { marginLeft: "auto", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 },
  overText: { fontFamily: FONT.bodyBold, fontSize: 12 },
  source: { flexDirection: "row", alignItems: "center", gap: 12 },
  sourceTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 12 },
  name: { flexShrink: 1, fontFamily: FONT.bodyBold, fontSize: 14 },
  grams: { fontFamily: FONT.display, fontSize: 14 },
  bar: { height: 8, borderRadius: 999, overflow: "hidden", marginTop: 6 },
  share: { fontFamily: FONT.bodySemi, fontSize: 11, marginTop: 4 },
  note: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, fontFamily: FONT.bodySemi, fontSize: 12, lineHeight: 18, marginTop: 16, overflow: "hidden" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  badge: { flexBasis: "46%", flexGrow: 1, alignItems: "center", borderRadius: 24, paddingHorizontal: 12, paddingVertical: 16 },
  medal: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  badgeName: { fontFamily: FONT.bodyBold, fontSize: 12, textAlign: "center", marginTop: 8 },
  badgeDesc: { fontFamily: FONT.bodySemi, fontSize: 11, lineHeight: 15, textAlign: "center", marginTop: 4 },
  streak: { flexBasis: "46%", flexGrow: 1, alignItems: "center", borderRadius: 24, paddingHorizontal: 14, paddingVertical: 12 },
  streakValue: { fontFamily: FONT.display, fontSize: 24, lineHeight: 26, marginTop: 4 },
});
