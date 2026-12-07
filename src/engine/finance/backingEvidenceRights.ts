import type { GameState, ScoutReport } from "../core/types";
import { getCommissionDisclosureRisk } from "../youth/caseWork";
import { canPitchPlacementReport } from "../reports/reportAudience";
import { readDecisionEvidenceObservationIds } from "../reports/archivedDecisionEvidence";
import { reportVisitKeys } from "./clientAdviceHistory";

function reportSources(state: GameState, report: ScoutReport) {
  const ids = new Set([report.id,...reportVisitKeys(state,report),...(report.evidenceObservationIds ?? []),
    ...(readDecisionEvidenceObservationIds(report) ?? []),...(report.evidenceAssessment?.evidenceIds ?? [])]);
  for (const id of [...ids]) {
    const observation = state.observations?.[id];
    if (observation?.scoutId !== report.scoutId || observation.playerId !== report.playerId) continue;
    for (const key of [observation.watchSourceId,observation.matchId,observation.sourceSessionId,observation.activityInstanceId,
      ...(observation.eyeTestMarkIds ?? [])]) if (key) ids.add(key);
  }
  for (const mark of report.evidenceAssessment?.witnessedMarks ?? []) { ids.add(mark.id); ids.add(mark.clipId); }
  for (const clip of report.evidenceAssessment?.filedFilm ?? []) ids.add(clip.id);
  if (report.staffVacancySource) ids.add(report.staffVacancySource.workProductId);
  return ids;
}

function reportAllowed(state: GameState, report: ScoutReport, clubId: string) {
  if (report.staffVacancySource || (report.intendedClubId && report.intendedClubId !== clubId)) return false;
  return canPitchPlacementReport(state,report,clubId);
}

/** An independently written revision cannot strip an existing restriction from its underlying evidence. */
export function backingRestrictedSources(state: GameState, playerId: string, clubId: string) {
  const restricted = new Set<string>();
  for (const report of Object.values(state.reports ?? {})) {
    if (report.playerId === playerId && report.scoutId === state.scout.id && !reportAllowed(state,report,clubId))
      for (const key of reportSources(state,report)) restricted.add(key);
  }
  for (const work of state.finances?.staffWorkProducts ?? []) {
    if (work.playerId === playerId && ((work.clientClubId && work.clientClubId !== clubId) || ["keptPrivate","passedPrivate","rejected"].includes(work.status))) {
      restricted.add(work.id);
      if (work.fixtureVisit) restricted.add(work.fixtureVisit.id);
    }
  }
  return restricted;
}

export function backingReportEvidenceAllowed(state: GameState, report: ScoutReport, clubId: string) {
  if (!state.clubs[clubId] || report.scoutId !== state.scout.id || getCommissionDisclosureRisk(state,report.playerId,clubId)
    || !reportAllowed(state,report,clubId)) return false;
  const restricted = backingRestrictedSources(state,report.playerId,clubId);
  for (const key of reportSources(state,report)) if (restricted.has(key)) return false;
  return true;
}
