import type { Iso } from "@/lib/date";
import type { HealthAdapter } from "@/lib/health/adapter";
import { loadNative } from "@/lib/native";

/**
 * Health Connect. Weight is read; each day's energy and protein are written
 * as one nutrition record, replaced by its client record id when a newer
 * version arrives.
 */

type HealthConnect = typeof import("react-native-health-connect");
const hc = loadNative(() => require("react-native-health-connect") as HealthConnect);

let ready: Promise<boolean> | null = null;
/** The client has to be set up once per run before any other call. */
function init(): Promise<boolean> {
  if (!hc) return Promise.resolve(false);
  ready ??= (async () => {
    const status = await hc.getSdkStatus();
    if (status !== hc.SdkAvailabilityStatus.SDK_AVAILABLE) return false;
    return hc.initialize();
  })().catch(() => {
    ready = null;
    return false;
  });
  return ready;
}

function dayBounds(date: Iso): [string, string] {
  const [y, m, d] = date.split("-").map(Number);
  return [new Date(y, m - 1, d, 0, 0, 0).toISOString(), new Date(y, m - 1, d, 23, 59, 59).toISOString()];
}

export const health: HealthAdapter | null = hc
  ? {
      name: "Health Connect",
      available: init,
      async request({ readWeights, shareFood }) {
        if (!(await init())) return false;
        const want = [
          ...(readWeights ? [{ accessType: "read" as const, recordType: "Weight" as const }] : []),
          ...(shareFood ? [{ accessType: "write" as const, recordType: "Nutrition" as const }] : []),
        ];
        const granted = await hc.requestPermission(want);
        return want.every((w) => granted.some((g) => g.accessType === w.accessType && "recordType" in g && g.recordType === w.recordType));
      },
      async weights(since) {
        if (!(await init())) return [];
        const { records } = await hc.readRecords("Weight", { timeRangeFilter: { operator: "after", startTime: since.toISOString() } });
        return records.map((r) => ({ at: new Date(r.time), kg: r.weight.inKilograms }));
      },
      async writeDay(date, kcal, protein, version) {
        if (!(await init())) return;
        const [startTime, endTime] = dayBounds(date);
        await hc.insertRecords([
          {
            recordType: "Nutrition",
            startTime,
            endTime,
            name: "Macronaut — the day's total",
            mealType: hc.MealType.UNKNOWN,
            energy: { value: kcal, unit: "kilocalories" },
            protein: { value: protein, unit: "grams" },
            metadata: { clientRecordId: `macronaut-${date}`, clientRecordVersion: version },
          },
        ]);
      },
    }
  : null;
