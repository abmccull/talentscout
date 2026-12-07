import { describe, expect, it } from "vitest";
import { attemptCareerTierAdvancement } from "@/engine/career/pathChoice";
import { careerPromotionWork, type CareerPromotionPortfolioSource } from "@/engine/career/promotionPortfolio";
import type { Scout } from "@/engine/core/types";
import { initializeFinances } from "@/engine/finance/expenses";
import { completedPromotionWork } from "../../fixtures/careerPromotion";

const scout = { id: "scout-under-review", primarySpecialization: "youth", careerPath: "club", careerTier: 3,
  currentClubId: "club", careerPathChosen: true, reputation: 80, reportsSubmitted: 500, clubTrust: 80 } as Scout;

function registerProspect(worked: CareerPromotionPortfolioSource, reportId: string, clubId = "club") {
  const report = worked.reports[reportId];
  const pitchId = `pitch-${report.playerId}`;
  worked.placementReports[pitchId] = {
    id: pitchId, unsignedYouthId: `youth-${report.playerId}`, caseId: report.caseId, reportId: report.id, scoutId: scout.id,
    targetClubId: clubId, conviction: "recommend", week: 7, season: 2, qualityScore: 80, clubResponse: "accepted",
  };
  worked.alumniRecords.push({
    id: `alumnus-${report.playerId}`, playerId: report.playerId, caseId: report.caseId, placementReportId: pitchId,
    originatingReportId: report.id, placedWeek: 8, placedSeason: 2, placedClubId: clubId,
    currentClubId: clubId, currentStatus: "academy", careerUpdates: [], careerSnapshots: [],
    milestones: [], seasonStats: [], becameContact: false,
  });
  worked.playerMovementHistory!.push({
    id: `registration-${report.playerId}`, playerId: report.playerId, type: "youthSigning", toClubId: clubId, season: 2, week: 8,
  });
}

describe("senior youth promotion portfolio", () => {
  it("does not promote a career on report count and promotes with sufficient distinct outcomes", () => {
    const finances = { ...initializeFinances(scout, "club", "normal"), completedCourses: ["fa_level_3"] };
    const empty = attemptCareerTierAdvancement(scout, finances, "performanceReview");
    expect(empty.decision.blockers).toContain("outcomePortfolio");
    expect(empty.scout.careerTier).toBe(3);
    const worked = completedPromotionWork(scout, "club");
    const promoted = attemptCareerTierAdvancement(scout, finances, "performanceReview", worked);
    expect(promoted.decision.promotionPortfolio).toMatchObject({
      points: 12, requiredPoints: 12, categories: 2, requiredCategories: 2,
    });
    expect(promoted.scout.careerTier).toBe(4);
  });

  it("deduplicates overlapping receipts and ignores another club or a long-expired review window", () => {
    const worked = completedPromotionWork(scout, "club");
    const deliveries = worked.reportDeliveries!;
    deliveries.duplicate = { ...deliveries["delivery-1"], id: "duplicate", deliveredWeek: 8 };
    deliveries.misdated = { ...deliveries["delivery-1"], id: "misdated", deliveredWeek: 1 };
    deliveries.misattributed = { ...deliveries["delivery-1"], id: "misattributed", caseId: "unrelated" };
    expect(careerPromotionWork(worked, undefined, 4, "club").points).toBe(12);
    expect(careerPromotionWork(worked, undefined, 4, "another-club").points).toBe(0);
    expect(careerPromotionWork({ ...worked, currentSeason: 4 }, undefined, 4, "club").points).toBe(0);
  });

  it("requires delivery of the exact reviewed report to the employer before the review", () => {
    const worked = completedPromotionWork(scout, "club");
    const deliveries = worked.reportDeliveries!;
    const original = deliveries["reviewed-delivery"];
    const reviewed = worked.reports["reviewed-report"];
    const sibling = { ...reviewed, id: "sibling-report" };
    worked.reports[sibling.id] = sibling;
    deliveries.sibling = { ...original, id: "sibling", reportId: sibling.id };
    expect(careerPromotionWork(worked, undefined, 4, "club")).toMatchObject({ points: 12, categories: 2 });

    reviewed.intendedClubId = "club";
    deliveries[original.id] = { ...original, clubId: "other-club" };
    expect(careerPromotionWork(worked, undefined, 4, "club")).toMatchObject({ points: 11, categories: 1 });

    deliveries[original.id] = { ...original, deliveredWeek: 11 };
    expect(careerPromotionWork(worked, undefined, 4, "club")).toMatchObject({ points: 11, categories: 1 });

    deliveries[original.id] = original;
    worked.recommendationReviews!.review.clubId = "other-club";
    expect(careerPromotionWork(worked, undefined, 4, "club")).toMatchObject({ points: 11, categories: 1 });
  });

  it("dates an employer's long-term judgment by its review, including an older verified delivery", () => {
    const worked = completedPromotionWork(scout, "club");
    worked.recommendationReviews!.review.completedSeason = 4;
    expect(careerPromotionWork({ ...worked, currentSeason: 4 }, undefined, 4, "club"))
      .toMatchObject({ points: 2, categories: 1 });
  });

  it("keeps validated private judgment eligible for independent promotion", () => {
    const worked = completedPromotionWork({ ...scout, careerPath: "independent" }, "club");
    expect(careerPromotionWork(worked, undefined, 4)).toMatchObject({ points: 12, categories: 2 });
    expect(careerPromotionWork(worked, undefined, 4, "club")).toMatchObject({ points: 10, categories: 1 });
  });

  it("returns one dated proof per prospect on demand, with identical totals and employer scope", () => {
    const worked = completedPromotionWork(scout, "club");
    registerProspect(worked, "report-0");

    const { receipts, ...totals } = careerPromotionWork(worked, undefined, 4, "club", true);
    expect(totals).toEqual(careerPromotionWork(worked, undefined, 4, "club"));
    expect(receipts?.reduce((sum, proof) => sum + proof.points, 0)).toBe(totals.points);
    expect(receipts).toHaveLength(11);
    expect(receipts?.slice(0, 3)).toMatchObject([
      { playerId: "reviewed-player", source: "review", sourceId: "review", reportId: "reviewed-report",
        clubId: "club", date: { season: 2, week: 10 }, points: 2 },
      { playerId: "player-0", source: "registration", sourceId: "registration-player-0", reportId: "report-0",
        clubId: "club", date: { season: 2, week: 8 }, points: 3 },
      { playerId: "player-1", source: "delivery", sourceId: "delivery-1", reportId: "report-1",
        clubId: "club", date: { season: 2, week: 6 }, points: 1 },
    ]);
    expect(careerPromotionWork(worked, undefined, 4, "other-club", true).receipts).toEqual([]);
    expect(careerPromotionWork({ ...worked, currentSeason: 4 }, undefined, 4, "club", true).receipts).toEqual([]);
    expect(attemptCareerTierAdvancement({ ...scout, currentClubId: undefined }, undefined, "performanceReview", worked,
      { includePromotionReceipts: true }).decision.promotionPortfolio?.receipts).toBeUndefined();
  });

  it("keeps completed commission breadth when a later signing earns stronger points", () => {
    const worked = completedPromotionWork(scout, "club");
    worked.reportDeliveries = { "delivery-4": worked.reportDeliveries!["delivery-4"] };
    worked.recommendationReviews = {};
    for (const reportId of ["report-0", "report-1", "report-2", "report-3"]) registerProspect(worked, reportId);
    const finances = { ...initializeFinances(scout, "club", "normal"), completedCourses: ["fa_level_3"] };
    const before = attemptCareerTierAdvancement(scout, finances, "performanceReview", worked);
    expect(before.decision.promotionPortfolio).toMatchObject({ points: 13, categories: 2 });
    expect(before.decision.eligible).toBe(true);

    registerProspect(worked, "report-4");
    const after = attemptCareerTierAdvancement(scout, finances, "performanceReview", worked, { includePromotionReceipts: true });
    expect(after.decision.eligible).toBe(true);
    expect(after.decision.promotionPortfolio).toMatchObject({
      points: 15, categories: 2, coveredKinds: ["commission", "pathway"],
    });
    expect(after.decision.promotionPortfolio?.receipts?.find(receipt => receipt.playerId === "player-4")).toMatchObject({
      points: 3, kind: "pathway", source: "registration",
      breadth: { kind: "commission", sourceId: "delivery-4", date: { season: 2, week: 6 } },
    });
  });

  it("assigns a distinct prospect to each work kind instead of counting kinds or prospects alone", () => {
    const worked = completedPromotionWork(scout, "club");
    const deliveries = worked.reportDeliveries!;
    worked.reportDeliveries = { "reviewed-delivery": deliveries["reviewed-delivery"] };
    registerProspect(worked, "reviewed-report");
    expect(careerPromotionWork(worked, undefined, 4, "club", true)).toMatchObject({ points: 3, categories: 1 });
    expect(careerPromotionWork(worked, undefined, 4, "other-club", true)).toMatchObject({
      points: 0, categories: 0, coveredKinds: [], receipts: [],
    });

    worked.reportDeliveries["delivery-0"] = deliveries["delivery-0"];
    worked.reportDeliveries["delivery-1"] = deliveries["delivery-1"];
    expect(careerPromotionWork(worked, undefined, 4, "club")).toMatchObject({ points: 5, categories: 2 });

    registerProspect(worked, "report-0");
    const promoted = careerPromotionWork(worked, undefined, 4, "club", true);
    expect(promoted).toMatchObject({ points: 7, categories: 3, coveredKinds: ["commission", "judgment", "pathway"] });
    expect(promoted.receipts?.map(receipt => [receipt.playerId, receipt.breadth?.kind])).toEqual([
      ["player-0", "pathway"], ["reviewed-player", "judgment"], ["player-1", "commission"],
    ]);
  });
});
