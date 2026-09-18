import { createDecipheriv, createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

import { account, type AccountStore } from "../../supabase/functions/_shared/account.ts";
import type { Settings } from "../../supabase/functions/_shared/access.ts";
import { sealKey, vaultKey } from "../../supabase/functions/_shared/vault.ts";

/*
 * The account function: saving and removing a Gemini key the website's way,
 * and starting over or leaving.
 */

const SECRET = "deployment secret";
const ME = { id: "3b0d6f1e-0000-4000-8000-000000000001", email: "someone@example.com" };
const KEY = "AIza" + "x".repeat(35);

/** The website's openKey (src/lib/ai/key-vault.ts), in Node. */
function openLikeTheWebsite(sealed: string, userId: string, secret: string): string {
  const [, iv, tag, body] = sealed.split(".");
  const d = createDecipheriv("aes-256-gcm", createHash("sha256").update(secret).digest(), Buffer.from(iv, "base64url"));
  d.setAAD(Buffer.from(userId));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
}

async function settings(): Promise<Settings> {
  return { vault: await vaultKey(SECRET), serverKey: "", priority: [], shareServerKey: false, models: ["gemini-2.5-flash"], globalDailyLimit: 400 };
}

function fakeAccount(over: { counts?: { user: number; global: number } } = {}) {
  let saved: { sealed: string; hint: string } | null = null;
  const done: string[] = [];
  const store: AccountStore = {
    savedKey: async () => saved,
    bumpUsage: async (kind) => {
      done.push(`bump ${kind}`);
      return over.counts ?? { user: 1, global: 1 };
    },
    corrections: async () => [],
    recordError: async () => {},
    saveKey: async (sealed, hint) => {
      saved = { sealed, hint };
    },
    removeKey: async () => {
      saved = null;
    },
    wipe: async () => {
      done.push("wipe");
    },
    deleteUser: async () => {
      done.push("delete user");
    },
  };
  return { store, done, saved: () => saved };
}

/** Google's model list, which is how a key is checked without spending it. */
function google(status: number, body = "{}") {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status })));
}
afterEach(() => vi.unstubAllGlobals());

describe("saving a key", () => {
  it("seals it so the website can open it, and reports it in use", async () => {
    google(200);
    const a = fakeAccount();
    const reply = await account({ action: "save-key", key: ` ${KEY} `, today: "2026-09-18" }, ME, a.store, await settings());
    expect(reply).toEqual({ ok: true, status: { source: "own", hint: KEY.slice(-4), unreadable: false, model: "gemini-2.5-flash" } });
    expect(openLikeTheWebsite(a.saved()!.sealed, ME.id, SECRET)).toBe(KEY);
    expect(a.done).toEqual(["bump key"]);
  });

  it("turns away a paste that is not a key, before asking Google", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const a = fakeAccount();
    expect(await account({ action: "save-key", key: "hello there", today: "2026-09-18" }, ME, a.store, await settings())).toEqual({
      ok: false,
      message: "That does not look like a Gemini key. It is one long string starting with AIza.",
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(a.done).toEqual([]);
  });

  it("keeps nothing Google refuses", async () => {
    google(400, '{"error":{"message":"API key not valid. Please pass a valid API key."}}');
    const a = fakeAccount();
    const reply = await account({ action: "save-key", key: KEY, today: "2026-09-18" }, ME, a.store, await settings());
    expect(reply).toMatchObject({ ok: false, message: expect.stringMatching(/Google did not accept that key/) });
    expect(a.saved()).toBeNull();
  });

  it("past ten checks a day, stops checking", async () => {
    google(200);
    const a = fakeAccount({ counts: { user: 11, global: 1 } });
    expect(await account({ action: "save-key", key: KEY, today: "2026-09-18" }, ME, a.store, await settings())).toEqual({
      ok: false,
      message: "That is 10 key checks today, which is the daily limit. It resets tomorrow.",
    });
  });

  it("with no secret on the server, says so rather than keeping a key it could not read", async () => {
    google(200);
    const a = fakeAccount();
    const reply = await account({ action: "save-key", key: KEY, today: "2026-09-18" }, ME, a.store, { ...(await settings()), vault: null });
    expect(reply).toMatchObject({ ok: false, message: expect.stringMatching(/MACRONAUT_ENCRYPTION_KEY/) });
  });
});

describe("the key's status", () => {
  it("names a saved key this server cannot read, so it can be pasted again", async () => {
    const a = fakeAccount();
    await a.store.saveKey(await sealKey(KEY, ME.id, await vaultKey("an old secret")), "wxyz");
    const reply = await account({ action: "status" }, ME, a.store, await settings());
    expect(reply).toEqual({ ok: true, status: { source: "none", hint: "wxyz", unreadable: true, model: "gemini-2.5-flash" } });
  });

  it("removing the key falls back to whatever else serves the account", async () => {
    const a = fakeAccount();
    await a.store.saveKey(await sealKey(KEY, ME.id, await vaultKey(SECRET)), "xxxx");
    const reply = await account({ action: "remove-key" }, ME, a.store, await settings());
    expect(reply).toEqual({ ok: true, status: { source: "none", hint: null, unreadable: false, model: "gemini-2.5-flash" } });
  });
});

describe("starting over, and leaving", () => {
  it("reset wipes the data and keeps the sign-in", async () => {
    const a = fakeAccount();
    expect(await account({ action: "reset" }, ME, a.store, await settings())).toEqual({ ok: true });
    expect(a.done).toEqual(["wipe"]);
  });

  it("delete wipes the data, then the sign-in", async () => {
    const a = fakeAccount();
    expect(await account({ action: "delete" }, ME, a.store, await settings())).toEqual({ ok: true });
    expect(a.done).toEqual(["wipe", "delete user"]);
  });
});
