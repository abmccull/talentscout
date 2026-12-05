import type { ClubResponse, GameDate, GameState, ReportDelivery, ScoutReport } from "../core/types";
import { gameDateOrdinal } from "../core/gameDate";

export function employerRecommendation(report: ScoutReport, response: ClubResponse, clubId: string): ReportDelivery | undefined {
  const audience = response.clubId ?? report.intendedClubId;
  if (audience !== clubId || (report.intendedClubId && report.intendedClubId !== clubId) || !report.caseId
    || response.reportId !== report.id || !["interested","trial"].includes(response.response)
    || report.conviction === "note" || report.recommendedAction === "pass" || report.recommendedAction === "monitor"
    || gameDateOrdinal(response) < gameDateOrdinal({ season:report.submittedSeason,week:report.submittedWeek })) return;
  return { id:"employer-recommendation:"+clubId+":"+report.id,caseId:report.caseId, reportId:report.id,clubId,
    channel:"employerRecommendation",status:"delivered",deliveredSeason:response.season,deliveredWeek:response.week };
}

/** Old saves can recover a prior club response only when the original document identifies its audience. */
export function employerNegotiationSources(state: GameState, playerId: string, clubId: string, date: GameDate) {
  const deliveries = new Map<string,ReportDelivery>();
  if (state.scout.careerPath !== "club" || state.scout.currentClubId !== clubId) return deliveries;
  function add(delivery: ReportDelivery) {
    const report = delivery.reportId && state.reports[delivery.reportId];
    if (delivery.clubId !== clubId || !report || report.scoutId !== state.scout.id || report.playerId !== playerId
      || report.conviction === "note" || report.recommendedAction === "pass" || report.recommendedAction === "monitor"
      || (report.intendedClubId && report.intendedClubId !== clubId) || gameDateOrdinal(date) < gameDateOrdinal({
        season:delivery.deliveredSeason,week:delivery.deliveredWeek })) return;
    deliveries.set(delivery.id,delivery);
  }
  for (const delivery of Object.values(state.reportDeliveries ?? {})) add(delivery);
  for (const response of state.clubResponses ?? []) {
    const report = state.reports[response.reportId];
    if (report?.playerId !== playerId || report.scoutId !== state.scout.id) continue;
    const recovered = employerRecommendation(report,response,clubId);
    if (recovered && !deliveries.has(recovered.id)) add(recovered);
  }
  return deliveries;
}
