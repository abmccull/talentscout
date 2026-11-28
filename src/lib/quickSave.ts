import { MAX_MANUAL_SLOTS } from "./db";
import { useGameStore } from "@/stores/gameStore";

/** Refresh both providers before choosing a free slot. Incompatible and damaged saves reserve their slots. */
export async function availableQuickSaveSlot(): Promise<number | null> {
  const store = useGameStore.getState();
  const career = store.gameState?.scout.id;
  await store.refreshSaveSlots();
  const current = useGameStore.getState();
  if (!career || current.gameState?.scout.id !== career) throw new Error("Active career changed while saving.");
  const occupied = new Set(current.saveSlots.map((save) => save.slot));
  for (let slot = 1; slot <= MAX_MANUAL_SLOTS; slot++) {
    if (!occupied.has(slot)) return slot;
  }
  return null;
}
