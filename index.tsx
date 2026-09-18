// The phone's entry: expo-router's own. The web build has index.web.tsx,
// which has to load Skia's WebAssembly before the app can draw anything.
// Background work is defined before anything else, so a wake with no
// screen finds it (see src/lib/background.ts).
import "@/lib/background";
import "expo-router/entry";
