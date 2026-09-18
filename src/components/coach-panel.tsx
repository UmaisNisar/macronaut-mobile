import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { Label, Sticker, verticalGradient } from "@/components/kit";
import { Momo, type Mood } from "@/components/momo";
import { mix } from "@/lib/color";
import type { AiCoachNote, CoachTone } from "@/lib/schemas";
import type { DayCoach } from "@/lib/today";
import { FONT, useTheme, type Tint } from "@/lib/theme";

/**
 * "Your little coach says…" — the website's CoachPanel.
 *
 * Asks for a note by itself, once per version of the day, as the website
 * does: whenever there is food logged and the note on the day describes an
 * earlier version of it. While a new one is on its way the old note stays,
 * so the card never empties. With no signal the website's own template
 * stands in until there is one; it is not saved, so a real note replaces it.
 */

const TONE: Record<CoachTone, { mood: Mood; tint: Tint }> = {
  celebrate: { mood: "celebrating", tint: "mint" },
  steady: { mood: "idle", tint: "violet" },
  nudge: { mood: "curious", tint: "peach" },
  care: { mood: "caring", tint: "sky" },
};

export function CoachPanel({
  coach,
  offline,
  auto = true,
  onAsk,
}: {
  coach: DayCoach;
  offline: boolean;
  /** Past days do not spend a model call just because someone looked at them. */
  auto?: boolean;
  onAsk: (context: Extract<DayCoach, { hasEntries: true }>) => Promise<string | null>;
}) {
  const p = useTheme();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const requested = useRef<string | null>(null);

  const run = async () => {
    if (!coach.hasEntries) return;
    setPending(true);
    setProblem(await onAsk(coach));
    setPending(false);
  };

  const signature = coach.hasEntries ? coach.signature : null;
  const needs = auto && coach.hasEntries && coach.stale;
  useEffect(() => {
    if (!needs || offline || !signature || requested.current === signature) return;
    requested.current = signature;
    void run();
    // Once per version of the day; `run` reads the latest props itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needs, offline, signature]);

  if (!coach.hasEntries) {
    return (
      <Sticker tint="violet" style={{ padding: 16 }} inset={false}>
        <Says mood="curious" tint="violet" title="Psst… what did we eat today? 👀">
          Tell me up there and I’ll work out the numbers, then let you know how the day is actually going.
        </Says>
      </Sticker>
    );
  }

  // The kept note, even an out-of-date one, while a fresh one is coming;
  // the template when there is no signal to ask for one.
  const note: AiCoachNote | null = auto && coach.stale && offline ? coach.template : coach.note;
  const tone = TONE[note?.tone ?? "steady"];
  const loading = pending && !note;

  return (
    <Sticker tint={tone.tint} style={{ padding: 16 }} inset={false}>
      <View style={styles.head}>
        <Label>Your little coach says…</Label>
        <Pressable
          onPress={() => void run()}
          disabled={pending || offline}
          accessibilityRole="button"
          accessibilityLabel="Ask Momo again"
          hitSlop={10}
          style={[styles.again, { opacity: pending || offline ? 0.4 : 1 }]}
        >
          {pending ? <ActivityIndicator size="small" color={p.violet} /> : <Text style={[styles.againText, { color: p.inkSoft }]}>↻</Text>}
        </Pressable>
      </View>
      <Says
        mood={loading ? "thinking" : tone.mood}
        tint={tone.tint}
        title={loading ? undefined : note?.headline}
        footer={
          note?.nextMove && !loading ? (
            <View style={[styles.move, { backgroundColor: p.inset }]}>
              <Text style={[styles.moveText, { color: p.ink }]}>🎯 {note.nextMove}</Text>
            </View>
          ) : null
        }
      >
        {loading
          ? "Momo is thinking about your day…"
          : (note?.message ?? (auto ? "No note yet — tap ↻ to ask Momo." : "Nothing was said about this day."))}
      </Says>
      {!auto && !note && !pending ? (
        <Pressable
          onPress={() => void run()}
          disabled={offline}
          accessibilityRole="button"
          style={[styles.ask, { borderColor: mix(p.violet, 35, p.inset), backgroundColor: p.inset, opacity: offline ? 0.5 : 1 }]}
        >
          <Text style={[styles.askText, { color: p.ink }]}>Ask Momo about this day</Text>
        </Pressable>
      ) : null}
      {problem ? <Text style={[styles.problem, { color: p.inkSoft }]}>{problem}</Text> : null}
    </Sticker>
  );
}

/** The website's MomoSays: Momo, and a speech bubble with its tail towards him. */
function Says({
  mood,
  tint,
  title,
  children,
  footer,
}: {
  mood: Mood;
  tint: Tint;
  title?: string;
  children?: string;
  footer?: ReactNode;
}) {
  const p = useTheme();
  const s = p.tints[tint];
  return (
    <View style={styles.says}>
      <Momo mood={mood} size={78} bare />
      <View style={{ flex: 1, minWidth: 0, paddingTop: 8 }}>
        <View
          style={[
            styles.bubble,
            verticalGradient(s.top, s.bottom),
            { boxShadow: `0px 4px 0px 0px ${s.lip}, ${p.shadowSoft}` },
          ]}
        >
          <View style={[styles.tail, { backgroundColor: s.top }]} />
          {title ? <Text style={[styles.title, { color: p.ink }]}>{title}</Text> : null}
          {children ? (
            <Text style={[styles.message, { color: p.inkSoft, marginTop: title ? 6 : 0 }]}>{children}</Text>
          ) : null}
          {footer ? <View style={{ marginTop: 12 }}>{footer}</View> : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  again: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  againText: { fontFamily: FONT.bodyBold, fontSize: 18 },
  says: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  bubble: { borderRadius: 24, paddingHorizontal: 16, paddingVertical: 14 },
  tail: {
    position: "absolute",
    left: -10,
    top: 26,
    width: 22,
    height: 22,
    borderBottomLeftRadius: 6,
    transform: [{ rotate: "45deg" }],
  },
  title: { fontFamily: FONT.display, fontSize: 16, lineHeight: 21 },
  message: { fontFamily: FONT.body, fontSize: 14, lineHeight: 21 },
  move: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
  moveText: { fontFamily: FONT.bodyBold, fontSize: 14, lineHeight: 20 },
  ask: { alignSelf: "flex-start", marginTop: 12, borderWidth: 2, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  askText: { fontFamily: FONT.bodyBold, fontSize: 13 },
  problem: { fontFamily: FONT.body, fontSize: 12, marginTop: 10 },
});
