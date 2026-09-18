import { FunctionsHttpError } from "@supabase/supabase-js";
import { z } from "zod";

import type { DailyCoachContext, ReportContext, WeightCoachContext } from "@/lib/coach-template";
import type { MealReading } from "@/lib/logging";
import { AiCoachNote, AiFoodAnalysis, AiPeriodReport, AiWeightNote } from "@/lib/schemas";
import { supabase } from "@/lib/supabase/client";

/**
 * Asking the read-meal function what a meal is (supabase/functions/read-meal).
 *
 * The Gemini keys live there, not here: the phone sends the words or the
 * picture and gets a checked reading back. Anything that is not a clear
 * answer — no signal, a timeout, the function down — comes back as
 * `unreachable`, and the caller decides what that means: a typed meal is
 * guessed from the food table, a photo is not.
 */

const Reply = z.union([
  z.object({ ok: z.literal(true), analysis: AiFoodAnalysis, notes: z.array(z.string()).default([]) }),
  z.object({
    ok: z.literal(false),
    fallback: z.literal(true),
    keyIssue: z.enum(["missing", "refused"]).nullable(),
    message: z.string(),
  }),
  z.object({ ok: z.literal(false), fallback: z.literal(false), message: z.string() }),
]);

export type ReadRequest =
  | { kind: "text"; text: string; today: string }
  | { kind: "photo"; imageBase64: string; mimeType: "image/jpeg"; note?: string; today: string }
  | { kind: "barcode"; code: string; today: string };

/** The website waits thirty seconds for the model; a phone in a queue should not. */
const TEXT_TIMEOUT_MS = 20_000;
const PHOTO_TIMEOUT_MS = 50_000;

export async function readMeal(request: ReadRequest): Promise<MealReading | { error: string }> {
  const answer = await call("read-meal", request, request.kind === "photo" ? PHOTO_TIMEOUT_MS : TEXT_TIMEOUT_MS);
  if ("unreachable" in answer || "error" in answer) return answer;
  const parsed = Reply.safeParse(answer.data);
  return parsed.success ? parsed.data : { unreachable: true };
}

const CoachReply = z.union([
  z.object({ ok: z.literal(true), note: AiCoachNote }),
  z.object({ ok: z.literal(false), fallback: z.literal(true), keyIssue: z.enum(["missing", "refused"]).nullable() }),
  z.object({ ok: z.literal(false), fallback: z.literal(false), message: z.string() }),
]);
export type CoachReply = z.infer<typeof CoachReply>;

const WeightReply = z.union([
  z.object({ ok: z.literal(true), note: AiWeightNote }),
  z.object({ ok: z.literal(false), fallback: z.literal(true), keyIssue: z.enum(["missing", "refused"]).nullable() }),
  z.object({ ok: z.literal(false), fallback: z.literal(false), message: z.string() }),
]);
export type WeightReply = z.infer<typeof WeightReply>;

const ReportReply = z.union([
  z.object({ ok: z.literal(true), note: AiPeriodReport }),
  z.object({ ok: z.literal(false), fallback: z.literal(true), keyIssue: z.enum(["missing", "refused"]).nullable() }),
  z.object({ ok: z.literal(false), fallback: z.literal(false), message: z.string() }),
]);
export type ReportReply = z.infer<typeof ReportReply>;

/** A period review from the same function. Only what the prompt reads is sent. */
export async function writeReport(
  context: ReportContext,
  today: string,
): Promise<ReportReply | { unreachable: true } | { error: string }> {
  const stats = ({ bestDay: _b, hardestDay: _h, ...rest }: ReportContext["current"]) => rest;
  const body = {
    kind: "report",
    today,
    context: {
      ...context,
      current: stats(context.current),
      previous: stats(context.previous),
      days: context.days.slice(-30).map((d) => ({
        logDate: d.logDate,
        entryCount: d.entryCount,
        score: d.score,
        totals: { calories: d.totals.calories, protein: d.totals.protein },
        targets: { calories: d.targets.calories },
      })),
    },
  };
  // A review thinks for a moment before answering, so it gets longer.
  const answer = await call("write-coach", body, 45_000);
  if ("unreachable" in answer || "error" in answer) return answer;
  const parsed = ReportReply.safeParse(answer.data);
  return parsed.success ? parsed.data : { unreachable: true };
}

/** Momo's reaction to a weigh-in, from the same function. */
export async function writeWeightCoach(
  context: WeightCoachContext,
  today: string,
): Promise<WeightReply | { unreachable: true } | { error: string }> {
  const answer = await call("write-coach", { kind: "weight", today, context }, TEXT_TIMEOUT_MS);
  if ("unreachable" in answer || "error" in answer) return answer;
  const parsed = WeightReply.safeParse(answer.data);
  return parsed.success ? parsed.data : { unreachable: true };
}

/** Today's note from the write-coach function (supabase/functions/write-coach). */
export async function writeCoach(
  context: DailyCoachContext,
  today: string,
): Promise<CoachReply | { unreachable: true } | { error: string }> {
  const { targets } = context;
  const body = {
    today,
    // Only the six numbers the prompt uses; the plan's other fields stay here.
    context: {
      ...context,
      targets: {
        calories: targets.calories,
        protein: targets.protein,
        carbs: targets.carbs,
        fat: targets.fat,
        fiber: targets.fiber,
        sugar: targets.sugar,
      },
    },
  };
  const answer = await call("write-coach", body, TEXT_TIMEOUT_MS);
  if ("unreachable" in answer || "error" in answer) return answer;
  const parsed = CoachReply.safeParse(answer.data);
  return parsed.success ? parsed.data : { unreachable: true };
}

async function call(
  name: string,
  body: object,
  timeout: number,
): Promise<{ data: unknown } | { unreachable: true } | { error: string }> {
  const { data, error } = await supabase.functions.invoke(name, { body, timeout });
  if (error) {
    // The function answered, and said no: a bad request or a lapsed session
    // is worth saying; a server error is as good as no signal.
    if (error instanceof FunctionsHttpError) {
      const status = (error.context as Response).status;
      if (status < 500) {
        const body = (await (error.context as Response).json().catch(() => null)) as { error?: string } | null;
        return { error: body?.error ?? "That could not be read." };
      }
    }
    return { unreachable: true };
  }
  return { data };
}

/** Which Gemini key serves the account — the account function's status. */
export const KeyStatus = z.object({
  source: z.enum(["own", "server", "none"]),
  hint: z.string().nullable(),
  unreadable: z.boolean(),
  model: z.string(),
});
export type KeyStatus = z.infer<typeof KeyStatus>;

const AccountReply = z.union([
  z.object({ ok: z.literal(true), status: KeyStatus.optional() }),
  z.object({ ok: z.literal(false), message: z.string() }),
]);

export type AccountAction =
  | { action: "status" }
  | { action: "save-key"; key: string; today: string }
  | { action: "remove-key" }
  | { action: "reset" }
  | { action: "delete" };

/** The account function (supabase/functions/account): the key, and starting over or leaving. */
export async function accountCall(
  body: AccountAction,
): Promise<{ ok: true; status?: KeyStatus } | { ok: false; message: string }> {
  // A key check waits on Google; the rest are quick.
  const answer = await call("account", body, body.action === "save-key" ? 30_000 : TEXT_TIMEOUT_MS);
  if ("unreachable" in answer) return { ok: false, message: "Macronaut can’t be reached just now. Try again once you’re back online." };
  if ("error" in answer) return { ok: false, message: answer.error };
  const parsed = AccountReply.safeParse(answer.data);
  return parsed.success ? parsed.data : { ok: false, message: "That answer could not be read." };
}
