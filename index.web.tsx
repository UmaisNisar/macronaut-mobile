import "@expo/metro-runtime";
import { App } from "expo-router/build/qualified-entry";
import { renderRootComponent } from "expo-router/build/renderRootComponent";
import { LoadSkiaWeb } from "@shopify/react-native-skia/lib/module/web";

/*
 * The web build only. On a phone Skia is native code; in a browser it is
 * CanvasKit, a WebAssembly build of the same library, and every canvas in the
 * app needs it loaded before the first render. The file is copied into
 * public/ on install (see "postinstall"), so it is served from the root.
 */
LoadSkiaWeb({ locateFile: (file: string) => `/${file}` }).then(() => {
  renderRootComponent(App);
});
