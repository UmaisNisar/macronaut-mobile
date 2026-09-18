import { createClient } from "@supabase/supabase-js";

import { readMeal, type Settings, type Store } from "../_shared/read-meal.ts";
import { ReadMealRequest } from "../_shared/schema.ts";
import { vaultKey } from "../_shared/vault.ts";

/**
 * POST /functions/v1/read-meal — what the phone asks instead of a Server Action.
 *
 * The Gemini keys stay here: the deployment's own key, and the secret that
 * opens the keys people saved on the website. The phone only ever sees the
 * reading. Everything is done as the signed-in caller, with their token and
 * the anon key, so row-level security decides what this can see exactly as it
 * does for the website — the service-role key is never needed.
 */

const env = (name: string) => Deno.env.get(name)?.trim() ?? "";

const secret = env("MACRONAUT_ENCRYPTION_KEY");
const settingsReady: Promise<Settings> = (async () => {
  const model = env("GEMINI_MODEL") || "gemini-2.5-flash";
  const fallbacks = (
    Deno.env.get("GEMINI_FALLBACK_MODELS") ??
    "gemini-3.6-flash,gemini-3.5-flash,gemini-2.5-flash-lite,gemini-3.5-flash-lite,gemini-3.1-flash-lite"
  )
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  return {
    vault: secret ? await vaultKey(secret) : null,
    serverKey: env("GEMINI_API_KEY"),
    priority: env("MACRONAUT_AI_PRIORITY_EMAILS")
      .split(",")
      .map((e) => e.trim())
      .filter(Boolean),
    shareServerKey: env("MACRONAUT_SHARE_SERVER_KEY").toLowerCase() === "true",
    models: [model, ...fallbacks.filter((m) => m !== model)],
    globalDailyLimit: Number(env("MACRONAUT_AI_GLOBAL_DAILY_LIMIT") || "400"),
  };
})();

// The web build of the app calls this from another origin.
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return reply(405, { error: "POST only" });

  const auth = req.headers.get("authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token) return reply(401, { error: "Sign in first." });

  const sb = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: who, error: whoError } = await sb.auth.getUser(token);
  if (whoError || !who.user) return reply(401, { error: "Your session expired. Sign in again." });
  const user = { id: who.user.id, email: who.user.email ?? null };

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return reply(400, { error: "That request could not be read." });
  }
  const parsed = ReadMealRequest.safeParse(body);
  if (!parsed.success) return reply(400, { error: parsed.error.issues[0]?.message ?? "That request could not be read." });

  const store: Store = {
    async savedKey() {
      const { data, error } = await sb.from("ai_keys").select("sealed, hint").eq("user_id", user.id).maybeSingle();
      if (error) throw new Error(error.message);
      return data;
    },
    async bumpUsage(kind, date) {
      // The user comes from auth.uid() inside the function, never from here.
      const { data, error } = await sb.rpc("bump_ai_usage_totals", { p_kind: kind, p_date: date });
      if (error) throw new Error(error.message);
      const row = Array.isArray(data) ? data[0] : data;
      return { user: Number(row?.user_count ?? 0), global: Number(row?.global_count ?? 0) };
    },
    async corrections() {
      const { data, error } = await sb.from("food_corrections").select("*").eq("user_id", user.id);
      if (error) throw new Error(error.message);
      return (data ?? []).map((row) => ({
        nameKey: String(row.name_key),
        name: String(row.name),
        calories: Number(row.calories),
        protein: Number(row.protein),
        carbs: Number(row.carbs),
        fat: Number(row.fat),
        fiber: Number(row.fiber),
        sugar: Number(row.sugar),
      }));
    },
    async recordError(kind, message, detail) {
      const { error } = await sb.rpc("record_error", {
        p_source: "server",
        p_kind: kind,
        p_message: message,
        p_detail: detail,
        p_path: "/today (phone)",
      });
      if (error) console.warn("[read-meal] could not record error:", error.message);
    },
  };

  try {
    return reply(200, await readMeal(parsed.data, user, store, await settingsReady));
  } catch (error) {
    console.error("[read-meal] failed:", error);
    return reply(500, { error: "Something went wrong reading that." });
  }
});
