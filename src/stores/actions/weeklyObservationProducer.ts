/**
 * The sole adapter from weekly/background activities into observation truth.
 * Interactive sessions keep their own explicit situation, while every
 * automatic producer routes through these helpers before perception runs.
 */

import { getSeasonalAttributeRevealBonus } from "@/engine/core/seasonEventModifiers";
import { getObservationRegionalAccuracy } from "@/engine/world/regions";
import type {
  ActivityType,
  GameState,
  Observation,
  ObservationContext,
  Player,
  Scout,
  TournamentEvent,
  UnsignedYouth,
} from "@/engine/core/types";
import {
  createBackgroundObservationSituation,
  getBackgroundActivityTypeForContext,
} from "@/engine/observation/backgroundSituation";
import type { RNG } from "@/engine/rng";
import { observePlayerLight } from "@/engine/scout/perception";
import { processVenueObservation } from "@/engine/youth/venues";
import {
  checkMasteryPerkUnlocks,
  getMasteryPerkModifiers,
} from "@/engine/specializations/masteryPerks";

function getPlayerObservationHistory(
  observations: readonly Observation[],
  playerId: string,
): Observation[] {
  return observations.filter((observation) => observation.playerId === playerId);
}

function getMasteryObservationEffect(scout: Scout, context: ObservationContext): {
  extraAttributes: number;
  notes: string[];
} {
  const mastery = getMasteryPerkModifiers(checkMasteryPerkUnlocks(scout));
  const liveOrVideo = context === "liveMatch"
    || context === "videoAnalysis"
    || context === "deepVideoAnalysis";
  const training = context === "trainingGround" || context === "academyVisit";
  const notes: string[] = [];
  let extraAttributes = 0;
  if (mastery.canDetectSignatureMoves && liveOrVideo) {
    extraAttributes += 1;
    notes.push("A distinctive technical pattern is worth checking for repetition in another context.");
  }
  if (mastery.bodyLanguageAttributes.length > 0 && (liveOrVideo || training)) {
    extraAttributes += 1;
    notes.push("The player's pressure cues added mental context, but one body-language read is not a verdict.");
  }
  if (mastery.canAssessCharacter && training) {
    extraAttributes += 1;
    notes.push("Response to coaching added a character cue that should be tested over another visit.");
  }
  return { extraAttributes: Math.min(2, extraAttributes), notes };
}

interface WeeklyObservationBaseInput {
  state: GameState;
  rng: RNG;
  scout: Scout;
  context: ObservationContext;
  existingObservations: Observation[];
  activityType?: ActivityType;
  countryId?: string;
  venueType?: string;
  activityInstanceId?: string;
  watchSourceId?: string;
  occurrenceKey?: string | number;
}
export interface ProduceWeeklyPlayerObservationInput extends WeeklyObservationBaseInput {
  player: Player;
  extraAttributes?: number;
}

export function produceWeeklyPlayerObservation(
  input: ProduceWeeklyPlayerObservationInput,
): Observation {
  const memoryDetailBonus = input.scout.attributes.memory >= 15 ? 1 : 0;
  const masteryEffect = getMasteryObservationEffect(input.scout, input.context);
  const playerObservations = getPlayerObservationHistory(
    input.existingObservations,
    input.player.id,
  );
  const activityType = input.activityType
    ?? getBackgroundActivityTypeForContext(input.context);
  const evidence = createBackgroundObservationSituation({
    state: input.state,
    activityType,
    observationContext: input.context,
    player: input.player,
    existingObservations: input.existingObservations,
    playerObservationCount: playerObservations.length,
    countryId: input.countryId,
    venueType: input.venueType,
    activityInstanceId: input.activityInstanceId,
    occurrenceKey: input.occurrenceKey,
  });
  const seasonalRevealBonus = getSeasonalAttributeRevealBonus(input.state);
  const seasonalExtraAttributes = seasonalRevealBonus >= 0.35 ? 2 : seasonalRevealBonus >= 0.15 ? 1 : 0;
  const baseRegionalAccuracy = getObservationRegionalAccuracy(
    input.scout,
    evidence.situation.countryId,
    input.state.regionalKnowledge,
  );
  const effectiveRegionalAccuracy = seasonalRevealBonus !== 0
    ? Math.max(0.2, Math.min(1, baseRegionalAccuracy + seasonalRevealBonus * 0.35))
    : baseRegionalAccuracy;
  const observation = observePlayerLight(
    input.rng,
    input.player,
    input.scout,
    input.context,
    playerObservations,
    (input.extraAttributes ?? 0) + memoryDetailBonus + masteryEffect.extraAttributes + seasonalExtraAttributes,
    {
      situation: evidence.situation,
      watchSourceId: input.watchSourceId,
      regionalAccuracy: effectiveRegionalAccuracy,
      activityInstanceId: evidence.activityInstanceId,
      difficulty: input.state.difficulty,
    },
  );
  return {
    ...observation,
    notes: [
      ...observation.notes,
      ...masteryEffect.notes,
      ...(seasonalExtraAttributes > 0
        ? [`Seasonal exposure sharpened observation clarity (+${Math.round(seasonalRevealBonus * 100)}%).`]
        : []),
    ],
    week: input.state.currentWeek,
    season: input.state.currentSeason,
  };
}

export interface ProduceWeeklyVenueObservationInput extends WeeklyObservationBaseInput {
  youth: UnsignedYouth;
  extraAttributes?: number;
  tournament?: TournamentEvent;
}

export function produceWeeklyVenueObservation(
  input: ProduceWeeklyVenueObservationInput,
): ReturnType<typeof processVenueObservation> {
  const memoryDetailBonus = input.scout.attributes.memory >= 15 ? 1 : 0;
  const masteryEffect = getMasteryObservationEffect(input.scout, input.context);
  const playerObservations = getPlayerObservationHistory(
    input.existingObservations,
    input.youth.player.id,
  );
  const activityType = input.activityType
    ?? getBackgroundActivityTypeForContext(input.context);
  const evidence = createBackgroundObservationSituation({
    state: input.state,
    activityType,
    observationContext: input.context,
    player: input.youth.player,
    existingObservations: input.existingObservations,
    playerObservationCount: playerObservations.length,
    countryId: input.tournament?.countryKey ?? input.tournament?.country ?? input.countryId,
    venueType: input.venueType ?? input.tournament?.id ?? input.context,
    activityInstanceId: input.activityInstanceId,
    occurrenceKey: input.occurrenceKey,
  });
  const result = processVenueObservation(
    input.rng,
    input.scout,
    input.youth,
    input.context,
    playerObservations,
    input.state.currentWeek,
    input.state.currentSeason,
    (input.extraAttributes ?? 0) + memoryDetailBonus + masteryEffect.extraAttributes,
    input.tournament,
    {
      situation: evidence.situation,
      watchSourceId: input.watchSourceId,
      regionalAccuracy: getObservationRegionalAccuracy(input.scout, evidence.situation.countryId, input.state.regionalKnowledge),
      activityInstanceId: evidence.activityInstanceId,
      difficulty: input.state.difficulty,
    },
  );
  return {
    ...result,
    observation: {
      ...result.observation,
      notes: [...result.observation.notes, ...masteryEffect.notes],
    },
  };
}
