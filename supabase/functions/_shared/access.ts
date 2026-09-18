import { openKey } from "./vault.ts";

/**
 * Whose Gemini key a call goes out on, and whether today's allowance has room
 * for it — the website's src/lib/ai/access.ts and budget.ts, shared by every
 * function that calls a model.
 */

export type Settings = {
  /** MACRONAUT_ENCRYPTION_KEY, already turned into a key. Null: saved keys cannot be opened. */
  vault: CryptoKey | null;
  /** GEMINI_API_KEY: the deployment's own key. */
  serverKey: string;
  /** MACRONAUT_AI_PRIORITY_EMAILS: who the server's key is for. */
  priority: string[];
  /** MACRONAUT_SHARE_SERVER_KEY: the server's key for everyone. */
  shareServerKey: boolean;
  models: string[];
  globalDailyLimit: number;
};

export type Correction = {
  nameKey: string;
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
};

/** The few reads and writes a reading needs, all made as the signed-in person. */
export type Store = {
  savedKey(): Promise<{ sealed: string; hint: string } | null>;
  bumpUsage(kind: AiKind, date: string): Promise<{ user: number; global: number }>;
  corrections(): Promise<Correction[]>;
  recordError(kind: string, message: string, detail: string | null): Promise<void>;
};

/** Same thresholds as the website's AI_DAILY_LIMITS. */
export const DAILY_LIMITS = { food: 80, photo: 25, coach: 40, report: 10, key: 10 } as const;
const FRIENDLY = { food: "food logs", photo: "photo logs", coach: "coaching notes", report: "reports", key: "key checks" } as const;
export type AiKind = keyof typeof DAILY_LIMITS;

export function isPriority(email: string | null, settings: Settings): boolean {
  if (!email) return false;
  const wanted = email.trim().toLowerCase();
  return settings.priority.some((e) => e.toLowerCase() === wanted);
}

export type Access =
  | { source: "own"; apiKey: string }
  | { source: "server"; apiKey: string }
  | { source: "none"; apiKey: null };

/** A saved key wins over the server's, even for the owner — the website's rule. */
export async function resolveAccess(
  store: Store,
  user: { id: string; email: string | null },
  settings: Settings,
): Promise<Access> {
  let stored: { sealed: string; hint: string } | null = null;
  try {
    stored = await store.savedKey();
  } catch (error) {
    console.warn("[ai] could not load the saved Gemini key:", error);
  }
  if (stored && settings.vault) {
    const apiKey = await openKey(stored.sealed, user.id, settings.vault);
    if (apiKey) return { source: "own", apiKey };
  }
  if (settings.serverKey && (settings.shareServerKey || isPriority(user.email, settings))) {
    return { source: "server", apiKey: settings.serverKey };
  }
  return { source: "none", apiKey: null };
}

/**
 * Count the call, then say whether it was allowed. Counted before the model
 * runs so a failing call cannot be retried for free; a broken counter lets
 * the call through rather than stopping someone logging lunch.
 */
export async function withinBudget(
  store: Store,
  user: { email: string | null },
  kind: AiKind,
  date: string,
  access: Access,
  settings: Settings,
): Promise<string | null> {
  let counts: { user: number; global: number };
  try {
    counts = await store.bumpUsage(kind, date);
  } catch (error) {
    console.warn("[ai] could not record AI usage, allowing anyway:", error);
    return null;
  }
  const limit = DAILY_LIMITS[kind];
  if (counts.user > limit) {
    return `That is ${limit} ${FRIENDLY[kind]} today, which is the daily limit. It resets tomorrow.`;
  }
  if (access.source === "server" && counts.global > settings.globalDailyLimit && !isPriority(user.email, settings)) {
    return (
      "Macronaut has used up its shared AI allowance for today. Add your " +
      "own free Gemini key in You to keep going, or try again tomorrow."
    );
  }
  return null;
}

/**
 * The date the allowance is counted against. The phone says what day it is
 * where the person is; anything more than a day from the server's clock is
 * not believed, so a phone cannot spend tomorrow's allowance today.
 */
export function usageDate(claimed: string, now: Date): string {
  const utc = now.toISOString().slice(0, 10);
  const gap = Math.abs(Date.parse(`${claimed}T00:00:00Z`) - Date.parse(`${utc}T00:00:00Z`));
  return Number.isFinite(gap) && gap <= 86_400_000 ? claimed : utc;
}
