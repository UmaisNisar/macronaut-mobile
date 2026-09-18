import { FunctionsHttpError } from "@supabase/supabase-js";
import { z } from "zod";

import type { MealReading } from "@/lib/logging";
import { AiFoodAnalysis } from "@/lib/schemas";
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
  | { kind: "photo"; imageBase64: string; mimeType: "image/jpeg"; note?: string; today: string };

/** The website waits thirty seconds for the model; a phone in a queue should not. */
const TEXT_TIMEOUT_MS = 20_000;
const PHOTO_TIMEOUT_MS = 50_000;

export async function readMeal(request: ReadRequest): Promise<MealReading | { error: string }> {
  const { data, error } = await supabase.functions.invoke("read-meal", {
    body: request,
    timeout: request.kind === "photo" ? PHOTO_TIMEOUT_MS : TEXT_TIMEOUT_MS,
  });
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
  const parsed = Reply.safeParse(data);
  return parsed.success ? parsed.data : { unreachable: true };
}
