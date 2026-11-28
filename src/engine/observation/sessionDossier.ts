import type { ObservationContext, Player, Scout } from "../core/types";
import type { ObservationSession } from "./types";

/** An interview, selected statistic or briefing is a source note, not a live attribute reading. */
export function collectIndirectSessionNotes(session: ObservationSession, sessionPlayerId: string): string[] {
  const isSubject = session.targetPlayerId === sessionPlayerId;
  return session.phases.flatMap((phase) => {
    if (session.mode === "analysis") {
      const point = phase.dataPoints?.find((candidate) => candidate.id === phase.dataPointResolution?.pointId);
      if (!point || point.hasEvidence === false || point.playerId !== sessionPlayerId) return [];
      return [`${point.label}: ${point.value}`];
    }
    if (!isSubject) return [];
    if (session.mode === "investigation") {
      return Object.values(phase.dialogueChoiceResolutions ?? {}).map((choice) =>
        `${session.sourceContactName ?? "Interview"} — ${choice.optionText} ${choice.narrativeText}`);
    }
    if (session.mode === "quickInteraction" && phase.choiceResolution) {
      return [`Briefing decision: ${phase.choiceResolution.choiceText}`];
    }
    return [];
  });
}

export function indirectSessionObservation(
  session: ObservationSession,
  player: Player,
  scout: Scout,
  context: ObservationContext,
  notes: string[],
) {
  return {
    id: `obs_${session.id}_${player.id}`, playerId: player.id, scoutId: scout.id,
    sourceSessionId: session.id, activityInstanceId: session.activityInstanceId,
    season: session.startedAtSeason, week: session.startedAtWeek,
    context, notes, attributeReadings: [], flaggedMoments: [],
  };
}
