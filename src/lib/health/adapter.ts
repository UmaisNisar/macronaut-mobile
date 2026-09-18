import type { Iso } from "@/lib/date";
import type { HealthWeight } from "@/lib/health/plan";

/**
 * One interface over Apple Health (adapter.ios.ts) and Health Connect
 * (adapter.android.ts). This file is what the browser build gets: nothing.
 */
export type HealthAdapter = {
  name: "Apple Health" | "Health Connect";
  /** Whether the store exists on this phone at all. */
  available(): Promise<boolean>;
  /** Ask for what is about to be used. False when it was refused. */
  request(want: { readWeights: boolean; shareFood: boolean }): Promise<boolean>;
  weights(since: Date): Promise<HealthWeight[]>;
  /** Replace a day's calories and protein; `version` only ever grows. */
  writeDay(date: Iso, kcal: number, protein: number, version: number): Promise<void>;
};

export const health: HealthAdapter | null = null;
