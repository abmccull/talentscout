import type { GroundSnapshot } from "../world/observationGroundTypes";

export type WitnessedGround = Pick<GroundSnapshot, "groundName" | "pitchName" | "locality">;

export function witnessedGround(ground: GroundSnapshot): WitnessedGround {
  return { groundName: ground.groundName, pitchName: ground.pitchName, locality: ground.locality };
}

export function witnessedGroundLabel(ground: WitnessedGround): string {
  return [...new Set([ground.groundName, ground.pitchName, ground.locality].filter(Boolean))].join(" · ");
}
