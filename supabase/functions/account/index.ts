import { createClient } from "@supabase/supabase-js";

import { account, type AccountStore } from "../_shared/account.ts";
import { AccountRequest } from "../_shared/schema.ts";
import { serveAi } from "../_shared/serve.ts";

/**
 * POST /functions/v1/account — the Gemini key (status, save, remove) and
 * starting over or leaving, as the website's You page does them.
 *
 * Everything runs as the caller, under row-level security, except removing
 * the sign-in itself: only the admin API can do that. For that one call the
 * service-role key Supabase gives every function is used, and only on the id
 * the caller's own token just proved — never an id from the request.
 */

/** The website's wipeUser order: children first, the profile last. */
const OWNED = ["ai_reports", "achievements", "weight_logs", "food_entries", "daily_logs", "goal_snapshots", "ai_keys"] as const;

serveAi("account", AccountRequest, (body, user, store, settings, sb) => {
  const accountStore: AccountStore = {
    ...store,
    async saveKey(sealed, hint) {
      const { error } = await sb
        .from("ai_keys")
        .upsert({ user_id: user.id, sealed, hint, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      if (error) throw new Error(error.message);
    },
    async removeKey() {
      const { error } = await sb.from("ai_keys").delete().eq("user_id", user.id);
      if (error) throw new Error(error.message);
    },
    async wipe() {
      for (const table of OWNED) {
        const { error } = await sb.from(table).delete().eq("user_id", user.id);
        if (error) throw new Error(`wipe ${table}: ${error.message}`);
      }
      const { error } = await sb.from("profiles").delete().eq("id", user.id);
      if (error) throw new Error(`wipe profile: ${error.message}`);
    },
    async deleteUser() {
      const admin = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { error } = await admin.auth.admin.deleteUser(user.id);
      if (error) throw new Error(error.message);
    },
  };
  return account(body, user, accountStore, settings);
});
