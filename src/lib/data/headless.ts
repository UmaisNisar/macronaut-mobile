import { randomUUID } from "expo-crypto";

import { remote } from "@/lib/data/api";
import { readMeal } from "@/lib/data/reader";
import { refreshSurfaces } from "@/lib/data/surfaces";
import { pull, push } from "@/lib/data/sync";
import { ownerOf, pendingOps } from "@/lib/db/local";
import { openLocalDb } from "@/lib/db/open";
import { todayIso } from "@/lib/date";
import { reportError } from "@/lib/error-report";
import { importWeighIns } from "@/lib/health";
import { drainPhotos, readPhotoQueue } from "@/lib/photo-queue";
import { supabase } from "@/lib/supabase/client";

/**
 * A sync with no screen: what the phone does when the system wakes it in the
 * background (lib/background.ts).
 *
 * The same steps the app takes when it opens, in the same order — the
 * phone's writes up, photos taken offline read, the account down, new
 * weigh-ins from Health — and then the nudges, widgets and Health brought up
 * to date. It only ever works for the account the phone already holds: no
 * session, or a phone that belongs to someone else, and it does nothing.
 */

export type HeadlessResult = "synced" | "nothing" | "failed";

export async function syncInBackground(): Promise<HeadlessResult> {
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) return "nothing";
  const db = await openLocalDb();
  if ((await ownerOf(db)) !== userId) return "nothing";

  try {
    await push(db, remote, userId, undefined, (op, message) => reportError("sync-refused", message, op));
    if ((await readPhotoQueue(db)).some((photo) => !photo.error)) {
      const drained = await drainPhotos(db, {
        owner: userId,
        read: (photo) =>
          readMeal({ kind: "photo", imageBase64: photo.image, mimeType: "image/jpeg", note: photo.note ?? undefined, today: todayIso() }),
        newId: randomUUID,
        now: () => new Date().toISOString(),
      });
      // The meals those photos became go up now, not at the next wake.
      if (drained.saved && (await pendingOps(db)).length) await push(db, remote, userId);
    }
    await pull(db, remote, userId, todayIso());
    if (await importWeighIns(db, userId).catch(() => 0)) await push(db, remote, userId);
    return "synced";
  } catch {
    // No signal is the usual reason, and the next wake will try again.
    return "failed";
  } finally {
    await refreshSurfaces(db);
  }
}
