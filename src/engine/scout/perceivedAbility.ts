/**
 * Shared helper to aggregate observation ability readings into a
 * perceived-ability summary suitable for any UI component.
 *
 * Pure engine module — no React or framework imports.
 */

import type { Observation } from "@/engine/core/types";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PerceivedAbility {
  /** Perceived current ability: 0.5–5.0, snapped to 0.5. */
  ca: number;
  /** Derived CA range lower bound (0.5–5.0). */
  caLow: number;
  /** Derived CA range upper bound (0.5–5.0). */
  caHigh: number;
  /** CA confidence 0–0.92. */
  caConfidence: number;
  /** PA range lower bound (0.5–5.0). */
  paLow: number;
  /** PA range upper bound (0.5–5.0). */
  paHigh: number;
  /** PA confidence 0–0.85. */
  paConfidence: number;
  /** Number of observations that contributed ability readings. */
  observationCount: number;
}

// ---------------------------------------------------------------------------
// Core function
// ---------------------------------------------------------------------------

/**
 * Aggregate ability readings from a player's observations into a single
 * perceived-ability summary. Each upside projection already includes the
 * scout's earlier evidence. Current ability is smoothed over three watches.
 *
 * Returns `null` if the player has no ability readings.
 */
export function getPerceivedAbility(
  observations: Observation[],
  playerId?: string,
): PerceivedAbility | null {
  const playerObs = observations.filter(
    (o) => (playerId === undefined || o.playerId === playerId) && o.abilityReading,
  ).sort((left, right) => left.season - right.season || left.week - right.week);

  if (playerObs.length === 0) return null;

  const recent = playerObs.slice(-3);

  const avgCA =
    recent.reduce((s, o) => s + o.abilityReading!.perceivedCA, 0) /
    recent.length;
  const avgCAConf =
    recent.reduce((s, o) => s + o.abilityReading!.caConfidence, 0) /
    recent.length;
  const latest = recent[recent.length - 1].abilityReading!;

  // Snap to nearest 0.5
  const ca = Math.round(avgCA * 2) / 2;
  const paLow = Math.round(latest.perceivedPALow * 2) / 2;
  const paHigh = Math.min(5.0, Math.round(latest.perceivedPAHigh * 2) / 2);

  // Derive CA range from actual observation variance, not just confidence.
  // If readings disagree widely, the range should reflect that uncertainty.
  const readings = recent.map((o) => o.abilityReading!.perceivedCA);
  const readingSpread = Math.max(...readings) - Math.min(...readings);
  const confSpread = (1 - avgCAConf) * 2.0;
  const caSpread = Math.max(readingSpread, confSpread * 0.5);
  const caLow = clamp(Math.round((ca - caSpread) * 2) / 2, 0.5, 5.0);
  const caHigh = clamp(Math.round((ca + caSpread) * 2) / 2, 0.5, 5.0);

  return {
    ca,
    caLow,
    caHigh,
    caConfidence: avgCAConf,
    paLow,
    paHigh,
    paConfidence: latest.paConfidence,
    observationCount: playerObs.length,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
