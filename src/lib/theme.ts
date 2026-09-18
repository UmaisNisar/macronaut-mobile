import { useColorScheme } from "react-native";

import { useAppearance } from "@/lib/appearance";

import { alpha, mix } from "@/lib/color";

/**
 * The website's design tokens, both themes, for React Native.
 *
 * Values are copied from the website's `globals.css` rather than chosen, so a
 * card on the phone is the card on the site. Where the site derives a colour
 * with `color-mix(in oklab, …)` — the tinted cards after dark, chips, badges —
 * `lib/color` does the same arithmetic, checked against Chrome's own output.
 *
 * The phone follows the system theme; there is no in-app toggle yet.
 */

export type Tint = "plain" | "violet" | "peach" | "mint" | "sky" | "sun" | "berry";

type Base = {
  background: string;
  ink: string;
  inkSoft: string;
  card: string;
  violet: string;
  violetSoft: string;
  /** Selected cells and the primary button: violet a step darker, on its own lip. */
  violetSolid: string;
  primaryLip: string;
  /** Text on a candy-coloured pill, the same in both themes. */
  onCandy: string;
  peach: string;
  peachSoft: string;
  mint: string;
  mintSoft: string;
  sky: string;
  skySoft: string;
  sun: string;
  sunSoft: string;
  leaf: string;
  leafSoft: string;
  berry: string;
  berrySoft: string;
  track: string;
  inset: string;
  lip: string;
  muted: string;
  destructive: string;
  peachText: string;
  sunText: string;
  mintText: string;
  momoBody: [string, string, string];
  momoShine: number;
  momoShadow: string;
  momoShadowOpacity: number;
  jarShine: number;
  jarPlate: string;
  jarPlateOpacity: number;
  jarLabel: string;
  jarLiquid: [string, string];
  jarLiquidOver: [string, string];
  jarMeniscus: string;
  jarBubble: string;
  blobs: [string, string, string, string];
  blobOpacity: number;
  doodleOpacity: number;
};

const LIGHT: Base = {
  background: "#f7f5ff",
  ink: "#2e2545",
  inkSoft: "#6f6689",
  card: "#ffffff",
  violet: "#7b61ff",
  violetSoft: "#e9e4ff",
  violetSolid: "#6a4ef0",
  primaryLip: "#4f36c4",
  onCandy: "#120c24",
  peach: "#ff9a5c",
  peachSoft: "#ffe6d6",
  mint: "#2fc79a",
  mintSoft: "#d2f6e9",
  sky: "#4fb8ff",
  skySoft: "#d9f0ff",
  sun: "#ffb627",
  sunSoft: "#fff0ce",
  leaf: "#86d14f",
  leafSoft: "#e7f8d8",
  berry: "#a855c7",
  berrySoft: "#f6e9fb",
  track: "#ece7ff",
  inset: "#ffffff",
  lip: "#e0d9ff",
  muted: "#f1eeff",
  destructive: "#f4557d",
  peachText: "#d2761f",
  sunText: "#8a6100",
  mintText: "#1e9a6e",
  momoBody: ["#e2d8ff", "#c4aeff", "#a98bff"],
  momoShine: 0.85,
  momoShadow: "#b7a6e8",
  momoShadowOpacity: 0.35,
  jarShine: 0.4,
  jarPlate: "#ffffff",
  jarPlateOpacity: 0.92,
  jarLabel: "#6f6689",
  jarLiquid: ["#ffd9a8", "#ff9a5c"],
  jarLiquidOver: ["#ffb07a", "#ff8a5c"],
  jarMeniscus: "#ffffff",
  jarBubble: "#ffffff",
  blobs: ["#e3d9ff", "#e4d8ff", "#d6f0ff", "#ffe8d2"],
  blobOpacity: 0.55,
  doodleOpacity: 0.28,
};

const DARK: Base = {
  background: "#131022",
  ink: "#f2effc",
  inkSoft: "#b1aad0",
  card: "#262042",
  violet: "#af9dff",
  violetSoft: "#3f3763",
  violetSolid: "#7059e0",
  primaryLip: "#4d3aa8",
  onCandy: "#120c24",
  peach: "#ffaa70",
  peachSoft: "#4c3b4e",
  mint: "#3fe0ab",
  mintSoft: "#334456",
  sky: "#67c6ff",
  skySoft: "#363e63",
  sun: "#ffc555",
  sunSoft: "#4c404d",
  leaf: "#9fe263",
  leafSoft: "#3c454e",
  berry: "#d6a1ec",
  berrySoft: "#463860",
  track: "#181432",
  inset: "#312a50",
  lip: "#1c1830",
  muted: "#2c2648",
  destructive: "#ff8098",
  peachText: "#ffaa70",
  sunText: "#ffc555",
  mintText: "#3fe0ab",
  momoBody: ["#a794e8", "#8975cf", "#7059b3"],
  momoShine: 0.3,
  momoShadow: "#0d0820",
  momoShadowOpacity: 0.5,
  jarShine: 0,
  jarPlate: "#171226",
  jarPlateOpacity: 0.85,
  jarLabel: "#e8e2f7",
  jarLiquid: ["#d8853a", "#8a3e19"],
  jarLiquidOver: ["#f26b3c", "#a32e15"],
  jarMeniscus: "#ffc98a",
  jarBubble: "#ffe3c0",
  blobs: ["#3a2f78", "#472f74", "#243d74", "#532e5c"],
  blobOpacity: 0.16,
  doodleOpacity: 0.12,
};

/** A sticker's surface: a top-to-bottom wash and the solid edge beneath it. */
export type Surface = { top: string; bottom: string; lip: string };

export type Palette = Base & {
  dark: boolean;
  tints: Record<Tint, Surface>;
  /** The soft glow under every sticker, as a CSS box-shadow. */
  shadowSoft: string;
};

// Daylight tints are literal values in the site's CSS; after dark they are
// mixed from the accent, so each theme is built the way the site builds it.
const LIGHT_TINTS: Record<Exclude<Tint, "plain">, { bottom: string; lip: string }> = {
  violet: { bottom: "#f7f5ff", lip: "#d7cdff" },
  peach: { bottom: "#fff7f1", lip: "#ffdcc4" },
  mint: { bottom: "#f1fdf9", lip: "#b9efdc" },
  sky: { bottom: "#f2fbff", lip: "#c2e7ff" },
  sun: { bottom: "#fffaee", lip: "#ffe1a0" },
  berry: { bottom: "#fdf6ff", lip: "#ecd4f5" },
};

function build(base: Base, dark: boolean): Palette {
  const tints = { plain: { top: base.card, bottom: base.card, lip: base.lip } } as Record<
    Tint,
    Surface
  >;
  for (const tint of Object.keys(LIGHT_TINTS) as Exclude<Tint, "plain">[]) {
    const accent = base[tint];
    tints[tint] = dark
      ? {
          top: mix(accent, 12, base.card),
          bottom: mix(accent, 4, base.card),
          lip: mix(accent, 16, "#1c1830"),
        }
      : { top: base.card, ...LIGHT_TINTS[tint] };
  }
  return {
    ...base,
    dark,
    tints,
    shadowSoft: dark
      ? "0px 14px 30px -18px rgba(6, 3, 18, 0.85)"
      : `0px 10px 30px -12px ${alpha("#7b61ff", 0.28)}`,
  };
}

export const PALETTES = { light: build(LIGHT, false), dark: build(DARK, true) } as const;

/** The palette in force: the one picked on You, or the phone's own setting. */
export function useTheme(): Palette {
  const system = useColorScheme();
  const picked = useAppearance();
  const dark = picked === "system" ? system === "dark" : picked === "dark";
  return dark ? PALETTES.dark : PALETTES.light;
}

/**
 * The ported rules name colours as CSS variables — `STATUS_META.great.token`
 * is `"var(--mint)"` — because they were written for the website. This turns
 * one into the colour it means in the current theme.
 */
export function tokenColor(p: Palette, token: string): string {
  const name = token.match(/^var\(--([a-z-]+)\)$/)?.[1];
  if (!name) return token;
  const key = name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()) as keyof Base;
  const value = p[key];
  return typeof value === "string" ? value : token;
}

/**
 * Font families, one per weight — React Native picks a font by family name,
 * not by `fontWeight`, so styles set one of these and never a weight.
 * Fredoka for headings and numbers, Nunito for everything else, as on the site.
 */
export const FONT = {
  display: "Fredoka_600SemiBold",
  displayBold: "Fredoka_700Bold",
  displayMedium: "Fredoka_500Medium",
  body: "Nunito_500Medium",
  bodyRegular: "Nunito_400Regular",
  bodySemi: "Nunito_600SemiBold",
  bodyBold: "Nunito_700Bold",
  bodyHeavy: "Nunito_800ExtraBold",
} as const;

/** The site's radii, in points (1rem = 16). */
export const RADIUS = { sticker: 36, flat: 28, lg: 22, md: 16, pill: 999 } as const;

/** The website's `EASE.glide`. */
export const GLIDE = [0.22, 1, 0.36, 1] as const;
