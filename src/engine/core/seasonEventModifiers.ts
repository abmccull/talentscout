/**
 * Pure leaf aggregator for active season-event modifiers.
 *
 * Kept dependency-light (only types + seasonEvents) so simulation consumers
 * across finance, transfers, perception, youth intake, and matchday eligibility
 * can query active seasonal modifiers without creating import cycles.
 */

import type { GameState, SeasonEvent, SeasonEventEffect } from "./types";
import { getActiveSeasonEvents } from "./seasonEvents";

export interface ActiveEffectModifiers {
  /** Multiplicative modifier on transfer & marketplace pricing (e.g., 0.2 = +20%). */
  transferPriceModifier: number;
  /** Multiplicative modifier on scouting & travel costs (e.g., -0.4 = -40%). */
  scoutingCostModifier: number;
  /** Additive modifier on weekly fatigue change (scaled ×10 to scout fatigue points). */
  fatigueModifier: number;
  /** Flat reputation bonus applied this week. */
  reputationBonus: number;
  /** Multiplicative modifier on youth intake volume & discovery quality. */
  youthIntakeModifier: number;
  /** Fraction of senior internationals away on duty during international breaks (0–0.25). */
  playerAvailabilityReduction: number;
  /** Multiplicative modifier on injury risk (e.g., 0.2 = +20%). */
  injuryRiskModifier: number;
  /** Multiplicative bonus on observation clarity & attribute reveal depth. */
  attributeRevealBonus: number;
}

export function emptySeasonEffectModifiers(): ActiveEffectModifiers {
  return {
    transferPriceModifier: 0,
    scoutingCostModifier: 0,
    fatigueModifier: 0,
    reputationBonus: 0,
    youthIntakeModifier: 0,
    playerAvailabilityReduction: 0,
    injuryRiskModifier: 0,
    attributeRevealBonus: 0,
  };
}

export function getEffectiveSeasonEventEffects(event: SeasonEvent): SeasonEventEffect[] {
  if (
    event.resolved
    && event.choiceSelected !== undefined
    && event.choices
    && event.choices[event.choiceSelected]
  ) {
    return event.choices[event.choiceSelected].effects;
  }
  return event.effects ?? [];
}

function accumulateEffect(
  mods: ActiveEffectModifiers,
  effect: SeasonEventEffect,
): ActiveEffectModifiers {
  const result = { ...mods };
  switch (effect.type) {
    case "transferPriceModifier":
      result.transferPriceModifier += effect.value;
      break;
    case "scoutingCostModifier":
      result.scoutingCostModifier += effect.value;
      break;
    case "fatigueModifier":
      result.fatigueModifier += effect.value;
      break;
    case "reputationBonus":
      result.reputationBonus += effect.value;
      break;
    case "youthIntake":
      result.youthIntakeModifier += effect.value;
      break;
    case "playerAvailability":
      result.playerAvailabilityReduction += Math.abs(effect.value);
      break;
    case "injuryRiskModifier":
      result.injuryRiskModifier += effect.value;
      break;
    case "attributeRevealBonus":
      result.attributeRevealBonus += effect.value;
      break;
  }
  return result;
}

export function getActiveEffectModifiers(
  activeEvents: readonly SeasonEvent[],
): ActiveEffectModifiers {
  let mods = emptySeasonEffectModifiers();
  for (const event of activeEvents) {
    const effects = getEffectiveSeasonEventEffects(event);
    for (const effect of effects) {
      mods = accumulateEffect(mods, effect);
    }
  }
  return mods;
}

export type SeasonModifierStateSlice = Partial<Pick<GameState, "seasonEvents" | "currentWeek" | "scout">> | undefined;

export function getActiveSeasonEventModifiersForState(
  state: SeasonModifierStateSlice,
): ActiveEffectModifiers {
  if (!state?.seasonEvents?.length || state.currentWeek === undefined) return emptySeasonEffectModifiers();
  const active = getActiveSeasonEvents(state.seasonEvents, state.currentWeek);
  if (active.length === 0) return emptySeasonEffectModifiers();
  const scoutSpec = state.scout?.primarySpecialization;
  const relevant = scoutSpec
    ? active.filter(
        (event) =>
          !event.relevantSpecializations
          || event.relevantSpecializations.length === 0
          || event.relevantSpecializations.includes(scoutSpec),
      )
    : active;
  if (relevant.length === 0) return emptySeasonEffectModifiers();
  return getActiveEffectModifiers(relevant);
}

/** Clamped cost multiplier derived from active seasonal scoutingCostModifier (0.5x–1.5x). */
export function getSeasonalScoutingCostMultiplier(
  state: SeasonModifierStateSlice,
): number {
  const mod = getActiveSeasonEventModifiersForState(state).scoutingCostModifier;
  return Math.max(0.5, Math.min(1.5, 1 + mod));
}

/** Clamped transfer/marketplace pricing multiplier derived from active transferPriceModifier (0.65x–1.45x). */
export function getSeasonalTransferPriceMultiplier(
  state: SeasonModifierStateSlice,
): number {
  const mod = getActiveSeasonEventModifiersForState(state).transferPriceModifier;
  return Math.max(0.65, Math.min(1.45, 1 + mod));
}

/** Clamped youth intake volume multiplier derived from active youthIntake modifier (0.7x–1.6x). */
export function getSeasonalYouthIntakeMultiplier(
  state: SeasonModifierStateSlice,
): number {
  const mod = getActiveSeasonEventModifiersForState(state).youthIntakeModifier;
  return Math.max(0.7, Math.min(1.6, 1 + mod));
}

/** Clamped international-break senior call-up fraction (0–0.25). */
export function getSeasonalInternationalCallUpFraction(
  state: SeasonModifierStateSlice,
): number {
  const reduction = getActiveSeasonEventModifiersForState(state).playerAvailabilityReduction;
  return Math.max(0, Math.min(0.25, reduction));
}

/** Clamped attribute reveal clarity bonus from active season events (-0.3 to +0.6). */
export function getSeasonalAttributeRevealBonus(
  state: SeasonModifierStateSlice,
): number {
  const bonus = getActiveSeasonEventModifiersForState(state).attributeRevealBonus;
  return Math.max(-0.3, Math.min(0.6, bonus));
}
