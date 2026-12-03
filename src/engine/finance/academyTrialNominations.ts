import type { GameState, ScoutReport } from "../core/types";
import type { GoalkeeperMandate } from "../core/types/goalkeeperMandate";
import { gameDateOrdinal } from "../core/gameDate";
import { ensureScoutingCaseForReport } from "../reports/scoutingCases";
import { indexLatestPlayerReports } from "../reports/reportAccountability";
import { isFirsthandVisit } from "../scout/firsthandVisit";
import { getEligibleClubsForPlacement } from "../youth/placement";
import { canPitchPlacementReport } from "../youth/placementOffers";
import { normalizeCountryKey } from "@/lib/country";

/** Only reports the owner can share with this director belong in the trial conversation. */
export function academyTrialAlternatives(state: GameState, mandate: GoalkeeperMandate) {
  const club = state.clubs[mandate.clubId];
  if (!club || state.scout.careerPath !== "independent" || mandate.status !== "accepted" || mandate.vacancy === "filled"
    || state.currentSeason !== mandate.season || state.currentWeek > mandate.deadlineWeek) return [];
  const now = gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek });
  const reports = Object.values(state.reports ?? {}).filter(r => r.scoutId === state.scout.id
    && gameDateOrdinal({ season: r.submittedSeason, week: r.submittedWeek }) <= now);
  const superseded = new Set(reports.map(r => r.supersedesReportId));
  const current = indexLatestPlayerReports(reports.filter(r => !superseded.has(r.id) && canPitchPlacementReport(state, r, club.id)), state.scout.id);
  const pool = new Map(Object.values(state.unsignedYouth).map(y => [y.player.id, y]));
  const proposals = Object.values(state.placementReports ?? {}).filter(p => p.targetClubId === club.id);
  return [...current.values()].flatMap(report => {
    const youth = pool.get(report.playerId);
    if (!youth || youth.player.id === mandate.keeper.playerId || youth.placed || youth.retired || youth.player.injured
      || !youth.discoveredBy.includes(state.scout.id) || normalizeCountryKey(youth.country) !== mandate.country
      || youth.player.position !== (mandate.keeper.position ?? "GK")
      || report.conviction === "note" || report.recommendedAction === "pass" || report.recommendedAction === "monitor"
      || !getEligibleClubsForPlacement(youth, [club], state.scout, state.leagues).length) return [];
    if (proposals.some(p => p.unsignedYouthId === youth.id && (p.clubResponse === "pending" || p.reportId === report.id
      || p.offer?.status === "open"))) return [];
    const filed = gameDateOrdinal({ season: report.submittedSeason, week: report.submittedWeek });
    if (report.decisionDeadlineSeason != null && report.decisionDeadlineWeek != null
      && gameDateOrdinal({ season: report.decisionDeadlineSeason, week: report.decisionDeadlineWeek }) < now) return [];
    const observationIds = [...new Set(report.evidenceObservationIds ?? [])].filter(id => {
      const obs = state.observations[id];
      return obs && obs.scoutId === state.scout.id && obs.playerId === youth.player.id && gameDateOrdinal(obs) <= filed && isFirsthandVisit(obs);
    });
    if (!observationIds.length) return [];
    const prospect = { playerId: youth.player.id, youthId: youth.id, position: youth.player.position, name: youth.player.firstName + " " + youth.player.lastName };
    return [{ prospect, reportId: report.id, observationIds }];
  }).sort((a, b) => a.prospect.name.localeCompare(b.prospect.name) || a.reportId.localeCompare(b.reportId));
}

export function recordAcademyTrialNomination(state: GameState, mandate: GoalkeeperMandate, report: ScoutReport): GameState {
  const linked = ensureScoutingCaseForReport(state.scoutingCases ?? {}, report, { activateReport: false });
  const id = mandate.id + "/trial-nomination";
  const delivery = { id, caseId: linked.scoutingCase.id, reportId: report.id, clubId: mandate.clubId,
    channel: "academyTrialNomination" as const, status: "delivered" as const, agencyFeeTerms: "separateAgreement" as const,
    deliveredWeek: state.currentWeek, deliveredSeason: state.currentSeason };
  return { ...state, reports: { ...state.reports, [report.id]: linked.report },
    reportDeliveries: { ...state.reportDeliveries, [id]: delivery }, scoutingCases: { ...linked.scoutingCases,
      [delivery.caseId]: { ...linked.scoutingCase, deliveryIds: [...new Set([...linked.scoutingCase.deliveryIds, id])] } } };
}
