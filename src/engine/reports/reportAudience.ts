import { isClubBlacklisted } from "../network/clubAccess";
import type { GameState, ScoutReport } from "../core/types";
import { getCommissionDisclosureRisk } from "../youth/caseWork";
import { reportVisitKeys } from "../finance/clientAdviceHistory";
import { goalkeeperFirstCallClub } from "../finance/goalkeeperFirstCall";

export interface ReportMarketAudience {
  targetClubId?: string;
  restriction?: string;
}

/** Resolve the actual audience before advertising a report or taking payment for a new disclosure. */
export function getReportMarketAudience(state: GameState, report: ScoutReport, targetClubId: string | undefined, exclusive: boolean): ReportMarketAudience {
  if (report.briefId && !state.youthRecruitmentBriefs?.[report.briefId]) return { restriction: "This report's commissioning brief is unavailable." };
  const confidential = getCommissionDisclosureRisk(state, report.playerId, "");
  if (confidential && confidential.creditor.kind !== "club") return { restriction: "A confidentiality commitment protects this case." };
  const scoped = [goalkeeperFirstCallClub(state, report.playerId), report.intendedClubId, report.briefId && state.youthRecruitmentBriefs[report.briefId].clubId,
    state.scout.careerPath === "club" && state.scout.currentClubId, confidential?.creditor.id, targetClubId]
    .filter((id): id is string => Boolean(id));
  if (exclusive) {
    for (const delivery of report.seniorPassDeliveries ?? []) scoped.push(delivery.clubId);
    if (report.retainerDelivery) scoped.push(report.retainerDelivery.clubId);
    const sources = reportVisitKeys(state, report);
    if (report.urgentAssessmentDelivery) scoped.push(report.urgentAssessmentDelivery.clubId);
    for (const previous of Object.values(state.reports ?? {})) {
      if (previous.id === report.id || !previous.urgentAssessmentDelivery || previous.playerId !== report.playerId) continue;
      if ([...reportVisitKeys(state, previous)].some(source => sources.has(source))) {
        scoped.push(previous.urgentAssessmentDelivery.clubId);
      }
    }
    const playerId = state.unsignedYouth?.[report.playerId]?.player.id ?? report.playerId;
    for (const job of state.finances?.clientFieldwork ?? []) {
      if (job.advice?.citations.some(row => row.playerId === playerId && sources.has(row.sourceId))) scoped.push(job.clubId);
    }
    // A direct delivery is a real disclosure even if no money changed hands or the academy declined.
    for (const delivery of Object.values(state.reportDeliveries ?? {})) {
      if (delivery.reportId === report.id && delivery.channel !== "marketplaceSale") scoped.push(delivery.clubId);
    }
  }
  const allowed = new Set(scoped);
  if (allowed.size > 1) return { restriction: exclusive
    ? "This report's prior recipients and commitments rule out that exclusive sale."
    : "The proposed buyer is outside this report's agreed audience." };
  const target = scoped[0];
  if (target && getCommissionDisclosureRisk(state, report.playerId, target)) return { restriction: "A confidentiality commitment protects this case." };
  return { targetClubId: target };
}

export function getPlacementReportAudience(state: GameState, report: ScoutReport): ReportMarketAudience {
  const rights = getReportMarketAudience(state, report, undefined, false);
  if (rights.restriction) return rights;
  const exclusive = state.finances?.reportListings?.find(listing =>
    listing.reportId === report.id && listing.isExclusive && (listing.status === "active" || listing.status === "sold"));
  if (!exclusive) return rights;
  const recipient = exclusive.status === "sold" ? exclusive.buyerClubId : exclusive.targetClubId;
  if (!recipient || (rights.targetClubId && rights.targetClubId !== recipient)) return { restriction: "This version is reserved for an exclusive buyer." };
  return { targetClubId: recipient };
}

export function canPitchPlacementReport(state: GameState, report: ScoutReport, clubId: string): boolean {
  if (state.scout?.careerPath === "independent" && isClubBlacklisted(state.finances, clubId)) return false;
  const rights = getPlacementReportAudience(state, report);
  return !rights.restriction && (!rights.targetClubId || rights.targetClubId === clubId);
}
