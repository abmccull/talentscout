import type { RecommendationReview, ReportDelivery, Scout, ScoutReport } from "@/engine/core/types";
import type { CareerPromotionPortfolioSource } from "@/engine/career/promotionPortfolio";

export function completedPromotionWork(scout: Scout, clubId: string): CareerPromotionPortfolioSource {
  const reports: Record<string, ScoutReport> = {};
  const reportDeliveries: Record<string, ReportDelivery> = {};
  const recommendationReviews: Record<string, RecommendationReview> = {};
  for (let index = 0; index < 10; index++) {
    const id = `report-${index}`;
    const caseId = `case-${index}`;
    const playerId = `player-${index}`;
    reports[id] = { id, caseId, playerId, scoutId: scout.id, submittedSeason: 2,
      submittedWeek: 6, conviction: "recommend", qualityScore: 80, estimatedValue: 0,
      attributeAssessments: [], strengths: [], weaknesses: [], summary: "Established repeatable evidence." };
    const delivery = `delivery-${index}`;
    reportDeliveries[delivery] = { id: delivery, caseId, reportId: id, deliveredSeason: 2,
      deliveredWeek: 6, clubId, channel: scout.careerPath === "club"
        ? "employerRecommendation" : "marketplaceSale", status: "delivered" };
  }
  const report: ScoutReport = { ...reports["report-0"], id: "reviewed-report", playerId: "reviewed-player", caseId: "reviewed-case",
    submittedWeek: 1 };
  const review: RecommendationReview = {
    id: "review", caseId: "reviewed-case", reportId: report.id, playerId: report.playerId,
    checkpoint: "oneSeason", dueSeason: 2, dueWeek: 10, status: "complete", completedSeason: 2, completedWeek: 10,
    evidence: [{ source: "movement", sourceId: "pathway-result", description: "The contracted pathway reached review." }],
  };
  if (scout.careerPath === "club") {
    const delivery = "reviewed-delivery";
    reportDeliveries[delivery] = { id: delivery, caseId: "reviewed-case", reportId: report.id, deliveredSeason: 2,
      deliveredWeek: 2, clubId, channel: "employerRecommendation", status: "delivered" };
    review.clubId = clubId;
    review.overallScore = 82;
    review.confidenceCalibration = 77;
  } else {
    report.recommendedAction = "pass";
    report.conviction = "note";
    report.decisionReceipt = { id: "pass-receipt", action: "pass", week: 1, season: 2, conviction: "note",
      evidenceObservationIds: ["sighting"], evidenceCardIds: [], summary: "Documented the missing pressure evidence." };
    review.origin = "decision";
    review.decisionKind = "pass";
    review.decisionReceiptId = report.decisionReceipt.id;
    review.decisionOutcome = "setback";
  }
  reports[report.id] = report;
  recommendationReviews.review = review;
  return { scout, reports, reportDeliveries, recommendationReviews, currentSeason: 2, currentWeek: 12,
    placementReports: {}, alumniRecords: [], playerMovementHistory: [], fixtures: {} };
}
