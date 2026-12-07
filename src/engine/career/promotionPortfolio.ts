import type { FinancialRecord, GameDate, GameState } from "../core/types";
import { createGameCalendarIndex, gameDateOrdinal, gameWeeksBetweenWithCalendar } from "../core/gameDate";
import { professionalDeliveries } from "./professionalDeliveries";

const REVIEW_WEEKS = 52;
const POINTS = { commission: 1, judgment: 2, pathway: 3 } as const;

type OutcomeKind = keyof typeof POINTS;

export type CareerPromotionPortfolioSource = Pick<GameState,
  "scout" | "reports" | "placementReports" | "alumniRecords" | "playerMovementHistory" | "currentSeason" | "currentWeek"
> & Partial<Pick<GameState, "reportDeliveries" | "clubDecisions" | "recommendationReviews" | "fixtures">>;

export interface CareerPromotionPortfolio {
  points: number;
  requiredPoints: number;
  categories: number;
  requiredCategories: number;
  reviewWeeks: number;
}

export function careerPromotionWork(
  state: CareerPromotionPortfolioSource | undefined,
  finances: FinancialRecord | undefined,
  targetTier: 3 | 4 | 5,
  clubId?: string,
): CareerPromotionPortfolio {
  const portfolio = {
    points: 0,
    requiredPoints: (targetTier - 2) * 6,
    categories: 0,
    requiredCategories: targetTier >= 4 ? 2 : 1,
    reviewWeeks: REVIEW_WEEKS,
  };
  if (!state) return portfolio;

  const now = { season: state.currentSeason, week: state.currentWeek };
  const calendar = createGameCalendarIndex(state.fixtures ?? {});
  const occurred = (date: GameDate) => Number.isInteger(date.week) && date.week >= 1
    && Number.isInteger(date.season) && date.season >= 1 && gameDateOrdinal(date) <= gameDateOrdinal(now);
  const recent = (date: GameDate) => occurred(date) && date.season >= now.season - 2
    && gameWeeksBetweenWithCalendar(calendar, date, now) < REVIEW_WEEKS;
  const strongestByPlayer = new Map<string, OutcomeKind>();
  const add = (playerId: string, kind: OutcomeKind) => {
    const previous = strongestByPlayer.get(playerId);
    if (!previous || POINTS[kind] > POINTS[previous]) strongestByPlayer.set(playerId, kind);
  };
  const employerDeliveryDates = new Map<string, number>();
  for (const delivery of professionalDeliveries(state, finances, clubId ? occurred : recent)) {
    if (clubId && delivery.clubId !== clubId) continue;
    if (delivery.commissioned && recent(delivery.date)) add(delivery.playerId, "commission");
    if (clubId) {
      const deliveredAt = gameDateOrdinal(delivery.date);
      for (const reportId of delivery.reportIds) {
        const earliest = employerDeliveryDates.get(reportId) ?? Infinity;
        if (deliveredAt < earliest) employerDeliveryDates.set(reportId, deliveredAt);
      }
    }
  }

  for (const review of Object.values(state.recommendationReviews ?? {})) {
    if (review.status !== "complete" || !review.completedWeek || !review.completedSeason
      || !recent({ season: review.completedSeason, week: review.completedWeek })
      || (clubId && review.clubId && review.clubId !== clubId)
      || !review.evidence?.some(item => item.sourceId)) continue;

    const reviewedAt = gameDateOrdinal({ season: review.completedSeason, week: review.completedWeek });
    const report = state.reports[review.reportId];
    if (!report || report.scoutId !== state.scout.id || report.playerId !== review.playerId || report.caseId !== review.caseId
      || gameDateOrdinal({ season: report.submittedSeason, week: report.submittedWeek }) >= reviewedAt
      || (clubId && (employerDeliveryDates.get(report.id) ?? Infinity) > reviewedAt)) continue;

    const supportedPass = review.decisionKind === "pass" && review.decisionOutcome === "setback"
      && report.decisionReceipt?.action === "pass" && report.decisionReceipt.id === review.decisionReceiptId;
    const calibratedRecommendation = review.origin !== "decision" && (review.overallScore ?? 0) >= 65
      && (review.confidenceCalibration ?? 0) >= 70;
    if (supportedPass || calibratedRecommendation) add(report.playerId, "judgment");
  }

  const registrations = new Set<string>();
  for (const record of state.alumniRecords ?? []) {
    if (clubId && record.placedClubId !== clubId) continue;
    const report = record.originatingReportId ? state.reports[record.originatingReportId] : undefined;
    const offer = record.placementReportId ? state.placementReports?.[record.placementReportId] : undefined;
    if (!record.caseId || !report || !offer || report.scoutId !== state.scout.id || offer.scoutId !== state.scout.id
      || report.caseId !== record.caseId || offer.caseId !== record.caseId || offer.reportId !== report.id
      || report.playerId !== record.playerId || offer.targetClubId !== record.placedClubId || offer.clubResponse !== "accepted") continue;

    const date = { season: record.placedSeason, week: record.placedWeek };
    if (gameDateOrdinal({ season: report.submittedSeason, week: report.submittedWeek }) > gameDateOrdinal(date)
      || gameDateOrdinal({ season: offer.season, week: offer.week }) > gameDateOrdinal(date)) continue;
    if (record.milestones.some(milestone => milestone.sourceId && recent(milestone)
      && gameDateOrdinal(milestone) > gameDateOrdinal(date)
      && (milestone.type === "firstTeamDebut" || milestone.type === "internationalCallUp"))) {
      add(record.playerId, "pathway");
    }
    if (recent(date)) registrations.add(JSON.stringify([record.playerId, record.placedClubId, date.season, date.week]));
  }
  if (registrations.size) {
    for (const movement of state.playerMovementHistory ?? []) {
      if (movement.type === "youthSigning" && movement.toClubId
        && registrations.has(JSON.stringify([movement.playerId, movement.toClubId, movement.season, movement.week]))) {
        add(movement.playerId, "pathway");
      }
    }
  }

  const kinds = [...strongestByPlayer.values()];
  return { ...portfolio, points: kinds.reduce((sum, kind) => sum + POINTS[kind], 0), categories: new Set(kinds).size };
}
