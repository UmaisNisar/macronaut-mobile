# Macronaut — native

A ground-up React Native rewrite of [Macronaut](https://macronaut-lemon.vercel.app),
for Google Play and the App Store. Expo, TypeScript, expo-router.

## How this relates to the web app

It doesn't, at the code level — and that is deliberate.

The web app stays exactly as it is, in its own repository, for private daily
use. This project is a **separate app with its own copy** of the rules: no
shared package, no monorepo, no dependency between the two. Either can change
without the other's build breaking.

What is shared is the **specification**. `src/lib` holds the app's rules —
targets, the day score, streaks, the week budget, the offline estimator and its
food table — carried over from the website unchanged, along with the tests that
pin them down. If the two ever disagree about what 2,126 kcal and 132 g of
protein amount to, a test says so.

| Ported here | Left behind |
| --- | --- |
| Targets, journey and scoring (`lib/nutrition`) | Every screen: HTML, CSS, SVG |
| Streaks, series, week budget (`lib/insights`) | Server actions and Postgres queries |
| Before-you-eat verdicts (`lib/verdict`) | The Gemini client and key vault |
| Offline estimator + ~130-food table (`lib/ai`) | Service worker, web push, PWA manifest |
| Achievements, schemas, dates, emoji | |

Anything that touches a secret — the Gemini key, the daily budget, the model
fallback chain — stays server-side and will be reached over HTTP. A phone can
never be trusted with it.

## Where it is

The spine: the rules run on the device, proved by the one screen in
`src/app/index.tsx`, which computes real targets, a real estimate and a real
week budget rather than displaying constants.

```bash
npm test         # 122 tests, carried over from the website
npm run typecheck
npm start        # Expo dev server; press a for Android
```

## What comes next

1. **Supabase**: sign-in and the same tables the website reads, through the
   JavaScript client. Row-level security already scopes every row to its owner.
2. **Local-first storage**: SQLite on the device, syncing in the background.
   This is the real reason for a native app — screens that are instant and work
   with no signal, rather than a server round trip per tab.
3. **The look**: the jar, Momo and the sticker cards, drawn with Skia.
4. **Native where the web struggled**: ML Kit for barcodes, push through FCM
   and APNs.
5. **Release**: EAS builds, including iOS from Windows.
