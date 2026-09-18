import { createClient } from "@supabase/supabase-js";

import { localDate, pushFor, sentRecently, tokenIsGone, type Person } from "../_shared/phone-push.ts";

/**
 * The phone app's server pushes, run hourly by pg_cron
 * (supabase/migrations/20260918000000_phone_push.sql).
 *
 * The one function here that does not act as a caller: it reads every
 * registered phone and what each person logged today, so it uses the
 * service-role key the platform injects. That is why it answers only to the
 * cron job's secret — anyone else could otherwise make every phone buzz.
 *
 * Deployed with --no-verify-jwt: the cron job sends its secret, not a user
 * token. Prints counts only.
 */

const EXPO_PUSH = "https://exp.host/--/api/v2/push/send";

function secretMatches(header: string | null, secret: string): boolean {
  const expected = new TextEncoder().encode(`Bearer ${secret}`);
  const actual = new TextEncoder().encode(header ?? "");
  let diff = expected.length ^ actual.length;
  for (let i = 0; i < expected.length; i++) diff |= expected[i] ^ (actual[i] ?? 0);
  return diff === 0;
}

type Ticket = { status: string; details?: { error?: string } };

Deno.serve(async (request) => {
  const secret = Deno.env.get("PHONE_PUSH_SECRET")?.trim();
  if (!secret) return Response.json({ error: "Not configured." }, { status: 503 });
  if (!secretMatches(request.headers.get("authorization"), secret)) return Response.json({ error: "Not authorised." }, { status: 401 });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const now = new Date();

  const { data: tokens, error: tokensError } = await admin.from("phone_push_tokens").select("token, user_id, last_sent_at");
  if (tokensError) return Response.json({ error: tokensError.message }, { status: 500 });
  if (!tokens?.length) return Response.json({ ok: true, sent: 0, skipped: 0, dropped: 0 });

  const userIds = [...new Set(tokens.map((t) => t.user_id as string))];
  const { data: profiles } = await admin.from("profiles").select("id, display_name, reminder_hour, time_zone").in("id", userIds);
  const byId = new Map((profiles ?? []).map((p) => [p.id as string, p]));

  // Today's row for each person, in their own today.
  const todays = new Map<string, string>();
  for (const p of profiles ?? []) {
    const date = p.time_zone ? localDate(p.time_zone, now) : null;
    if (date) todays.set(p.id, date);
  }
  const { data: days } = todays.size
    ? await admin
        .from("daily_logs")
        .select("user_id, log_date, entry_count, total_protein, protein_target")
        .in("user_id", [...todays.keys()])
        .in("log_date", [...new Set(todays.values())])
    : { data: [] };
  const dayOf = new Map((days ?? []).filter((d) => todays.get(d.user_id) === d.log_date).map((d) => [d.user_id as string, d]));

  const messages: { token: string; kind: string; body: Record<string, unknown> }[] = [];
  let skipped = 0;
  for (const t of tokens) {
    const profile = byId.get(t.user_id);
    const day = dayOf.get(t.user_id);
    const person: Person = {
      reminderHour: profile?.reminder_hour ?? null,
      timeZone: profile?.time_zone ?? null,
      firstName: profile?.display_name?.split(" ")[0] ?? null,
      day: day ? { entryCount: day.entry_count, protein: Number(day.total_protein), proteinTarget: Number(day.protein_target) } : null,
    };
    const push = pushFor(person, now);
    if (!push || sentRecently(t.last_sent_at, now)) {
      skipped++;
      continue;
    }
    messages.push({
      token: t.token,
      kind: push.kind,
      body: { to: t.token, title: push.title, body: push.body, data: { url: push.url }, sound: "default", channelId: "momo", priority: "normal" },
    });
  }

  let sent = 0;
  let dropped = 0;
  for (let i = 0; i < messages.length; i += 100) {
    const batch = messages.slice(i, i + 100);
    const response = await fetch(EXPO_PUSH, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(batch.map((m) => m.body)),
    });
    const answer = (await response.json().catch(() => null)) as { data?: Ticket[] } | null;
    const tickets = answer?.data ?? [];
    for (let j = 0; j < batch.length; j++) {
      const ticket = tickets[j];
      if (ticket && tokenIsGone(ticket)) {
        await admin.from("phone_push_tokens").delete().eq("token", batch[j].token);
        dropped++;
      } else if (ticket?.status === "ok") {
        await admin.from("phone_push_tokens").update({ last_sent_at: now.toISOString(), last_sent_kind: batch[j].kind }).eq("token", batch[j].token);
        sent++;
      }
    }
  }

  return Response.json({ ok: true, sent, skipped, dropped });
});
