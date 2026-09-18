import type { Db } from "@/lib/db/driver";
import { logFoods } from "@/lib/db/local";
import { entriesFromPhoto, type MealReading } from "@/lib/logging";

/**
 * Photos taken with no signal — the website's offline outbox, for pictures.
 *
 * A photo has no offline reading (the phone will not make up a plate), so
 * one taken without signal is kept on the phone and read once there is
 * signal again, strictly one at a time and oldest first, as the website
 * sends its queue. A photo leaves the queue only when it has been read: no
 * signal stops the run and keeps it for next time. A reading that came back
 * but could not be used — no key, over the day's allowance, nothing edible
 * in the picture — is kept with its reason, for the person to see and clear,
 * rather than being thrown away quietly.
 */

export type QueuedPhoto = {
  id: string;
  logDate: string;
  note: string | null;
  image: string;
  createdAt: string;
  error: string | null;
};

type StoredPhoto = { id: string; log_date: string; note: string | null; image: string; created_at: string; error: string | null };

const fromStored = (r: StoredPhoto): QueuedPhoto => ({
  id: r.id,
  logDate: r.log_date,
  note: r.note,
  image: r.image,
  createdAt: r.created_at,
  error: r.error,
});

export async function queuePhoto(db: Db, photo: { id: string; logDate: string; note: string | null; image: string; at: string }): Promise<void> {
  await db.run("INSERT INTO photo_queue (id, log_date, note, image, created_at) VALUES (?, ?, ?, ?, ?)", [
    photo.id,
    photo.logDate,
    photo.note,
    photo.image,
    photo.at,
  ]);
}

/** Everything queued, oldest first; without the pictures, which the list does not need. */
export async function readPhotoQueue(db: Db): Promise<Omit<QueuedPhoto, "image">[]> {
  const rows = await db.all<Omit<StoredPhoto, "image">>(
    "SELECT id, log_date, note, created_at, error FROM photo_queue ORDER BY created_at, id",
  );
  return rows.map((r) => ({ id: r.id, logDate: r.log_date, note: r.note, createdAt: r.created_at, error: r.error }));
}

/** Clear the photos that were read and could not be used. */
export async function dismissFailedPhotos(db: Db): Promise<void> {
  await db.run("DELETE FROM photo_queue WHERE error IS NOT NULL");
}

export type DrainResult = { saved: number; failed: number; stopped: boolean };

/**
 * Read what is waiting, in order. `read` is the read-meal call; the meals a
 * reading gives are logged on the phone like any other and go up with the
 * next sync.
 */
export async function drainPhotos(
  db: Db,
  deps: {
    owner: string;
    read: (photo: QueuedPhoto) => Promise<MealReading | { error: string }>;
    newId: () => string;
    now: () => string;
  },
): Promise<DrainResult> {
  const result: DrainResult = { saved: 0, failed: 0, stopped: false };
  const waiting = (await db.all<StoredPhoto>("SELECT * FROM photo_queue WHERE error IS NULL ORDER BY created_at, id")).map(fromStored);
  for (const photo of waiting) {
    const reading = await deps.read(photo);
    // No signal, or not signed in just now: keep it, and the ones behind it.
    if ("error" in reading || "unreachable" in reading) {
      result.stopped = true;
      break;
    }
    const at = deps.now();
    const logged = entriesFromPhoto(reading, photo.note ?? undefined, { owner: deps.owner, date: photo.logDate, now: at, newId: deps.newId });
    if ("error" in logged) {
      await db.run("UPDATE photo_queue SET error = ? WHERE id = ?", [logged.error, photo.id]);
      result.failed += 1;
      continue;
    }
    // One transaction: a photo is never both logged and still waiting.
    await logFoods(db, logged.rows, at, (t) => t.run("DELETE FROM photo_queue WHERE id = ?", [photo.id]));
    result.saved += 1;
  }
  return result;
}
