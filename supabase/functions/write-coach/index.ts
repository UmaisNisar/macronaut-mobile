import { WriteCoachRequest } from "../_shared/schema.ts";
import { serveAi } from "../_shared/serve.ts";
import { writeCoach } from "../_shared/write-coach.ts";

/**
 * POST /functions/v1/write-coach — the phone's ensureDailyCoachAction. The
 * phone saves the note on the day's row itself and sends it up with its
 * other writes.
 */
serveAi("write-coach", WriteCoachRequest, (body, user, store, settings) => writeCoach(body, user, store, settings));
