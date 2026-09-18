import { resolveAccess, usageDate, withinBudget, type Settings, type Store } from "./access.ts";
import { checkGeminiKey } from "./gemini.ts";
import { keyHint, openKey, sealKey } from "./vault.ts";

/**
 * The account's own settings that need the server: which Gemini key the
 * calls go out on (the website's saveAiKeyAction / removeAiKeyAction), and
 * starting over or leaving (resetAccountAction / deleteAccountAction).
 */

export type AccountStore = Store & {
  saveKey(sealed: string, hint: string): Promise<void>;
  removeKey(): Promise<void>;
  /** Every row the account owns, as the website's wipeUser removes them. */
  wipe(): Promise<void>;
  /** The sign-in itself. Needs the admin API, and is only ever for the caller. */
  deleteUser(): Promise<void>;
};

export type AccountRequest =
  | { action: "status" }
  | { action: "save-key"; key: string; today: string }
  | { action: "remove-key" }
  | { action: "reset" }
  | { action: "delete" };

export type KeyStatus = {
  source: "own" | "server" | "none";
  /** Last four of the saved key — including one that no longer opens. */
  hint: string | null;
  /** A key is saved but this server cannot read it: paste it again. */
  unreadable: boolean;
  model: string;
};

export type AccountReply = { ok: true; status?: KeyStatus } | { ok: false; message: string };

async function status(store: AccountStore, user: { id: string; email: string | null }, settings: Settings): Promise<KeyStatus> {
  const access = await resolveAccess(store, user, settings);
  let saved: { sealed: string; hint: string } | null = null;
  try {
    saved = await store.savedKey();
  } catch {
    // Unknown is shown as none; the next save will say if anything is wrong.
  }
  const opens = saved && settings.vault ? (await openKey(saved.sealed, user.id, settings.vault)) !== null : false;
  return {
    source: access.source,
    hint: saved?.hint ?? null,
    unreadable: Boolean(saved) && !opens,
    model: settings.models[0] ?? "",
  };
}

export async function account(
  request: AccountRequest,
  user: { id: string; email: string | null },
  store: AccountStore,
  settings: Settings,
  now = new Date(),
): Promise<AccountReply> {
  switch (request.action) {
    case "status":
      return { ok: true, status: await status(store, user, settings) };

    case "save-key": {
      const key = request.key.trim();
      if (!key) return { ok: false, message: "Paste your key first." };
      // Google's keys are 39 characters with no spaces; anything far from that
      // is a paste of the wrong thing.
      if (key.length < 30 || key.length > 200 || /\s/.test(key)) {
        return { ok: false, message: "That does not look like a Gemini key. It is one long string starting with AIza." };
      }
      if (!settings.vault) {
        return { ok: false, message: "Saving keys is not set up on this server yet (MACRONAUT_ENCRYPTION_KEY is missing)." };
      }
      // Checking a key calls Google, so it is metered: otherwise this would be
      // a free way to test a list of stolen keys.
      const refused = await withinBudget(store, user, "key", usageDate(request.today, now), { source: "none", apiKey: null }, settings);
      if (refused) return { ok: false, message: refused };
      const check = await checkGeminiKey(key);
      if (!check.ok) return { ok: false, message: check.message };
      try {
        await store.saveKey(await sealKey(key, user.id, settings.vault), keyHint(key));
      } catch {
        return { ok: false, message: "The key works, but it could not be saved just now. Try again." };
      }
      return { ok: true, status: await status(store, user, settings) };
    }

    case "remove-key":
      try {
        await store.removeKey();
      } catch {
        return { ok: false, message: "The key could not be removed just now. Try again." };
      }
      return { ok: true, status: await status(store, user, settings) };

    case "reset":
      await store.wipe();
      return { ok: true };

    case "delete":
      await store.wipe();
      try {
        await store.deleteUser();
      } catch {
        return { ok: false, message: "Your data is gone, but the sign-in could not be removed. Try again." };
      }
      return { ok: true };
  }
}
