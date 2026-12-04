import type { PlacementFamilyPriority } from "../core/types";
import { createRNG } from "../rng";

/** The family's briefing and its eventual offer decision share the same preference. */
export function placementFamilyPriority(seed: string, playerId: string): PlacementFamilyPriority {
  return createRNG(`${seed}/family-priority/${playerId}`).pick(["home", "coaching", "minutes"] as const);
}
