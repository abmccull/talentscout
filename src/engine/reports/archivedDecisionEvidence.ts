import type { ScoutReport, ScoutingDecisionReceipt } from "@/engine/core/types";

type ReportEvidence = Pick<ScoutReport, "decisionReceipt" | "evidenceObservationIds">;

export function readDecisionEvidenceObservationIds(report: ReportEvidence): string[] | undefined {
  const receipt = report.decisionReceipt;
  return receipt?.sharesReportObservationIds === true
    ? report.evidenceObservationIds
    : receipt?.evidenceObservationIds;
}

export function readScoutingDecisionReceipt(report: ReportEvidence): ScoutingDecisionReceipt | undefined {
  const receipt = report.decisionReceipt;
  if (receipt?.sharesReportObservationIds !== true) return receipt;
  const { sharesReportObservationIds: _shared, ...fields } = receipt;
  if (!report.evidenceObservationIds) return undefined;
  return { ...fields, evidenceObservationIds: report.evidenceObservationIds };
}

export function usesArchivedDecisionEvidence(reports: Record<string, ScoutReport> | undefined): boolean {
  return Object.values(reports ?? {}).some((report) => report?.decisionReceipt?.sharesReportObservationIds === true);
}

export function isValidArchivedDecisionEvidence(reports: Record<string, ScoutReport> | undefined): boolean {
  return Object.values(reports ?? {}).every((report) => {
    const receipt = report?.decisionReceipt;
    if (!receipt || !Object.hasOwn(receipt, "sharesReportObservationIds")) return true;
    const ids = report.evidenceObservationIds;
    return receipt.sharesReportObservationIds === true
      && !Object.hasOwn(receipt, "evidenceObservationIds")
      && Array.isArray(ids) && ids.length > 0 && ids.every((id) => typeof id === "string");
  });
}

/**
 * Older report revisions are immutable. Share only exactly equal lists, retaining
 * the receipt's original fields and any deliberately different evidence list.
 */
export function compactArchivedDecisionEvidence(
  reports: Record<string, ScoutReport>,
  currentSeason: number,
): Record<string, ScoutReport> {
  let compacted = reports;
  for (const [id, report] of Object.entries(reports)) {
    if (!Number.isInteger(report.submittedSeason) || report.submittedSeason >= currentSeason - 2) continue;
    const receipt = report.decisionReceipt;
    if (!receipt || Object.hasOwn(receipt, "sharesReportObservationIds")) continue;
    const receiptIds = receipt.evidenceObservationIds;
    const reportIds = report.evidenceObservationIds;
    if (!Array.isArray(receiptIds) || !Array.isArray(reportIds) || receiptIds.length !== reportIds.length) continue;
    if (!receiptIds.every((source, index) => typeof source === "string" && source === reportIds[index])) continue;
    if (receiptIds.reduce((length, source) => length + source.length + 3, 2) <= 32) continue;

    const { evidenceObservationIds: _ids, ...fields } = receipt;
    if (compacted === reports) compacted = { ...reports };
    compacted[id] = { ...report, decisionReceipt: { ...fields, sharesReportObservationIds: true } };
  }
  return compacted;
}
