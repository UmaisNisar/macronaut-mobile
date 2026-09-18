import { FlexWidget, TextWidget, type ColorProp } from "react-native-android-widget";

import { fill, headline, type WidgetSnapshot } from "@/lib/widget-data";

/**
 * The Android home-screen widget: calories left today, the jar as a bar, and
 * protein. A tap opens the app on the composer.
 *
 * Android draws it from a description, not a live view, so this is redrawn
 * whenever the numbers change (lib/widgets.ts) and every half hour by the
 * system (the task handler in widgets/android-task.ts), which is also when a
 * new day resets it.
 */

const LINK = { clickAction: "OPEN_URI", clickActionData: { uri: "macronautmobile://log" } } as const;

const LIGHT = { background: "#F7F5FF", ink: "#2E2545", soft: "#6B6186", violet: "#6A4EF0", track: "#E4DEFF" } as const;
const DARK = { background: "#1E1830", ink: "#F4F0FF", soft: "#B8AEDB", violet: "#9C88FF", track: "#3A3156" } as const;
const PEACH: ColorProp = "#FF8A5B";
const MINT: ColorProp = "#2BB673";

function Bar({ share, color, track }: { share: number; color: ColorProp; track: ColorProp }) {
  // Two weighted halves: Android widgets have no percentage widths.
  const done = Math.round(share * 100);
  return (
    <FlexWidget style={{ flexDirection: "row", width: "match_parent", height: 8, borderRadius: 4, backgroundColor: track, overflow: "hidden" }}>
      {done > 0 ? <FlexWidget style={{ flex: done, height: "match_parent", backgroundColor: color, borderRadius: 4 }} /> : null}
      {done < 100 ? <FlexWidget style={{ flex: 100 - done, height: "match_parent" }} /> : null}
    </FlexWidget>
  );
}

function Layout({ snapshot, colors }: { snapshot: WidgetSnapshot | null; colors: typeof LIGHT | typeof DARK }) {
  if (!snapshot) {
    return (
      <FlexWidget {...LINK} style={{ width: "match_parent", height: "match_parent", backgroundColor: colors.background, borderRadius: 22, padding: 16, justifyContent: "center" }}>
        <TextWidget text="🍓 Macronaut" style={{ fontSize: 14, color: colors.soft, fontWeight: "600" }} />
        <TextWidget text="Open the app to sign in" style={{ fontSize: 16, color: colors.ink, fontWeight: "bold", marginTop: 6 }} />
      </FlexWidget>
    );
  }
  const { value, label } = headline(snapshot);
  const over = label === "kcal over";
  const protein = snapshot.proteinTarget > 0 ? Math.min(1, snapshot.protein / snapshot.proteinTarget) : 0;
  return (
    <FlexWidget
      {...LINK}
      accessibilityLabel={`${value} ${label} today. Protein ${snapshot.protein} of ${snapshot.proteinTarget} grams. Tap to log a meal.`}
      style={{ width: "match_parent", height: "match_parent", backgroundColor: colors.background, borderRadius: 22, padding: 16, flexGap: 6 }}
    >
      <FlexWidget style={{ flexDirection: "row", width: "match_parent", justifyContent: "space-between" }}>
        <TextWidget text="🍓 Today" style={{ fontSize: 13, color: colors.soft, fontWeight: "600" }} />
        <TextWidget text="Tap to log +" style={{ fontSize: 13, color: colors.violet, fontWeight: "600" }} />
      </FlexWidget>
      <TextWidget text={value.toLocaleString("en-US")} style={{ fontSize: 30, color: over ? PEACH : colors.ink, fontWeight: "bold" }} />
      <TextWidget
        text={over ? "kcal over" : `kcal left of ${snapshot.target.toLocaleString("en-US")}`}
        style={{ fontSize: 13, color: colors.soft, fontWeight: "500" }}
      />
      <Bar share={fill(snapshot)} color={over ? PEACH : colors.violet} track={colors.track} />
      <TextWidget text={`💪 Protein ${snapshot.protein} / ${snapshot.proteinTarget} g`} style={{ fontSize: 12, color: colors.soft, fontWeight: "600", marginTop: 4 }} />
      <Bar share={protein} color={MINT} track={colors.track} />
    </FlexWidget>
  );
}

/** Both schemes: Android picks the one the home screen is in. */
export function todayAndroid(snapshot: WidgetSnapshot | null) {
  return { light: <Layout snapshot={snapshot} colors={LIGHT} />, dark: <Layout snapshot={snapshot} colors={DARK} /> };
}
