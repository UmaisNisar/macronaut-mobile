import { useToast } from "@/components/toast";
import { useLocalData } from "@/lib/data/local-data";
import { tap } from "@/lib/haptics";
import type { FoodEntry, WeightLog } from "@/lib/schemas";

/**
 * Taking things back — the website's undo.tsx and its "Bye bye" toasts.
 * Removing is one tap, so putting back is one tap too, for as long as the
 * toast stands.
 */

function describe(entries: FoodEntry[]): string {
  return entries.length === 1 ? entries[0].name : `${entries.length} items`;
}

export function useUndo() {
  const { remove, restore, undoLog, removeWeight, logWeight } = useLocalData();
  const toast = useToast();
  return {
    removeMeal(entry: FoodEntry) {
      tap();
      void remove(entry);
      toast.show(`Bye bye, ${entry.name} 👋`, { label: "Undo", onPress: () => void restore(entry) });
    },
    /** After a log with no card of its own to put undo in: a repeat, say. */
    logged(entries: FoodEntry[], verb = "Logged") {
      if (!entries.length) return;
      toast.show(`${verb} ${describe(entries)}`, { label: "Undo", onPress: () => void undoLog(entries) });
    },
    removeWeighIn(log: WeightLog) {
      tap();
      void removeWeight(log.loggedOn);
      toast.show("Weigh-in removed", { label: "Undo", onPress: () => void logWeight(log.weightKg, log.loggedOn, log.note) });
    },
  };
}
