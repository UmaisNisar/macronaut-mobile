import "@expo/metro-runtime";
import { App } from "expo-router/build/qualified-entry";
import { renderRootComponent } from "expo-router/build/renderRootComponent";
import { LoadSkiaWeb } from "@shopify/react-native-skia/lib/module/web";
import { enableScreens } from "react-native-screens";

/*
 * The web build only. On a phone Skia is native code; in a browser it is
 * CanvasKit, a WebAssembly build of the same library, and every canvas in the
 * app needs it loaded before the first render. The file is copied into
 * public/ on install (see "postinstall"), so it is served from the root.
 */
/*
 * Tabs keep every visited screen mounted. A phone detaches the ones not on
 * show; a browser only does if screens are switched on, and without it the
 * tab behind shows through the transparent page.
 */
enableScreens(true);

LoadSkiaWeb({ locateFile: (file: string) => `/${file}` }).then(() => {
  renderRootComponent(App);
});
