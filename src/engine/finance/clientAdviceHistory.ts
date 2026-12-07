import type { GameState, Observation, ScoutReport } from "../core/types";
import { getScoutingSourceKey } from "../scout/abilityProjection";
import { readDecisionEvidenceObservationIds } from "../reports/archivedDecisionEvidence";

export const adviceVisitKey = (obs: Observation) => getScoutingSourceKey(obs) ?? `visit:${obs.season}:${obs.week}:${obs.context}`;

export function reportVisitKeys(state: GameState, report: ScoutReport) {
  const sources = new Set(report.evidenceWatchSourceIds ?? []);
  for (const id of [...(report.evidenceObservationIds ?? []), ...(readDecisionEvidenceObservationIds(report) ?? [])]) {
    const obs = state.observations?.[id];
    if (obs && obs.scoutId === report.scoutId) sources.add(adviceVisitKey(obs));
  }
  return sources;
}

/** Previously billed sources per subject, including work delivered through the formal report route. */
export function paidFieldworkSources(state: GameState, playerId: string, clubId?: string): Set<string> {
  const result = new Set<string>();
  for (const previous of state.finances?.clientFieldwork ?? []) {
    if (previous.status !== "delivered" || (clubId && previous.clubId !== clubId)) continue;
    for (const row of previous.advice?.citations ?? []) if (row.playerId === playerId) result.add(row.sourceId);
    const report = previous.reportId && state.reports[previous.reportId];
    if (report && playerId === (state.unsignedYouth?.[report.playerId]?.player.id ?? report.playerId)) {
      for (const key of reportVisitKeys(state, report)) result.add(key);
    }
  }
  return result;
}

export function deliveredRetainerSources(state: GameState, playerId: string, clubId: string): Set<string> {
  const delivered = new Set(state.finances?.retainerContracts?.filter(contract => contract.clubId === clubId)
    .flatMap(contract => contract.deliveredReportIds ?? []));
  const sources = new Set<string>();
  for (const report of Object.values(state.reports ?? {})) {
    if ((delivered.has(report.id) || report.retainerDelivery?.clubId === clubId)
      && (state.unsignedYouth?.[report.playerId]?.player.id ?? report.playerId) === playerId) {
      for (const key of reportVisitKeys(state, report)) sources.add(key);
    }
  }
  return sources;
}
