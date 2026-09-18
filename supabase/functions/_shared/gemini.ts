import type { ZodType } from "zod";

/**
 * One Gemini call, one validated object — the website's `generateJson`
 * (src/lib/ai/gemini.ts), carried over with its rules intact: the same model
 * chain, the same reading of Google's refusals, the same retries. Only the
 * configuration moved from module constants to an argument, so this file runs
 * the same under Deno in the function and under Node in the tests.
 */

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

/** The OpenAPI-flavoured subset Gemini accepts for `responseSchema`. */
export type GeminiSchema = {
  type: "OBJECT" | "ARRAY" | "STRING" | "NUMBER" | "INTEGER" | "BOOLEAN";
  description?: string;
  nullable?: boolean;
  enum?: string[];
  items?: GeminiSchema;
  properties?: Record<string, GeminiSchema>;
  required?: string[];
  propertyOrdering?: string[];
};

export type GenerateOptions<T> = {
  apiKey: string | null;
  /** Best first; later ones are only tried when those above are exhausted or broken. */
  models: string[];
  system: string;
  prompt: string;
  schema: GeminiSchema;
  validator: ZodType<T>;
  temperature?: number;
  maxOutputTokens?: number;
  /** Reasoning tokens. 0 keeps latency low for the mechanical extraction jobs. */
  thinkingBudget?: number;
  image?: { data: string; mimeType: string };
  timeoutMs?: number;
};

export type GenerateResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      /** `key`: Google refused the key itself, so no other model will help. */
      reason: "unconfigured" | "key" | "network" | "api" | "invalid";
      detail: string;
    };

/**
 * Google's ways of saying the key is the problem. Not a bare
 * PERMISSION_DENIED: one model can refuse a key the others accept.
 */
const KEY_REFUSED =
  /API_KEY_INVALID|API key not valid|API key expired|API_KEY_SERVICE_BLOCKED|SERVICE_DISABLED/i;

export function isKeyRefusal(status: number, body: string): boolean {
  return (status === 400 || status === 401 || status === 403) && KEY_REFUSED.test(body);
}

function extractText(payload: unknown): string {
  const candidates = (payload as { candidates?: unknown[] })?.candidates;
  if (!Array.isArray(candidates) || !candidates.length) return "";
  const parts = (candidates[0] as { content?: { parts?: { text?: string }[] } })?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts
    .map((p) => p?.text ?? "")
    .join("")
    .trim();
}

/** Models occasionally wrap JSON in a fence despite responseMimeType. */
function stripFence(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return (fenced ? fenced[1] : text).trim();
}

/** Never throws: callers get a typed failure and fall back instead. */
export async function generateJson<T>(options: GenerateOptions<T>): Promise<GenerateResult<T>> {
  const { apiKey } = options;
  if (!apiKey) {
    return { ok: false, reason: "unconfigured", detail: "No Gemini key for this account" };
  }

  const {
    models,
    system,
    prompt,
    schema,
    validator,
    temperature = 0.4,
    maxOutputTokens = 2048,
    thinkingBudget = 0,
    timeoutMs = 30_000,
    image,
  } = options;

  const generationConfig: Record<string, unknown> = {
    responseMimeType: "application/json",
    responseSchema: schema,
    temperature,
    maxOutputTokens,
  };
  // `thinkingConfig` only exists on the 2.5+ family, and only Flash accepts a
  // budget of zero — Pro rejects anything below 128.
  const thinkingFor = (model: string): Record<string, unknown> | null => {
    if (!/2\.5|3\./.test(model)) return null;
    if (/flash/i.test(model)) return { thinkingBudget };
    return thinkingBudget > 0 ? { thinkingBudget: Math.max(128, thinkingBudget) } : null;
  };

  const bodyFor = (model: string) => {
    const thinking = thinkingFor(model);
    return JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [
        {
          role: "user",
          // Image first: Gemini attends better to a prompt that follows the
          // thing it is being asked about.
          parts: image
            ? [{ inlineData: { mimeType: image.mimeType, data: image.data } }, { text: prompt }]
            : [{ text: prompt }],
        },
      ],
      generationConfig: thinking ? { ...generationConfig, thinkingConfig: thinking } : generationConfig,
    });
  };

  let lastDetail = "";
  let hardFailure: GenerateResult<T> | null = null;

  for (const model of models) {
    const body = bodyFor(model);

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
          body,
          signal: AbortSignal.timeout(timeoutMs),
        });

        if (!response.ok) {
          const text = (await response.text()).slice(0, 400);
          lastDetail = `${model}: ${response.status} ${text}`;
          // The key is shared by every model in the chain, so walking down it
          // would only collect the same refusal again.
          if (isKeyRefusal(response.status, text)) {
            return { ok: false, reason: "key", detail: lastDetail };
          }
          // A daily quota does not refill in the second it takes to retry.
          if (response.status === 429) break;
          if (response.status < 500) {
            hardFailure = { ok: false, reason: "api", detail: lastDetail };
            break;
          }
          continue;
        }

        const text = extractText(await response.json());
        if (!text) {
          lastDetail = `${model}: empty completion`;
          continue;
        }

        let parsed: unknown;
        try {
          parsed = JSON.parse(stripFence(text));
        } catch {
          lastDetail = `Unparseable JSON: ${text.slice(0, 200)}`;
          continue;
        }

        const result = validator.safeParse(parsed);
        if (!result.success) {
          lastDetail = result.error.issues
            .slice(0, 4)
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; ");
          continue;
        }

        if (model !== models[0]) {
          console.warn(`[read-meal] answered with the fallback model ${model}; ${models[0]} failed`);
        }
        return { ok: true, data: result.data };
      } catch (error) {
        lastDetail = `${model}: ${error instanceof Error ? error.message : String(error)}`;
      }
    }
  }

  if (hardFailure && models.length === 1) return hardFailure;

  return {
    ok: false,
    reason: lastDetail.startsWith("Unparseable") ? "invalid" : "network",
    detail: lastDetail || "Gemini request failed",
  };
}

export type KeyCheck =
  | { ok: true }
  | { ok: false; reason: "invalid" | "unreachable"; message: string };

/**
 * Whether a pasted key works, without spending any of its quota.
 *
 * Listing models is free and needs the same permission generation does, so a
 * key that passes this will work for logging.
 */
export async function checkGeminiKey(apiKey: string): Promise<KeyCheck> {
  let response: Response;
  try {
    response = await fetch(`${ENDPOINT}?pageSize=1`, {
      headers: { "x-goog-api-key": apiKey },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return {
      ok: false,
      reason: "unreachable",
      message: "Google could not be reached just now. Try again in a moment.",
    };
  }

  if (response.ok) return { ok: true };

  const body = (await response.text()).slice(0, 600);
  // Rate-limited means Google recognised the key; it is simply busy.
  if (response.status === 429) return { ok: true };
  if (isKeyRefusal(response.status, body)) {
    return {
      ok: false,
      reason: "invalid",
      message: /SERVICE_DISABLED|has not been used/i.test(body)
        ? "That key belongs to a project without the Gemini API switched on. Create the key in Google AI Studio instead."
        : "Google did not accept that key. Copy it again from AI Studio — the whole thing, starting with AIza.",
    };
  }
  return {
    ok: false,
    reason: "unreachable",
    message: `Google answered with an error (${response.status}). Try again in a moment.`,
  };
}
