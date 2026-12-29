# Macronaut for iOS and Android

A native nutrition tracker: say, type, photograph or scan what you ate, and it keeps your calories, macros and goal in view, with or without a signal. It is a ground-up React Native rewrite of the Macronaut web app and shares its account data.

> **Status: feature-complete, not released.** Features that need a development build, such as widgets, health sync, voice and background sync, have not yet been run on a physical device.

![Expo SDK 57](https://img.shields.io/badge/Expo-SDK_57-000020?logo=expo)
![React Native 0.86](https://img.shields.io/badge/React_Native-0.86-149ECA?logo=react&logoColor=white)
![TypeScript 6](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Edge_Functions-3FCF8E?logo=supabase&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-local_first-003B57?logo=sqlite&logoColor=white)
![Skia](https://img.shields.io/badge/Skia-graphics-444444)

## What it does

- **Log a meal** by text, voice, photo or barcode, then edit, move, repeat or swipe it away.
- **Works offline:** meals save on the phone at once and upload later. Photos wait in a queue until they can be read.
- **Today, Journal, Journey, Insights and You:** daily targets, search and history, weight against goal, recaps, streaks and badges, and plan settings.
- **Coach notes** and period recaps written by Gemini, with a template when no model is available.
- **Phone features:** home-screen widgets, Apple Health and Health Connect, a reminder you can answer from the notification, share-to-app and quick actions.
- **Your data:** export as JSON or CSV, start over, or delete the account.

## How it is built

Expo SDK 57, Expo Router, React Native 0.86, `expo-sqlite`, Skia and Reanimated. The backend is Supabase: Postgres with row-level security, plus four Deno Edge Functions.

```mermaid
flowchart LR
  subgraph Phone
    UI[Screens] --> DB[(SQLite<br/>rows and outbox)]
    DB <--> SY[sync.ts]
    EST[Offline estimator<br/>and past meals] --> UI
    BG[Background task] --> SY
  end
  subgraph Supabase
    PG[(Postgres<br/>row-level security)]
    RM[read-meal]
    WC[write-coach]
    AC[account]
    PP[phone-push, hourly]
  end
  G[Gemini]
  OFF[Open Food Facts]
  WEB[Macronaut web app]

  SY <--> PG <--> WEB
  UI --> RM --> G
  RM --> OFF
  UI --> WC --> G
  UI --> AC --> PG
  PP --> PG
```

### Decisions worth a look

**Screens never wait on the network.** They read SQLite and render at once, while [`sync.ts`](src/lib/data/sync.ts) runs behind them. The shared database has no `updated_at` on meals, so the phone cannot ask what changed. Instead it pulls the last 42 days whole and replaces that window in one transaction, which also catches edits and deletions made on the web. If any request fails, nothing is written.

**A pull cannot undo a local write.** Every change lands in an outbox and goes up in order, leaving the queue only once the server confirms it. After a pull, [`local.ts`](src/lib/db/local.ts) re-applies whatever is still queued inside the same transaction, so a meal logged mid-sync survives. Meals carry ids made on the phone, so sending one twice is harmless. A write the server rejects for good is set aside and shown, and does not block the rest.

**AI keys never reach the phone.** Meals are read by the [`read-meal`](supabase/functions/_shared/read-meal.ts) function, which runs with the caller's own token under row-level security. A user can save their own Gemini key; [`vault.ts`](supabase/functions/_shared/vault.ts) seals it with AES-256-GCM and binds it to their user id, so it cannot be opened from another account's row. Without a signal, the app [reuses your own earlier readings](src/lib/ai/remembered.ts) first, then a [local food table](src/lib/ai/food-table.ts), and marks the result as a guess.

**Two apps, one specification.** The web and native apps share no package. The rules in `src/lib` were carried over with their tests, so [`nutrition.ts`](src/lib/nutrition.ts) and [`rollup.ts`](src/lib/rollup.ts) should give the same day the same numbers in both. [`coach.ts`](src/lib/coach.ts) also reproduces the web app's fingerprint for a day, so neither app spends a model call rewriting the other's note.

The look is redrawn natively rather than approximated. The energy jar, mascot and charts are Skia, and [`color.ts`](src/lib/color.ts) implements CSS `color-mix` in Oklab so that tints match the web version.

## Run it locally

You need Node 22.13+ or 24.3+.

```bash
npm install
cp .env.example .env.local    # fill in both values below
npm start                     # Expo dev server; press a for Android
npm run web                   # the same app in a browser, used as a test harness
```

| Variable | Where |
|---|---|
| `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` | `.env.local` |
| `MACRONAUT_ENCRYPTION_KEY`, `GEMINI_API_KEY`, `MACRONAUT_AI_PRIORITY_EMAILS` | Supabase function secrets |
| `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS`, `MACRONAUT_SHARE_SERVER_KEY`, `MACRONAUT_AI_GLOBAL_DAILY_LIMIT` | Optional function secrets |
| `PHONE_PUSH_SECRET` | Function secret for `phone-push` |

**The database schema is not in this repository.** The main tables belong to the web app's project; the only migration here adds push tokens and their hourly job. A fresh clone can run the tests and type checks, but signing in needs a Supabase project that already has that schema.

Expo Go runs the core app. Widgets, health sync, voice, background sync and the share extension need a development build, and [`native.ts`](src/lib/native.ts) hides each one where its native module is missing.

## Tests

```bash
npm test                      # Vitest
npm run typecheck             # app, then tests
npm run functions:check       # Deno type check of the Edge Functions
```

The local database and outbox are tested against real SQLite (`node:sqlite`) and a fake server, so the queries that run on the phone are the ones under test. Other suites cover nutrition rules, the estimator, the Edge Function logic, health imports and colour maths. A few tests compare prompts with the web app's source and are skipped when that source is not present. There are no device or end-to-end tests.

## Project layout

```
src/app/                 Expo Router screens: five tabs, onboarding, sign-in
src/components/          jar, mascot, composer, meal sheet, charts
src/lib/                 rules: nutrition, insights, verdicts, coach, badges
src/lib/db/, data/       SQLite schema, outbox, sync, background sync
src/lib/ai/, health/     offline estimator; Apple Health and Health Connect
src/widgets/             iOS and Android widgets
supabase/functions/      read-meal, write-coach, account, phone-push
tests/unit/              Vitest suites
```

## Status and limits

- Not in either app store. Store builds, Sign in with Apple and device testing are still to do.
- Only the last six weeks of meals are kept in sync. Older months are fetched the first time you open them.
- Badges can unlock later than on the web, because the phone checks a shorter history.
- Offline guesses come from a table of generic foods and are rough by design.
- The web build is for testing, not a product.
