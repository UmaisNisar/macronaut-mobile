import AsyncStorage from "@react-native-async-storage/async-storage";

import type { Db } from "@/lib/db/driver";
import { logWeight, readDaily, readWeights } from "@/lib/db/local";
import { addDays, todayIso, toIso, type Iso } from "@/lib/date";
import { health } from "@/lib/health/adapter";
import { daysToShare, shareSignature, weighInsToImport } from "@/lib/health/plan";

/**
 * Apple Health or Health Connect, whichever this phone has — both off until
 * the person turns them on in You, and both kept to this phone: another
 * phone, or the website, knows nothing of them.
 *
 * Weigh-ins come in as ordinary weigh-ins (logWeight), so a new one re-tunes
 * the plan exactly as typing it would. Days go out from refreshSurfaces,
 * after any change, the last week at a time.
 */

export type HealthSettings = {
  readWeights: boolean;
  shareFood: boolean;
  /** Readings up to here have been looked at; later ones are new. */
  importedUntil: string | null;
  /** How each day was last written out. */
  shared: Record<string, string>;
};

const KEY = "macronaut.health";
const OFF: HealthSettings = { readWeights: false, shareFood: false, importedUntil: null, shared: {} };

/** "Apple Health", "Health Connect", or null where there is neither. */
export const healthName = health?.name ?? null;

export async function healthSettings(): Promise<HealthSettings> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? { ...OFF, ...(JSON.parse(raw) as Partial<HealthSettings>) } : OFF;
  } catch {
    return OFF;
  }
}

async function save(settings: HealthSettings): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(settings));
}

/**
 * Turn either on or off. Turning one on asks the phone for permission first,
 * from the press that turned it on; null when done, or why not.
 */
export async function setHealth(change: Partial<Pick<HealthSettings, "readWeights" | "shareFood">>): Promise<string | null> {
  if (!health) return "Health isn’t available in this version of the app.";
  const current = await healthSettings();
  const next = { ...current, ...change };
  const turningOn = (change.readWeights && !current.readWeights) || (change.shareFood && !current.shareFood);
  if (turningOn) {
    if (!(await health.available())) {
      return health.name === "Health Connect" ? "Health Connect isn’t set up on this phone. Install or update it from the Play Store." : "Apple Health isn’t available on this device.";
    }
    const granted = await health.request({ readWeights: Boolean(change.readWeights), shareFood: Boolean(change.shareFood) }).catch(() => false);
    if (!granted) return `${health.name} said no. You can allow Macronaut in ${health.name}’s settings.`;
  }
  // Written days are forgotten when sharing stops, so turning it back on writes them again.
  if (change.shareFood === false) next.shared = {};
  await save(next);
  return null;
}

const dateOf = (at: Date): Iso => toIso(at);

/**
 * Bring in weigh-ins recorded since last time. Returns how many were added,
 * so the caller knows whether there is anything new to send up.
 */
export async function importWeighIns(db: Db, owner: string): Promise<number> {
  if (!health) return 0;
  const settings = await healthSettings();
  if (!settings.readWeights) return 0;
  const now = new Date();
  // The first time, the last month; after that, from where it left off.
  const since = settings.importedUntil ? new Date(settings.importedUntil) : new Date(now.getTime() - 30 * 86_400_000);
  const samples = await health.weights(since);
  const today = todayIso();
  const have = new Set((await readWeights(db)).map((w) => w.loggedOn));
  const fresh = weighInsToImport(samples, { have, today, dateOf });
  for (const w of fresh) {
    await logWeight(db, { owner, date: w.date, kg: w.kg, note: `From ${health.name}`, today, at: new Date().toISOString() });
  }
  await save({ ...settings, importedUntil: now.toISOString() });
  return fresh.length;
}

/** Write out the last week's days that changed since they were last written. */
export async function shareDays(db: Db | null): Promise<void> {
  if (!health || !db) return;
  const settings = await healthSettings();
  if (!settings.shareFood) return;
  const today = todayIso();
  const since = addDays(today, -7);
  const days = await readDaily(db, since, today);
  const changed = daysToShare(days, settings.shared, since);
  if (!changed.length) return;
  const shared = { ...settings.shared };
  for (const day of changed) {
    await health.writeDay(day.date, day.kcal, day.protein, Date.now());
    shared[day.date] = shareSignature(day);
  }
  // Only the last few weeks are worth remembering.
  for (const date of Object.keys(shared)) if (date < addDays(today, -30)) delete shared[date];
  await save({ ...settings, shared });
}
