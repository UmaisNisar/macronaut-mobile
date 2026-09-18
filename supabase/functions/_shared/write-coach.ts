import { resolveAccess, usageDate, withinBudget, type Settings, type Store } from "./access.ts";
import { dailyPrompt, weightPrompt } from "./coach-prompt.ts";
import { generateJson } from "./gemini.ts";
import { COACH_SCHEMA, DAILY_COACH_SYSTEM, WEIGHT_COACH_SYSTEM, WEIGHT_SCHEMA } from "./prompts.ts";
import { AiCoachNote, AiWeightNote, type WriteCoachRequest } from "./schema.ts";

/**
 * A coach note, by the website's rules: today's (ensureDailyCoachAction and
 * writeDailyNote) or a weigh-in's (ensureWeightCoachAction and
 * writeWeightNote). The call is counted first, then the model writes it.
 *
 * The phone sends the day as it holds it rather than this reading it from
 * the database: meals logged a moment ago may still be on their way up, and
 * the note should describe the day the person is looking at. The numbers are
 * the person's own and the allowance is theirs, so there is nothing to gain
 * by sending made-up ones.
 *
 * When there is no model answer the phone writes the website's template note
 * itself, so it can do the same with no signal at all.
 */

export type CoachReply =
  | { ok: true; note: AiCoachNote | AiWeightNote }
  | { ok: false; fallback: true; keyIssue: "missing" | "refused" | null }
  | { ok: false; fallback: false; message: string };

export async function writeCoach(
  request: WriteCoachRequest,
  user: { id: string; email: string | null },
  store: Store,
  settings: Settings,
  now = new Date(),
): Promise<CoachReply> {
  const access = await resolveAccess(store, user, settings);
  const refused = await withinBudget(store, user, "coach", usageDate(request.today, now), access, settings);
  if (refused) return { ok: false, fallback: false, message: refused };
  if (!access.apiKey) return { ok: false, fallback: true, keyIssue: "missing" };

  // Both are ensureDailyCoachAction / ensureWeightCoachAction's calls: the
  // same settings, a different prompt and shape.
  const result =
    request.kind === "weight"
      ? await generateJson<AiCoachNote | AiWeightNote>({
          apiKey: access.apiKey,
          models: settings.models,
          system: WEIGHT_COACH_SYSTEM,
          prompt: weightPrompt(request.context),
          schema: WEIGHT_SCHEMA,
          validator: AiWeightNote,
          temperature: 0.75,
          maxOutputTokens: 900,
          thinkingBudget: 0,
        })
      : await generateJson<AiCoachNote | AiWeightNote>({
          apiKey: access.apiKey,
          models: settings.models,
          system: DAILY_COACH_SYSTEM,
          prompt: dailyPrompt(request.context),
          schema: COACH_SCHEMA,
          validator: AiCoachNote,
          temperature: 0.75,
          maxOutputTokens: 900,
          thinkingBudget: 0,
        });
  if (!result.ok) {
    console.warn(`[write-coach] fell back to a template (${result.reason}): ${result.detail}`);
    return { ok: false, fallback: true, keyIssue: result.reason === "key" ? "refused" : null };
  }
  return { ok: true, note: result.data };
}
