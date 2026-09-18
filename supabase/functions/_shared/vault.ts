/**
 * Gemini keys at rest, in the website's format.
 *
 * The website encrypts every saved key with AES-256-GCM under
 * SHA-256(MACRONAUT_ENCRYPTION_KEY), with the owner's user id as associated
 * data, and stores `v1.<iv>.<tag>.<ciphertext>` in base64url
 * (src/lib/ai/key-vault.ts). This reads and writes that format with Web
 * Crypto, which Deno and Node both have, so a key saved from the phone opens
 * on the website and the other way round.
 */

const VERSION = "v1";
const utf8 = new TextEncoder();

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function vaultKey(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest("SHA-256", utf8.encode(secret));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The website's sealKey: bound to its owner, so it opens in no one else's row. */
export async function sealKey(plain: string, userId: string, key: CryptoKey): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const out = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: utf8.encode(userId), tagLength: 128 },
      key,
      utf8.encode(plain),
    ),
  );
  // Web Crypto appends the tag; the website keeps it as a field of its own.
  const body = out.slice(0, out.length - 16);
  const tag = out.slice(out.length - 16);
  return [VERSION, toBase64Url(iv), toBase64Url(tag), toBase64Url(body)].join(".");
}

/** Enough to recognise a key by, never enough to use one. */
export const keyHint = (plain: string) => plain.slice(-4);

/** Null rather than a throw: an unreadable key means "no key", not a crash. */
export async function openKey(sealed: string, userId: string, key: CryptoKey): Promise<string | null> {
  const [version, iv, tag, body] = sealed.split(".");
  if (version !== VERSION || !iv || !tag || !body) return null;
  try {
    // Web Crypto wants the tag on the end of the ciphertext; Node keeps it apart.
    const cipher = fromBase64Url(body);
    const authTag = fromBase64Url(tag);
    const joined = new Uint8Array(cipher.length + authTag.length);
    joined.set(cipher);
    joined.set(authTag, cipher.length);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64Url(iv), additionalData: utf8.encode(userId), tagLength: 128 },
      key,
      joined,
    );
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}
