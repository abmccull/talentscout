import { describe, expect, it } from "vitest";
import { attemptCareerTierAdvancement } from "@/engine/career/pathChoice";
import { careerPromotionWork } from "@/engine/career/promotionPortfolio";
import type { Scout } from "@/engine/core/types";
import { initializeFinances } from "@/engine/finance/expenses";
import { completedPromotionWork } from "../../fixtures/careerPromotion";

const scout = { id: "scout-under-review", primarySpecialization: "youth", careerPath: "club", careerTier: 3,
  currentClubId: "club", careerPathChosen: true, reputation: 80, reportsSubmitted: 500, clubTrust: 80 } as Scout;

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
});
