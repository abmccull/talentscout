import type {
  ConvictionLevel,
  Observation,
  ScoutReport,
} from "@/engine/core/types";

import { getScoutingSourceKey } from "@/engine/scout/abilityProjection";
import { readDecisionEvidenceObservationIds } from "./archivedDecisionEvidence";

export const REPORT_VALIDATION_HORIZON_SEASONS = 2;

export const CONVICTION_EXPECTATION: Record<ConvictionLevel, number> = {
  note: 35,
  recommend: 55,
  strongRecommend: 75,
  tablePound: 90,
};

/** Receiptless declines predate private passes and were filed as professional recommendations. */
export function isFiledPrivatePass(report: ScoutReport): boolean {
  return report.decisionReceipt?.action === "pass";
}

/** A filed decision survives later edits to presentation fields in a saved dossier. */
export function getFiledReportAction(report: ScoutReport | undefined) {
  return report?.decisionReceipt?.action ?? report?.recommendedAction ?? report?.evidenceAssessment?.recommendation;
}

function compareReportDate(left: ScoutReport, right: ScoutReport): number {
  return left.submittedSeason - right.submittedSeason
    || left.submittedWeek - right.submittedWeek
    || (left.revision ?? 1) - (right.revision ?? 1)
    || left.id.localeCompare(right.id);
}

/** The current authored judgment used when a player-targeted pitch is selected. */
export function indexLatestPlayerReports(
  reports: Iterable<ScoutReport>,
  scoutId: string,
): Map<string, ScoutReport> {
  const latest = new Map<string, ScoutReport>();
  // Revision numbers belong to a case; revision 3 of one brief must not
  // outrank a newly authored, separate brief merely because it is revision 1.
  const cases = new Map<string, ScoutReport>();
  for (const report of reports) {
    if (report.scoutId !== scoutId) continue;
    const key = getReportCaseKey(report);
    const current = cases.get(key);
    // Include passes here: the separate career-credit selector intentionally
    // excludes them, but a current pitch must honor a withdrawn judgment.
    if (!current || compareReportDate(report, current) > 0) cases.set(key, report);
  }
  for (const report of cases.values()) {
    const current = latest.get(report.playerId);
    if (!current || (compareReportCalendarDate(report, current) || report.id.localeCompare(current.id)) > 0) {
      latest.set(report.playerId, report);
    }
  }
  return latest;
}

type ReportDate = Pick<ScoutReport, "submittedSeason" | "submittedWeek">;

function compareReportCalendarDate(left: ReportDate, right: ReportDate): number {
  return left.submittedSeason - right.submittedSeason
    || left.submittedWeek - right.submittedWeek;
}

function reportDateIsInRange(
  report: ReportDate,
  startInclusive: ReportDate,
  endInclusive: ReportDate,
): boolean {
  return compareReportCalendarDate(report, startInclusive) >= 0
    && compareReportCalendarDate(report, endInclusive) <= 0;
}

function observationIsAfterReport(
  observation: Observation,
  report: ScoutReport,
): boolean {
  return observation.season > report.submittedSeason
    || (
      observation.season === report.submittedSeason
      && observation.week > report.submittedWeek
    );
}

/** Stable identity for one scout's judgment of one player against one brief. */
export function getReportCaseKey(report: ScoutReport): string {
  return report.caseId
    ?? `${report.scoutId}:${report.playerId}:${report.briefId ?? "general"}`;
}

/** Return the most recent immutable revision within the requested report case. */
export function getLatestReportInScope(
  reports: Iterable<ScoutReport>,
  scoutId: string,
  playerId: string,
  briefId?: string,
): ScoutReport | undefined {
  return [...reports]
    .filter((report) =>
      report.scoutId === scoutId
      && report.playerId === playerId
      && !report.staffVacancySource
      && report.briefId === briefId
    )
    .sort((left, right) => compareReportDate(right, left))[0];
}

/**
 * Each fixture, visit or session can support one filing per case. Older
 * reports retain exact row IDs or, for the oldest reports, a filing date.
 */
export function getFreshReportObservationIds(
  observations: Iterable<Observation>,
  previousReport?: ScoutReport,
  decisionHistory: Iterable<ScoutReport> = [],
  playerAliases?: ReadonlySet<string>,
): string[] {
  const scope = (scoutId: string, playerId: string) =>
    JSON.stringify([scoutId, playerAliases?.has(playerId) ? null : playerId]);
  const previousScope = previousReport && scope(previousReport.scoutId, previousReport.playerId);
  const ordered = [...observations]
    .filter(row => !previousScope || scope(row.scoutId, row.playerId) === previousScope)
    .sort((left, right) =>
      left.season - right.season
      || left.week - right.week
      || left.id.localeCompare(right.id)
    );
  const scopes = new Map<string, { rows: Observation[]; consumed: Set<string> }>();
  for (const row of ordered) {
    const key = scope(row.scoutId, row.playerId);
    if (!scopes.has(key)) scopes.set(key, { rows: [], consumed: new Set() });
    scopes.get(key)!.rows.push(row);
  }
  if (!scopes.size) return [];
  const sourceOf = (row: Observation) => getScoutingSourceKey(row) ?? `observation:${row.id}`;
  // A professional filing spends its sources within its own brief. A private
  // pass spends them for this scout and player across briefs until a new watch.
  function consume(report: ScoutReport) {
    const group = scopes.get(scope(report.scoutId, report.playerId));
    if (!group) return;
    const receipt = report.decisionReceipt;
    const privateReceipt = receipt?.action === "pass" ? receipt : undefined;
    const ids = (privateReceipt ? readDecisionEvidenceObservationIds(report) : undefined) ?? report.evidenceObservationIds;
    for (const source of privateReceipt?.evidenceWatchSourceIds ?? report.evidenceWatchSourceIds ?? []) group.consumed.add(source);
    const priorIds = new Set(ids);
    for (const row of group.rows) {
      if (priorIds.has(row.id) || (ids === undefined && !observationIsAfterReport(row, report))) {
        group.consumed.add(sourceOf(row));
      }
    }
  }
  if (previousReport) consume(previousReport);
  for (const report of decisionHistory) {
    if (report !== previousReport && isFiledPrivatePass(report)) consume(report);
  }
  return ordered.filter(row => {
    const consumed = scopes.get(scope(row.scoutId, row.playerId))!.consumed;
    const source = sourceOf(row);
    if (consumed.has(source)) return false;
    consumed.add(source);
    return true;
  }).map(row => row.id);
}

/** Attach auditable evidence provenance and immutable revision metadata. */
export function attachReportEvidence(
  report: ScoutReport,
  observations: Iterable<Observation>,
  previousReport?: ScoutReport,
): ScoutReport {
  const rows = [...observations];
  const evidenceObservationIds = [...new Set(rows.map((observation) => observation.id))].sort();
  const watchSources = new Set(previousReport?.evidenceWatchSourceIds ?? []);
  for (const row of rows) {
    watchSources.add(getScoutingSourceKey(row) ?? `observation:${row.id}`);
  }
  const revision = report.revision
    ?? (previousReport ? (previousReport.revision ?? 1) + 1 : 1);
  const needsRevisionId = Boolean(previousReport && report.revision === undefined);

  return {
    ...report,
    id: needsRevisionId ? `${report.id}_r${revision}` : report.id,
    caseId: report.caseId ?? previousReport?.caseId,
    supersedesReportId: report.supersedesReportId ?? previousReport?.id,
    revision,
    evidenceObservationIds,
    ...(watchSources.size ? { evidenceWatchSourceIds: [...watchSources].sort() } : {}),
  };
}

/**
 * Collapse raw report revisions into their latest case-level judgment. Volume,
 * awards, and reviews must reward distinct scouting cases rather than edits.
 */
export function selectLatestReportsByCase(
  reports: Iterable<ScoutReport>,
): ScoutReport[] {
  const latest = new Map<string, ScoutReport>();
  for (const report of reports) {
    // A private pass earns no credit and cannot erase an earlier public stake.
    if (isFiledPrivatePass(report)) continue;
    const key = getReportCaseKey(report);
    const current = latest.get(key);
    if (!current || compareReportDate(report, current) > 0) latest.set(key, report);
  }
  return [...latest.values()];
}

/**
 * Return the active judgment for cases that were first opened inside a date
 * window. A later revision of an older case is deliberately excluded: it is
 * improved work on an existing judgment, not a newly submitted case.
 */
export function selectLatestReportsByCaseOpenedInRange(
  reports: Iterable<ScoutReport>,
  startInclusive: ReportDate,
  endInclusive: ReportDate,
): ScoutReport[] {
  const allReports = [...reports];
  const openingByCase = new Map<string, ScoutReport>();
  for (const report of allReports) {
    if (isFiledPrivatePass(report)) continue;
    const key = getReportCaseKey(report);
    const current = openingByCase.get(key);
    if (!current || compareReportDate(report, current) < 0) {
      openingByCase.set(key, report);
    }
  }

  return selectLatestReportsByCase(allReports).filter((report) => {
    const opening = openingByCase.get(getReportCaseKey(report));
    return Boolean(
      opening && reportDateIsInRange(opening, startInclusive, endInclusive),
    );
  });
}

export interface ReportRevisionCase {
  caseKey: string;
  revisions: ScoutReport[];
  latestReport: ScoutReport;
  /** A prior season-end pass has already applied this case's accuracy reward. */
  wasPreviouslyValidated: boolean;
}

/** Group immutable artifacts without treating each edit as a new judgment. */
export function groupReportRevisionsByCase(
  reports: Iterable<ScoutReport>,
): ReportRevisionCase[] {
  const grouped = new Map<string, ScoutReport[]>();
  for (const report of reports) {
    const key = getReportCaseKey(report);
    const revisions = grouped.get(key) ?? [];
    revisions.push(report);
    grouped.set(key, revisions);
  }

  return [...grouped.entries()]
    .map(([caseKey, revisions]) => {
      const ordered = revisions.sort(compareReportDate);
      return {
        caseKey,
        revisions: ordered,
        latestReport: ordered[ordered.length - 1],
        wasPreviouslyValidated: ordered.some(
          (report) => report.accuracyReputationDelta !== undefined
            || (report.postTransferRating !== undefined && report.attributeAccuracyRating === undefined),
        ),
      };
    })
    .sort((left, right) => left.caseKey.localeCompare(right.caseKey));
}

/**
 * A report can support a retrospective outcome review when it contains an
 * evidence-backed assessment. This deliberately includes monitor/no-deal
 * cases: a transfer is an outcome, not a prerequisite for accountability.
 */
export function isReportOutcomeValidatable(report: ScoutReport): boolean {
  return !isFiledPrivatePass(report) && report.attributeAssessments.length > 0;
}

/**
 * Select each scout-authored case once it has accumulated the standard amount
 * of career evidence. Legacy reports without assessable evidence stay pending
 * rather than receiving a fabricated zero rating.
 */
export function selectMatureReportCasesForValidation(
  reports: Iterable<ScoutReport>,
  completedSeason: number,
  scoutId?: string,
): ReportRevisionCase[] {
  return groupReportRevisionsByCase(
    [...reports].filter((report) => !isFiledPrivatePass(report)),
  ).filter(({ revisions }) => revisions.some((report) =>
    (report.attributeAccuracyRating === undefined || report.postTransferRating === undefined)
    && (scoutId === undefined || report.scoutId === scoutId)
    && isReportOutcomeValidatable(report)
    && completedSeason - report.submittedSeason >= REPORT_VALIDATION_HORIZON_SEASONS
  ));
}

export interface ReportAccountabilityMetrics {
  validatedCases: number;
  averageAccuracy?: number;
  averageCalibration?: number;
  averageDecisionValue?: number;
}

function average(values: number[]): number {
  return values.length === 0
    ? 0
    : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Summarize mature judgment without exposing hidden player truth. Accuracy is
 * measured against the original attribute assessments. Decision value also
 * rewards matching the report's conviction to the player's career outcome.
 */
export function calculateReportAccountabilityMetrics(
  reports: Iterable<ScoutReport>,
  scoutId: string,
): ReportAccountabilityMetrics {
  const accuracy: number[] = [];
  const calibration: number[] = [];
  const decisionValue: number[] = [];
  for (const report of selectLatestReportsByCase(reports)) {
    if (report.scoutId !== scoutId || report.attributeAccuracyRating === undefined) continue;
    accuracy.push(report.attributeAccuracyRating);
    if (report.postTransferRating === undefined) continue;
    const calibrated = 100 - Math.abs(CONVICTION_EXPECTATION[report.conviction] - report.postTransferRating);
    calibration.push(calibrated);
    decisionValue.push(report.attributeAccuracyRating * 0.65 + calibrated * 0.35);
  }
  if (!accuracy.length) return { validatedCases: 0 };
  return {
    validatedCases: accuracy.length,
    averageAccuracy: round(average(accuracy)),
    averageCalibration: calibration.length ? round(average(calibration)) : undefined,
    averageDecisionValue: decisionValue.length ? round(average(decisionValue)) : undefined,
  };
}
