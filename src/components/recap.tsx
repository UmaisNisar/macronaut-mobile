import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, FadeOut, useAnimatedStyle } from "react-native-reanimated";

import { Label, PrimaryButton, Sticker } from "@/components/kit";
import { Momo } from "@/components/momo";
import { mix } from "@/lib/color";
import { kf, useLoop, useStill } from "@/lib/motion";
import type { RecapStats } from "@/lib/recap";
import type { AiPeriodReport, ReportPeriod } from "@/lib/schemas";
import { FONT, useTheme, type Palette, type Tint } from "@/lib/theme";

/**
 * The recap — the website's WeeklyRecap. Opening Insights only looks for a
 * review; writing one is something you ask for. Once there is one it plays
 * as slides (tap to skip ahead), then settles into Momo's write-up.
 */

type Slide = { key: string; lead: string; big?: string; suffix?: string; sub?: string; emoji: string; tint: Tint };

const GRADE: Record<AiPeriodReport["grade"], { color: (p: Palette) => string; copy: string }> = {
  A: { color: (p) => p.mint, copy: "Clearly improving" },
  B: { color: (p) => p.sky, copy: "Holding steady" },
  C: { color: (p) => p.sun, copy: "Drifting a little" },
  D: { color: (p) => p.violet, copy: "Not much data yet" },
};

function slidesFor(stats: RecapStats, period: ReportPeriod): Slide[] {
  const days = period.replace("d", "");
  const slides: Slide[] = [
    { key: "intro", lead: "Your recap is ready…", emoji: "👀", tint: "violet", sub: `The last ${days} days, all in one place.` },
    {
      key: "logged",
      lead: "You logged food on",
      big: String(stats.daysLogged),
      suffix: ` of ${stats.totalDays} days`,
      emoji: "📖",
      tint: "violet",
      sub: stats.daysLogged >= stats.totalDays * 0.8 ? "That is genuinely consistent." : "Every logged day makes the picture sharper.",
    },
    {
      key: "protein",
      lead: "Protein averaged",
      big: String(Math.round(stats.avgProtein)),
      suffix: "g a day",
      emoji: "💪",
      tint: "mint",
      sub:
        stats.proteinDelta > 2
          ? `Up ${Math.round(stats.proteinDelta)}g on the period before 🎉`
          : stats.proteinDelta < -2
            ? `Down ${Math.abs(Math.round(stats.proteinDelta))}g — worth rebuilding.`
            : "Right about where it was before.",
    },
    {
      key: "band",
      lead: "You stayed in your calorie band",
      big: String(stats.onTargetDays),
      suffix: ` of ${stats.totalDays} days`,
      emoji: "🎯",
      tint: "peach",
      sub: `Averaging ${stats.avgCalories.toLocaleString()} kcal against a ${stats.avgTarget.toLocaleString()} target.`,
    },
  ];
  if (stats.weightDelta !== null) {
    slides.push({ key: "weight-tease", lead: "And the scale?", emoji: "🥁", tint: "sun", sub: "Drumroll…" });
    slides.push({
      key: "weight",
      lead: stats.weightDelta < 0 ? "You're down" : stats.weightDelta > 0 ? "You're up" : "Dead level at",
      big: `${stats.weightDelta > 0 ? "+" : stats.weightDelta < 0 ? "−" : ""}${Math.abs(stats.weightDelta)} kg`,
      emoji: stats.weightDelta < 0 ? "🎉" : "📊",
      tint: stats.weightDelta < 0 ? "mint" : "sky",
      sub: stats.weightDelta < 0 ? "Across this window. That is real." : "One window is noise — the long line is what counts.",
    });
  }
  return slides;
}

export function Recap({
  period,
  stats,
  report,
  offline,
  onWrite,
}: {
  period: ReportPeriod;
  stats: RecapStats;
  report: AiPeriodReport | null;
  offline: boolean;
  onWrite: () => Promise<string | null>;
}) {
  const p = useTheme();
  const still = useStill();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [stage, setStage] = useState<"idle" | "playing" | "done">("idle");
  const [slide, setSlide] = useState(0);
  const slides = slidesFor(stats, period);
  const days = period.replace("d", "");

  // A different period starts from its own beginning.
  useEffect(() => {
    setStage("idle");
    setSlide(0);
    setProblem(null);
  }, [period]);

  const run = async () => {
    setPending(true);
    setProblem(await onWrite());
    setPending(false);
  };

  const advance = useCallback(() => {
    if (slide >= slides.length - 1) setStage("done");
    else setSlide((s) => s + 1);
  }, [slide, slides.length]);

  useEffect(() => {
    if (stage !== "playing") return;
    const id = setTimeout(advance, still ? 500 : 2300);
    return () => clearTimeout(id);
  }, [stage, slide, advance, still]);

  if (pending && !report) {
    return (
      <Sticker tint="violet">
        <View style={{ alignItems: "center", gap: 12 }}>
          <Momo mood="thinking" size={82} />
          <Label>Reading back your last {days} days…</Label>
        </View>
      </Sticker>
    );
  }

  if (!report) {
    const nothingLogged = stats.daysLogged === 0;
    return (
      <Sticker tint="violet">
        <View style={styles.says}>
          <Momo mood="curious" size={82} bare />
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: p.ink }]}>{nothingLogged ? "Nothing to recap yet 🌱" : "Want your recap? ✨"}</Text>
            <Text style={[styles.body, { color: p.inkSoft }]}>
              {problem ??
                (nothingLogged
                  ? "Log a few days and I'll turn them into a proper little recap — wins, wobbles and a mission for next week."
                  : `I'll read back your last ${days} days and write it up — wins, wobbles and a mission for next week.`)}
            </Text>
          </View>
        </View>
        {!nothingLogged ? (
          <View style={{ marginTop: 16 }}>
            <PrimaryButton label="✨ Write my recap" onPress={() => void run()} disabled={offline} />
            {offline ? <Text style={[styles.note, { color: p.inkSoft }]}>Writing one needs a connection.</Text> : null}
          </View>
        ) : null}
      </Sticker>
    );
  }

  if (stage === "playing") {
    const s = slides[Math.min(slide, slides.length - 1)];
    return (
      <Pressable onPress={advance} accessibilityRole="button" accessibilityLabel="Next">
        <Sticker tint={s.tint} style={styles.stage}>
          <View style={styles.pips}>
            {slides.map((_, i) => (
              <View key={i} style={[styles.pip, { backgroundColor: mix(p.inset, 70, p.card) }]}>
                <View style={{ height: "100%", width: i <= slide ? "100%" : "0%", backgroundColor: p.violet }} />
              </View>
            ))}
          </View>
          <Animated.View key={s.key} entering={still ? undefined : FadeInDown.duration(400)} exiting={FadeOut.duration(200)} style={styles.slide}>
            <Text style={styles.slideEmoji}>{s.emoji}</Text>
            <Text style={[styles.lead, { color: p.ink }]}>{s.lead}</Text>
            {s.big ? (
              <Text style={[styles.big, { color: p.violet }]}>
                {s.big}
                {s.suffix ? <Text style={[styles.suffix, { color: p.inkSoft }]}>{s.suffix}</Text> : null}
              </Text>
            ) : null}
            {s.sub ? <Text style={[styles.sub, { color: p.inkSoft }]}>{s.sub}</Text> : null}
          </Animated.View>
          <Label style={styles.skip}>tap to skip ahead</Label>
        </Sticker>
      </Pressable>
    );
  }

  if (stage === "idle") {
    return (
      <Sticker tint="violet">
        <View style={{ alignItems: "center", gap: 16 }}>
          <Bob>
            <Momo mood="excited" size={110} />
          </Bob>
          <View style={{ alignItems: "center" }}>
            <Text style={[styles.h2, { color: p.ink }]}>Your recap is ready… 👀</Text>
            <Text style={[styles.body, { color: p.inkSoft, textAlign: "center" }]}>The last {days} days, one slide at a time.</Text>
          </View>
          <View style={{ alignSelf: "stretch" }}>
            <PrimaryButton
              label="✨ Open my recap"
              onPress={() => {
                setSlide(0);
                setStage("playing");
              }}
            />
          </View>
          <Pressable onPress={() => setStage("done")} accessibilityRole="button">
            <Label style={{ color: p.violet, textDecorationLine: "underline" }}>or just show me the summary</Label>
          </Pressable>
        </View>
      </Sticker>
    );
  }

  const grade = GRADE[report.grade];
  const gradeColor = grade.color(p);
  return (
    <Sticker tint="violet">
      <View style={styles.head}>
        <Label>Momo’s write-up</Label>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Pressable
            onPress={() => {
              setSlide(0);
              setStage("playing");
            }}
            accessibilityRole="button"
            style={[styles.replay, { backgroundColor: p.inset }]}
          >
            <Label style={{ fontSize: 9 }}>▶ replay</Label>
          </Pressable>
          <Pressable
            onPress={() => void run()}
            disabled={pending || offline}
            accessibilityRole="button"
            accessibilityLabel="Rewrite this recap"
            hitSlop={8}
            style={{ opacity: pending || offline ? 0.4 : 1 }}
          >
            {pending ? <ActivityIndicator size="small" color={p.violet} /> : <Text style={[styles.again, { color: p.inkSoft }]}>↻</Text>}
          </Pressable>
        </View>
      </View>

      <View style={styles.gradeRow}>
        <View style={[styles.grade, { backgroundColor: p.inset, boxShadow: `0px 3px 0px 0px ${mix(gradeColor, 34, p.card)}` }]} accessibilityLabel={grade.copy}>
          <Text style={[styles.gradeLetter, { color: gradeColor }]}>{report.grade}</Text>
          <Label style={{ fontSize: 7 }}>grade</Label>
        </View>
        <Text style={[styles.h2, { color: p.ink, flex: 1, paddingTop: 4 }]}>{report.title}</Text>
      </View>

      <Text style={[styles.body, { color: p.inkSoft, marginTop: 12 }]}>{report.summary}</Text>

      <View style={{ gap: 12, marginTop: 20 }}>
        <List title="Biggest wins" emoji="🌟" items={report.wins} lip={p.mintSoft} />
        <List title="What to nudge" emoji="🔧" items={report.improvements} lip={p.peachSoft} />
      </View>

      {report.mission ? (
        <View style={[styles.mission, { backgroundColor: p.inset, boxShadow: `0px 3px 0px 0px ${p.sunSoft}` }]}>
          <Text style={{ fontSize: 20 }}>🎯</Text>
          <View style={{ flex: 1 }}>
            <Label style={{ color: p.sun }}>Next mission</Label>
            <Text style={[styles.missionText, { color: p.ink }]}>{report.mission}</Text>
          </View>
        </View>
      ) : null}
      {problem ? <Text style={[styles.note, { color: p.inkSoft }]}>{problem}</Text> : null}
    </Sticker>
  );
}

function Bob({ children }: { children: React.ReactNode }) {
  const still = useStill();
  const t = useLoop(3, !still);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: kf([0, -10, 0], t.value) }, { rotate: `${kf([-2, 2, -2], t.value)}deg` }],
  }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

function List({ title, emoji, items, lip }: { title: string; emoji: string; items: string[]; lip: string }) {
  const p = useTheme();
  if (!items.length) return null;
  return (
    <View style={[styles.list, { backgroundColor: p.inset, boxShadow: `0px 3px 0px 0px ${lip}` }]}>
      <Label style={{ marginBottom: 8 }}>
        {emoji} {title}
      </Label>
      {items.map((item, i) => (
        <Text key={i} style={[styles.item, { color: p.inkSoft }]}>
          · {item}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  says: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  title: { fontFamily: FONT.display, fontSize: 17, lineHeight: 22 },
  h2: { fontFamily: FONT.display, fontSize: 20, lineHeight: 25 },
  body: { fontFamily: FONT.bodySemi, fontSize: 14, lineHeight: 21, marginTop: 4 },
  note: { fontFamily: FONT.body, fontSize: 12, marginTop: 10, textAlign: "center" },
  stage: { minHeight: 320, overflow: "hidden", padding: 24 },
  pips: { position: "absolute", left: 24, right: 24, top: 16, flexDirection: "row", gap: 6 },
  pip: { flex: 1, height: 6, borderRadius: 3, overflow: "hidden" },
  slide: { minHeight: 260, alignItems: "center", justifyContent: "center", paddingTop: 24 },
  slideEmoji: { fontSize: 48 },
  lead: { fontFamily: FONT.display, fontSize: 18, textAlign: "center", marginTop: 16 },
  big: { fontFamily: FONT.display, fontSize: 48, lineHeight: 52, marginTop: 4, textAlign: "center" },
  suffix: { fontFamily: FONT.display, fontSize: 20 },
  sub: { fontFamily: FONT.bodySemi, fontSize: 14, lineHeight: 20, marginTop: 12, textAlign: "center", maxWidth: 320 },
  skip: { position: "absolute", left: 0, right: 0, bottom: 16, textAlign: "center", fontSize: 9 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  replay: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  again: { fontFamily: FONT.bodyBold, fontSize: 18 },
  gradeRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  grade: { width: 64, height: 64, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  gradeLetter: { fontFamily: FONT.display, fontSize: 24, lineHeight: 26 },
  list: { borderRadius: 24, padding: 16 },
  item: { fontFamily: FONT.bodySemi, fontSize: 14, lineHeight: 20, marginTop: 4 },
  mission: { flexDirection: "row", alignItems: "flex-start", gap: 12, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 14, marginTop: 16 },
  missionText: { fontFamily: FONT.bodyBold, fontSize: 14, lineHeight: 20, marginTop: 2 },
});
