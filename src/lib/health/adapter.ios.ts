import type { Iso } from "@/lib/date";
import type { HealthAdapter } from "@/lib/health/adapter";
import { loadNative } from "@/lib/native";

/**
 * Apple Health. Weight is read; dietary energy and protein are written, one
 * sample per day each, which Health replaces by its sync identifier when a
 * newer version arrives.
 */

type HealthKit = typeof import("@kingstinct/react-native-healthkit");
const hk = loadNative(() => require("@kingstinct/react-native-healthkit") as HealthKit);

const WEIGHT = "HKQuantityTypeIdentifierBodyMass" as const;
const ENERGY = "HKQuantityTypeIdentifierDietaryEnergyConsumed" as const;
const PROTEIN = "HKQuantityTypeIdentifierDietaryProtein" as const;

function dayBounds(date: Iso): [Date, Date] {
  const [y, m, d] = date.split("-").map(Number);
  return [new Date(y, m - 1, d, 0, 0, 0), new Date(y, m - 1, d, 23, 59, 59)];
}

export const health: HealthAdapter | null = hk
  ? {
      name: "Apple Health",
      async available() {
        return hk.isHealthDataAvailable();
      },
      async request({ readWeights, shareFood }) {
        // HealthKit never says whether reading was allowed — only that the
        // question was asked — so this is true unless asking itself failed.
        return hk.requestAuthorization({
          toRead: readWeights ? [WEIGHT] : [],
          toShare: shareFood ? [ENERGY, PROTEIN] : [],
        });
      },
      async weights(since) {
        const samples = await hk.queryQuantitySamples(WEIGHT, {
          limit: -1,
          unit: "kg",
          ascending: true,
          filter: { date: { startDate: since } },
        });
        return samples.map((s) => ({ at: s.startDate, kg: s.quantity }));
      },
      async writeDay(date, kcal, protein, version) {
        const [start, end] = dayBounds(date);
        const meta = (what: string) => ({ HKMetadataKeySyncIdentifier: `macronaut-${date}-${what}`, HKMetadataKeySyncVersion: version });
        await hk.saveQuantitySample(ENERGY, "kcal", kcal, start, end, meta("energy"));
        await hk.saveQuantitySample(PROTEIN, "g", protein, start, end, meta("protein"));
      },
    }
  : null;
