import type { GameDate, GameState, ScoutReport } from "../core/types";
import { gameDateOrdinal } from "../core/gameDate";

type DeliveryRecords = Pick<GameState, "scout" | "reports">
  & Partial<Pick<GameState, "reportDeliveries" | "clubDecisions">>;

export interface ProfessionalDelivery {
  sourceId: string;
  playerId: string;
  clubId: string;
  date: GameDate;
  commissioned: boolean;
  reportIds: Set<string>;
}

/** Derive a single actual delivery from records that can describe the same work. */
export function professionalDeliveries(
  state: DeliveryRecords,
  finances: GameState["finances"],
  includesDate: (date: GameDate) => boolean,
): ProfessionalDelivery[] {
  const deliveries = new Map<string, ProfessionalDelivery>();
  const add = (sourceId: string, playerId: string, clubId: string, date: GameDate, commissioned: boolean, reportId?: string) => {
    if (!includesDate(date)) return;
    const key = JSON.stringify([playerId, clubId, date.season, date.week]);
    const existing = deliveries.get(key);
    const reportIds = existing?.reportIds ?? new Set<string>();
    if (reportId) reportIds.add(reportId);
    if (existing?.commissioned) return;
    deliveries.set(key, { sourceId, playerId, clubId, date, commissioned, reportIds });
  };
  const belongsToScout = (report: ScoutReport | undefined, date: GameDate): report is ScoutReport =>
    Boolean(report?.scoutId === state.scout.id && gameDateOrdinal({ season: report.submittedSeason, week: report.submittedWeek })
      <= gameDateOrdinal(date));

  for (const delivery of Object.values(state.reportDeliveries ?? {})) {
    const date = { season: delivery.deliveredSeason, week: delivery.deliveredWeek };
    if (!delivery.reportId || !includesDate(date)) continue;
    const report = state.reports[delivery.reportId];
    if (!belongsToScout(report, date) || report.caseId !== delivery.caseId) continue;
    const response = delivery.decisionId ? state.clubDecisions?.[delivery.decisionId] : undefined;
    add(delivery.id, report.playerId, delivery.clubId, date,
      delivery.channel === "marketplaceSale" || delivery.channel === "employerRecommendation"
      || (response?.deliveryId === delivery.id && (response.outcome === "accepted" || response.outcome === "trial")), report.id);
  }
  const retainers = new Map((finances?.retainerContracts ?? []).map(contract => [contract.id, contract]));
  for (const report of Object.values(state.reports)) {
    const retainer = report.retainerDelivery;
    if (retainer && includesDate(retainer) && belongsToScout(report, retainer)) {
      const contract = retainers.get(retainer.contractId);
      if (contract?.clubId === retainer.clubId && contract.deliveredReportIds?.includes(report.id)) {
        add(report.id, report.playerId, retainer.clubId, retainer, true, report.id);
      }
    }
    const urgent = report.urgentAssessmentDelivery;
    if (urgent && belongsToScout(report, urgent)) add(urgent.requestId, report.playerId, urgent.clubId, urgent, true, report.id);
    for (const pass of report.seniorPassDeliveries ?? []) {
      if (belongsToScout(report, pass)) add(pass.callId, report.playerId, pass.clubId, pass, true, report.id);
    }
  }
  for (const job of finances?.clientFieldwork ?? []) {
    if (job.status !== "delivered" || !job.closed || !includesDate(job.closed)) continue;
    const report = job.reportId ? state.reports[job.reportId] : undefined;
    const reportId = belongsToScout(report, job.closed) && report.playerId === job.playerId ? report.id : undefined;
    if (job.advice?.sourceIds.length || reportId) {
      add(job.id, job.playerId, job.clubId, job.closed, true, reportId);
    }
  }
  return [...deliveries.values()];
}
