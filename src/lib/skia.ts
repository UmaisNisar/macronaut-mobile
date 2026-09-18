import { Skia, type SkPath } from "@shopify/react-native-skia";

/**
 * Skia paths from SVG path strings, built on first use and kept.
 *
 * Not at module load: in the web build Skia is WebAssembly that finishes
 * loading after the modules are evaluated, so a path made at import time
 * would be made before there is a Skia to make it. On a phone this is merely
 * a cache, so each shape is parsed once for the life of the app.
 */
const cache = new Map<string, SkPath>();

export function svgPath(d: string): SkPath {
  let path = cache.get(d);
  if (!path) {
    path = Skia.Path.MakeFromSVGString(d) ?? Skia.Path.Make();
    cache.set(d, path);
  }
  return path;
}
