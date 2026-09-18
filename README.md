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

## Reading meals with AI

The Gemini keys never reach a phone. Meals are read by a Supabase Edge
Function, `supabase/functions/read-meal`, which does what the website's
`logFoodAction` and `logFoodPhotoAction` do up to the point of saving:

- **Whose key.** A key saved on the website wins; it is opened with the same
  AES-256-GCM format and the same `MACRONAUT_ENCRYPTION_KEY`. Otherwise the
  deployment's `GEMINI_API_KEY`, for the accounts in
  `MACRONAUT_AI_PRIORITY_EMAILS`.
- **The same rules.** The prompts and answer schema are the website's, and a
  test compares them with the website's source word for word. The daily
  allowance (`bump_ai_usage_totals`), the model chain, calorie
  reconciliation and the person's saved corrections all carry over.
- **As the caller.** The function uses the caller's token and the anon key,
  so row-level security applies exactly as for the website. It never needs
  the service-role key.

The phone saves what comes back through the queue above. With no signal,
or no answer, a typed meal is guessed by the phone's copy of the food table
the website falls back on, marked GUESS, and the "Found it" card says so. A
photo has no offline guess, so it asks for a connection instead.

The GUESS tag is a button, as on the website (`reanalyseFoodAction`): it
sends that one item back to read-meal and, if the model answers, changes the
meal where it sits — same id, meal and time — through an `update_food` op in
the queue. A reading that falls back to the table again changes nothing.

The function's secrets are set on the Supabase project, not here:
`MACRONAUT_ENCRYPTION_KEY`, `GEMINI_API_KEY`, `GEMINI_MODEL`,
`MACRONAUT_AI_PRIORITY_EMAILS`. The first must match Vercel's or keys saved
on the website stop opening.

```bash
npm run functions:check   # deno check, all three functions
npm run functions:deploy  # read-meal, write-coach, account; uses the Supabase CLI login
```

**Barcodes** go through read-meal too (`kind: "barcode"`), by the website's
`logBarcodeAction`: no model and no key, the label's figures from Open Food
Facts scaled to the serving, the day's food allowance, and the person's saved
corrections. The phone reads the code with its own camera (expo-camera: ML
Kit on Android, the system scanner on iOS); typing the number is always
there too. Scanning is on Today only, as on the website.

**Photos taken with no signal** wait in the phone's `photo_queue` table and
are read, oldest first, after the next sync that gets through — the
website's offline outbox. A photo leaves the queue only once it is read; one
read and not usable (no key, nothing edible) is kept with its reason until
cleared.

A third function, `account`, handles your Gemini key and leaving:

- **The key.** It says which key is in use, and checks a pasted key with
  Google at the website's limit of 10 checks a day. The key is sealed in the
  website's format, so a key saved on the phone opens on the website and the
  other way round. It can also remove the key.
- **Starting over and leaving.** Starting over removes the account's rows, as
  the signed-in person. Deleting the account also removes the sign-in. Only
  that step uses the service-role key, which Supabase provides to every
  function, and only for the id the caller's own token proved.

## The coach and badges

**The coach note** comes from a second function, `write-coach`, with the
website's voice, prompt and schema (tests compare them with the website's
source) and its 40-a-day allowance. Unlike the website, the phone sends the
day as it sees it: meals logged a moment ago may still be on their way up.
The note is kept on the day's `daily_logs` row, like the website's, and
travels in the queue as a `set_coach` write.

Each note carries the website's fingerprint of the day's totals
(`lib/coach.ts`, SHA-1 to the byte). The website only rewrites a note whose
fingerprint no longer matches the day, so a note written on the phone counts
as current there too, and the reverse. Neither app spends a model call
redoing the other's note. With no key, or no answer, the phone saves the
website's template note (`lib/coach-template.ts`, copied by script), as the
website does. With no signal it shows the template without saving it, and
asks for a real note once back online.

**Badges** are the website's rules (`lib/badges.ts`), checked after every
log and queued as `unlock` writes (insert, ignore if held). The phone sees
six weeks of days where the website sees a year. Every rule only gets easier
with more history, so the phone can unlock a badge later than the website
would, but never wrongly.

## The tabs

The website's five, behind its dock, each reading the phone's copy:

- **Today**: the jar, logging, the coach note, badges.
- **Journal**: any day and month, search, and backfilling meals. Meals are
  kept for six weeks. An older month is fetched the first time it is opened
  and kept after that, and the phone records which days it holds, so a month
  it never fetched is not shown as empty.
- **Journey**: the road to the goal weight, the weight line, the period
  comparison and every weigh-in. A weigh-in follows the website's
  `logWeightAction`: it is kept by its date, the newest one becomes the
  current weight, and when it changes the plan's calories a new plan starts
  today.
- **Insights**: the recap (slides, then Momo's write-up), the numbers behind
  it, sugar sources, streaks and the sticker book. A recap is only written
  when asked for, and is filed under the website's fingerprint, so either app
  can show the other's.
- **You**: the plan editor, which writes a new plan from today; your own
  Gemini key; plan history; appearance; sign out; start over; delete account.

Day rollups are pulled for 120 days, so Journey can set two months against
the two before them.

## Setting up an account

Any signed-in account with no profile — a new one, a first Google sign-in,
one that has just started over — goes from the tabs to onboarding, the
website's six steps: name, age and sex; height and weight; goal and pace;
activity; your own Gemini key (skipped for accounts on the server's key); and
the plan that comes out. The tabs only decide this after the phone has asked
the server, so an account that is set up is never sent there on a phone
that simply has not synced yet.

Finishing writes what the website's `completeOnboardingAction` writes — the
profile, a plan from today, and a first weigh-in unless there is one — as the
signed-in person, straight to the server rather than through the queue, since
there is no account to be offline with yet. The phone then pulls them down.

## The rest of You

- **Evening nudge**: the website's reminder, at an hour you pick and only on
  a day with nothing logged. The website sends web push from an hourly
  server job; the phone books its own notifications for the week ahead
  (expo-notifications, no push service) and books them again after every
  change, so logging anything takes today's back. The hour is the account's
  `reminder_hour`, shared with the website. A meal logged only on the
  website reaches the phone's bookings the next time the phone syncs.
- **Recent hiccups**: failures, written to the website's `error_log` through
  its `record_error` function — uncaught errors, screens that failed to draw,
  and changes the server refused for good — and listed as the website lists
  them.
- **Take your data with you**: the website's three exports (everything as
  JSON, food and weight as CSV), built on the phone from the server's full
  history and handed to the share sheet.

## Beyond the website

What a phone can do that a web page cannot. All of it needs a development
or store build — Expo Go has none of these native modules — and each piece
asks `lib/native.ts` first and quietly stays away where it is missing, so
Expo Go and the browser build carry on as before.

- **Edit, move, repeat, swipe** (`components/meal-sheet.tsx`): a tap on a
  meal opens what can be done to it. Editing is the website's pencil — the
  meal becomes `manual`, and a `food_corrections` row makes the next reading
  of that food use your numbers. Swipe left to remove. Changes travel as
  `update_food` and `save_correction` in the queue.
- **Offline, your own readings first** (`lib/ai/remembered.ts`): with no AI
  to ask, a meal you have logged before comes back with the numbers it had,
  and only what is new is guessed from the food table.
- **Say it** (`components/voice-button.tsx`): a microphone in the composer
  (expo-speech-recognition). The words land in the field; you still send.
- **Background sync** (`lib/background.ts`, `data/headless.ts`): the system
  wakes the app every so often and a sync runs with no screen — writes up,
  offline photos read, the account down, nudges, widgets and Health updated.
- **Widgets** (`widgets/`): calories left, the jar as a bar, and protein.
  iOS through expo-widgets (small, medium and three lock-screen sizes), with
  a timeline that resets at midnight; Android through
  react-native-android-widget, redrawn every half hour from the last saved
  numbers. The iOS layout is sent to its extension as source text, so it
  cannot import anything or use backslashes.
- **Apple Health and Health Connect** (`lib/health/`): off until switched on
  in You. Weigh-ins from a scale come in as ordinary weigh-ins, never over
  one you typed; each day's calories and protein go out as one record per
  day, replaced as the day changes.
- **Answer the nudge** (`lib/replies.ts`): the evening nudge has a reply box;
  what is typed is logged with no screen and confirmed without numbers.
- **Share to Macronaut, quick actions, Siri**: a photo shared from another
  app is read as a meal; shared words land in the composer. A long press on
  the icon offers Log, Snap and Scan. On iOS, You explains the two-step
  Shortcut (Dictate Text, then Open URL `macronautmobile://log?text=`) behind
  "Hey Siri, log to Macronaut". The log link (`app/log.tsx`) is the one way
  in for all of them.
- **Server pushes** (`supabase/functions/phone-push`): the week's review on
  Monday at 9am local, and a protein heads-up on a logged day running short,
  to people who turned the nudge on; never a number. An hourly pg_cron job
  beside the website's calls the function with a secret kept in
  `private.settings`; `supabase/migrations/20260918000000_phone_push.sql`
  made the table and the job, applied to the shared project from here
  rather than the website's migrations. Phones register an Expo push token,
  which needs the project's EAS id (`eas init`), so until the first build
  there are no tokens and nothing is sent.

```bash
npm run functions:deploy:push   # phone-push, without JWT checks (the cron job sends a secret)
```

## Running it

```bash
npm test           # 341 tests: the website's rules, the local database and
                   # its queue against real SQLite (node:sqlite) and a fake
                   # server, the read-meal function, and the colour maths
npm run typecheck  # app, then tests (which alone get Node's types)
npm start          # Expo dev server; press a for Android
npm run web        # the same app in a browser, used for headless checks
```

The web build is a test harness, not a product. It uses single-page output
because expo-router's static rendering cannot bundle expo-sqlite's web worker
in development, and it starts from `index.web.tsx`, which loads CanvasKit
(Skia as WebAssembly) before the app renders. `npm install` copies
`canvaskit.wasm` into `public/`; phones never use either.

## Signing in and signing up

Google first, as on the website, then email and password, with the website's
switch between signing in and making an account. The project asks new
accounts to confirm their email, so signing up with a password ends at "check
your inbox"; the link lands on the website, and the person then signs in on
the phone. Google needs no confirmation. Both use PKCE, so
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

Everything the website does is on the phone, and more. Left: **release** —
`eas init` (which also lets phones get push tokens), EAS builds including
iOS from Windows, Sign in with Apple, and taking `exp://**` off the auth
redirect list. The bundle id and Android package are
`com.umaisnisar.macronaut`, a placeholder until then. None of the native
features above has run on a device yet: the first development build is
where they are tried for real.
