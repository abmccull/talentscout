import type { AlumniRecord, AlumniStatus, AlumniMilestone } from "../core/types";

type HistoryFact = { sourceId?: string; nationalSelection?: AlumniMilestone["nationalSelection"] };

/** Pre-source-ID international selections already carry a structured selection receipt. */
export function isSourcedAlumniEvent(event: HistoryFact): boolean {
  return Boolean(event.sourceId?.trim() || event.nationalSelection);
}

export function hasRecordedSeniorAppearance(record: AlumniRecord): boolean {
  return record.milestones.some(event => event.type === "firstTeamDebut" && isSourcedAlumniEvent(event))
    || (record.seasonStats ?? []).some(stats => stats.source === "canonicalCompetition" && stats.appearances > 0
      && (stats.postPlacementMinutes ?? 0) > 0);
}

export function deriveAlumniDisplayStatus(record: AlumniRecord): AlumniStatus {
  const status = record.currentStatus ?? "academy";
  return status === "firstTeam" && !hasRecordedSeniorAppearance(record) ? "academy" : status;
}

export function describeAlumniHistory(event: HistoryFact & { description: string }): string {
  return isSourcedAlumniEvent(event) ? event.description : `Legacy entry (source unavailable): ${event.description}`;
}
