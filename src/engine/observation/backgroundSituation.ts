/**
 * Deterministic situation construction for weekly/background observations.
 *
 * This module deliberately does not consume the simulation RNG stream. A
 * situation is derived from persisted state, the scheduled activity, and the
 * player's longitudinal observation ordinal, so manual advancement, batch
 * advancement, and save/reload all produce the same evidence conditions.
 */

import { getScheduledActivityInstances } from "@/engine/core/calendar";
import type {
  ActivityType,
  GameState,
  Observation,
  ObservationContext,
  Player,
} from "@/engine/core/types";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { getObservationRegionalKnowledge } from "@/engine/world/regions";
import { getObservationVenueCountry, getPlayerScoutingCountry } from "@/engine/world/regionalPresence";
import {
  getScoutHomeCountry,
  isScoutAbroad,
} from "@/engine/world/travel";
import { normalizeCountryKey } from "@/lib/country";
import { resolveStateCountrySeasonCalendar } from "@/engine/world/culturalCalendarState";
import { resolvePersistedCountryCalendarEffects } from "@/engine/world/footballCultureCalendar";
import {
  createObservationSituation,
  type ObservationSituationSnapshot,
} from "./situations";

export interface BackgroundObservationSituationInput {
  state: GameState;
  activityType: ActivityType;
  observationContext: ObservationContext;
  player: Player;
  existingObservations: readonly Observation[];
  playerObservationCount?: number;
  countryId?: string;
  venueType?: string;
  activityInstanceId?: string;
  /** Additional stable identity for previews or multiple same-week watches. */
  occurrenceKey?: string | number;
}
export interface BackgroundObservationEvidenceContext {
  situation: ObservationSituationSnapshot;
  activityInstanceId?: string;
}

const CONTEXT_ACTIVITY_MAP: Record<ObservationContext, ActivityType> = {
  liveMatch: "scoutingMission",
  trainingGround: "trainingVisit",
  videoAnalysis: "watchVideo",
  academyVisit: "academyVisit",
  youthTournament: "youthTournament",
  reserveMatch: "reserveMatch",
  oppositionAnalysis: "oppositionAnalysis",
  agentShowcase: "agentShowcase",
  trialMatch: "trialMatch",
  schoolMatch: "schoolMatch",
  grassrootsTournament: "grassrootsTournament",
  streetFootball: "streetFootball",
  academyTrialDay: "academyTrialDay",
  youthFestival: "youthFestival",
  followUpSession: "followUpSession",
  parentCoachMeeting: "parentCoachMeeting",
  databaseQuery: "databaseQuery",
  statsBriefing: "statsBriefing",
  deepVideoAnalysis: "deepVideoAnalysis",
};

/** Shared mapping used by every background producer when no richer activity is known. */
export function getBackgroundActivityTypeForContext(
  context: ObservationContext,
): ActivityType {
  return CONTEXT_ACTIVITY_MAP[context];
}

function canonicalCountry(value?: string): string | undefined {
  const normalized = normalizeCountryKey(value);
  if (normalized) return normalized;
  const fallback = value?.trim().toLowerCase();
  return fallback || undefined;
}

/** Day-specific, instance-backed and legacy schedule keys all refer to the same venue. */
export function resolveObservationActivity(
  state: GameState,
  activityType: ActivityType,
  playerId?: string,
  explicitId?: string,
) {
  if (!state.schedule) return undefined;
  const instances = getScheduledActivityInstances(state.schedule)
    .filter((instance) => instance.activity.type === activityType);
  if (explicitId) return instances.find(({ activity, key, slotIndexes }) =>
    key === explicitId || activity.instanceId === explicitId
    || slotIndexes.some((day) => getInteractiveActivityCompletionKey(activity, day) === explicitId),
  );
  return instances.find((instance) => playerId && instance.activity.targetId === playerId) ?? instances[0];
}

/**
 * Build the one persisted situation snapshot used by all non-interactive
 * observation pipelines. This function is pure and stable for equivalent
 * persisted input.
 */
export function createBackgroundObservationSituation(
  input: BackgroundObservationSituationInput,
): BackgroundObservationEvidenceContext {
  const scheduled = resolveObservationActivity(input.state, input.activityType, input.player.id, input.activityInstanceId);
  const bookedDay = scheduled?.slotIndexes.find(day => getInteractiveActivityCompletionKey(scheduled.activity, day) === input.activityInstanceId);
  const ground = bookedDay == null ? scheduled?.activity.observationGround : input.state.schedule.activities[bookedDay]?.observationGround;
  const countryId = ground?.country ?? canonicalCountry(input.countryId)
    ?? getObservationVenueCountry(input.state, scheduled?.activity.targetId)
    ?? getPlayerScoutingCountry(input.state, input.player)
    ?? canonicalCountry(
      isScoutAbroad(input.state.scout, input.state.currentWeek, input.state.currentSeason)
        ? input.state.scout.travelBooking?.destinationCountry
        : getScoutHomeCountry(input.state.scout),
    );
  const regionalKnowledge = getObservationRegionalKnowledge(input.state.regionalKnowledge, countryId);
  const culturalCalendar = resolveStateCountrySeasonCalendar(
    input.state,
    countryId,
    input.state.currentSeason,
  );
  const calendarEffects = resolvePersistedCountryCalendarEffects(
    culturalCalendar,
    input.state.currentWeek,
  );
  const activeTravelCountry = isScoutAbroad(input.state.scout, input.state.currentWeek, input.state.currentSeason)
    ? canonicalCountry(input.state.scout.travelBooking?.destinationCountry)
    : undefined;
  const travelPosture = countryId && activeTravelCountry === countryId
    ? input.state.scout.travelBooking?.posture
    : undefined;
  const observationOrdinal = input.playerObservationCount
    ?? input.existingObservations.filter(
      (observation) => observation.playerId === input.player.id,
    ).length;
  const activityInstanceId = input.activityInstanceId ?? scheduled?.key;
  const occurrenceKey = input.occurrenceKey ?? observationOrdinal;
  const seed = [
    input.state.seed,
    `s${input.state.currentSeason}`,
    `w${input.state.currentWeek}`,
    activityInstanceId ?? input.activityType,
    input.observationContext,
    input.player.id,
    `observation-${observationOrdinal}`,
    `occurrence-${occurrenceKey}`,
  ].join(":");

  return {
    activityInstanceId,
    situation: createObservationSituation({
      activityType: input.activityType,
      seed,
      venueType: ground?.setting ?? input.venueType ?? input.observationContext,
      ...(ground ? { atmosphere: { chaosLevel: 0.28, amplifiedAttributes: [], dampenedAttributes: [],
        crowdIntensity: Math.min(1, ground.crowd / 600), weather: ground.indoor ? undefined : ground.weather } } : {}),
      countryId,
      travelPosture,
      culturalInsights: regionalKnowledge?.culturalInsights,
      calendarEffects,
    }),
  };
}
