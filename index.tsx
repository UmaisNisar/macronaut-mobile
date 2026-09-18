// The phone's entry: expo-router's own. The web build has index.web.tsx,
// which has to load Skia's WebAssembly before the app can draw anything.
// Background work and the Android widget's redraws are defined before
// anything else, so a wake with no screen finds them.
import "@/lib/background";
import "@/widgets/android-task";
import "expo-router/entry";
