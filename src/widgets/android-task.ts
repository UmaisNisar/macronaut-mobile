import { Platform } from "react-native";

import { loadNative } from "@/lib/native";

/**
 * The Android widget's own redraws. The system asks — when the widget is
 * added, resized, and every half hour — by starting the app's JavaScript with
 * no screen; this answers from the last numbers the app saved, as they read
 * today (so midnight resets it). Registered from the entry file, before any
 * screen, because a redraw starts the app with none.
 */
if (Platform.OS === "android") {
  const android = loadNative(() => require("react-native-android-widget") as typeof import("react-native-android-widget"));
  android?.registerWidgetTaskHandler(async ({ widgetAction, renderWidget }) => {
    if (widgetAction === "WIDGET_DELETED" || widgetAction === "WIDGET_CLICK") return;
    const { storedSnapshot } = require("@/lib/widgets") as typeof import("@/lib/widgets");
    const { todayAndroid } = require("@/widgets/today-android") as typeof import("@/widgets/today-android");
    renderWidget(todayAndroid(await storedSnapshot()));
  });
}
