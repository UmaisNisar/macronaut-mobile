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

## How data moves

```
Supabase (same project as the website)
   │  data/api.ts      network only; returns Postgres rows untouched
   ▼
data/sync.ts           the last 42 days, re-pulled whole on each sync
   ▼
db/local.ts            SQLite on the phone; the window replaced in one transaction
   ▼
today.ts, screens      read the phone, never the network
```

- **Screens never wait on the network.** They read SQLite and render at once;
  a sync runs behind them — on sign-in, when the app returns to the
  foreground, and on pull-to-refresh — and they re-read when it lands.
- **Why replace instead of merge:** the shared database has no `updated_at` on
  meals, so the phone cannot ask what changed. Asking for the whole six-week
  window and making it match exactly catches edits and deletions made on the
  website, with no change to the website's schema.
- **Rows are stored as Postgres sent them**, as JSON, and `data/rows.ts` maps
  them on the way out — so a column the website adds arrives intact, and there
  is one place that decides what a row means.
- **Offline** keeps the last good copy and says so. A failed sync writes
  nothing.
- **Accounts:** the database belongs to whoever is signed in. Another account
  signing in empties it first; signing out empties it.

History older than six weeks stays on the phone once seen but is not
refreshed; the History screen will pull older months on demand when it exists.

## Logging

Every write lands on the phone first and shows at once, then waits in an
`outbox` table until the server has it:

- **Order is kept.** Writes go up oldest first, each taken off the queue only
  once the server confirms it, so a dropped connection resumes where it
  stopped. Meals carry ids made on the phone, so sending one twice is harmless.
- **The day's row is rebuilt the website's way.** After meals land, the
  `daily_logs` row for that date is recomputed from every meal the server
  holds, with `lib/rollup.ts` (a copy of the website's `recomputeDay`), and
  written without touching its coach note. The website reads that row, so
  both apps show the same number.
- **Pulls cannot undo writes.** A pull replaces the window, then re-applies
  whatever is still queued, so a meal logged mid-sync is never lost.
- **Refusals do not block.** A write the server rejects outright is marked and
  skipped; the screen says why and offers to remove it. Network trouble just
  waits and retries.
- **Signing out asks first** when anything is still waiting, since signing out
  empties the phone.

Meals typed in are read by the offline food table the website falls back on
without AI, and marked GUESS, as there. AI readings, photos, barcodes, the
website's learned corrections and achievements need the server side, which
is next.

## Running it

```bash
npm test           # 163 tests: the website's rules, the local database and
                   # its queue against real SQLite (node:sqlite) and a fake
                   # server, and the colour maths
npm run typecheck  # app, then tests (which alone get Node's types)
npm start          # Expo dev server; press a for Android
npm run web        # the same app in a browser, used for headless checks
```

The web build is a test harness, not a product. It uses single-page output
because expo-router's static rendering cannot bundle expo-sqlite's web worker
in development, and it starts from `index.web.tsx`, which loads CanvasKit
(Skia as WebAssembly) before the app renders. `npm install` copies
`canvaskit.wasm` into `public/`; phones never use either.

## Signing in

Google first, as on the website, then email and password. Both use PKCE, so
the code a sign-in hands back is useless without a secret the device made
when it started. The browser build is sent back to `http://localhost:8081`;
a phone to `macronautmobile://auth`, or an `exp://` link under Expo Go. All
three are on the Supabase project's redirect allow list beside the website's
own; `exp://**` should come off it once the app ships as a real build.

## How it looks

The website's design, redrawn natively rather than approximated:

- **Tokens** (`lib/theme.ts`): both themes, copied from the website's CSS.
  The site derives tints with `color-mix(in oklab, …)`; `lib/color.ts` does
  the same maths, and its tests hold it to the pixels Chrome paints.
- **Skia** for what the site draws in SVG: the jar (`energy-jar`), Momo
  (`momo`), the score dial, the squiggle and the background blobs — the same
  paths, gradients and geometry.
- **Motion** (`lib/motion.ts`): the site's keyframe loops (`y: [0, -5, 0]`,
  each step eased) run on the UI thread through Reanimated. Cards never
  animate in; the jar does not refill on every visit; the phone's
  reduce-motion setting stops every loop.

## What comes next

1. **AI on the server**: meal readings, photos and the coach through a
   Supabase Edge Function, so the Gemini key never reaches a phone.
2. **The other tabs**: History, Progress, Insights and Profile, on the same
   local database.
3. **Native where the web struggled**: ML Kit for barcodes, push through FCM
   and APNs.
4. **Release**: EAS builds, including iOS from Windows.
