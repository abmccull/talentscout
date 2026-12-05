import type { Observation, ObservationContext } from "../core/types";

const IN_PERSON_CONTEXTS = new Set<ObservationContext>([
  "liveMatch", "trainingGround", "youthTournament", "academyVisit", "schoolMatch",
  "grassrootsTournament", "streetFootball", "academyTrialDay", "youthFestival",
  "followUpSession", "reserveMatch", "agentShowcase", "trialMatch",
]);

/** A visit verifies a source only if the scout retained something they actually saw. */
export function isFirsthandVisit(observation: Observation): boolean {
  return IN_PERSON_CONTEXTS.has(observation.context) && Boolean(
    observation.fieldworkMarkIds?.length || observation.eyeTestMarkIds?.length || observation.flaggedMoments?.length || observation.attributeReadings?.length,
  );
}
