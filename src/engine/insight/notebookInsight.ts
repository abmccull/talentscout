import { ATTRIBUTE_DOMAINS, type Observation, type PlayerAttribute } from "../core/types";
import { markDomain } from "../observation/eyeTestNotebook";
import type { ObservationSession } from "../observation/types";
import type { InsightActionId } from "./types";

const domainForMoment = {
  technicalAction: "technical", tacticalDecision: "tactical", physicalTest: "physical",
  mentalResponse: "mental", characterReveal: "hidden",
} as const;

export interface NotebookInsightScope {
  session: ObservationSession;
  targetPlayerId?: string;
  corroborated: boolean;
}

/** Materialize the pitch-side evidence that the scout actually owns. Never pass future phases to an Insight. */
export function notebookInsightScope(session: ObservationSession, scoutId: string, history: readonly Observation[]): NotebookInsightScope {
  const marks = (session.eyeTestMarks ?? []).filter((mark) => !mark.contextual);
  const targetPlayerId = marks.at(-1)?.playerId;
  const prior = history.filter((observation) => observation.playerId === targetPlayerId
    && observation.scoutId === scoutId && observation.sourceSessionId !== session.id
    && (!observation.watchSourceId || observation.watchSourceId !== session.watchSourceId)
    && (!observation.matchId || "fixture:" + observation.matchId !== session.watchSourceId));
  const marksById = new Map(marks.filter((mark) => mark.playerId === targetPlayerId).map((mark) => [mark.id, mark]));
  let corroborated = false;
  const phases = session.phases.slice(0, session.currentPhaseIndex + 1).map((phase) => {
    const moments = session.flaggedMoments.flatMap((flag) => {
      const mark = marksById.get(flag.id);
      if (flag.phaseIndex !== phase.index || !mark || mark.interpretation === "noConclusion"
        || !mark.supported.includes(mark.interpretation)) return [];
      const domain = domainForMoment[markDomain(mark)];
      const readings = prior.flatMap((observation) => observation.attributeReadings)
        .filter((reading) => ATTRIBUTE_DOMAINS[reading.attribute] === domain);
      const attributesHinted = [...new Set<PlayerAttribute>(readings.map((reading) => reading.attribute))];
      if (attributesHinted.length) corroborated = true;
      const quality = readings.length ? Math.max(1, Math.min(10, Math.round(
        readings.reduce((total, reading) => total + reading.perceivedValue, 0) / readings.length / 2))) : 5;
      return [{ ...flag.moment, quality, attributesHinted, isStandout: false }];
    });
    return { ...phase, moments };
  });
  return { session: { ...session, phases }, targetPlayerId, corroborated };
}

export function notebookInsightBlockReason(action: InsightActionId, scope: NotebookInsightScope): string | undefined {
  if (action === "networkPulse" || action === "territoryMastery" || action === "algorithmicEpiphany" || action === "marketBlindSpot") return;
  if (!scope.targetPlayerId) return "Save a mark on the player you want to review.";
  if (action !== "theVerdict" && !scope.corroborated) return "This read needs an independent observation in the same area.";
}
