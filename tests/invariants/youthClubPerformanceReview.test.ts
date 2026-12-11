import { describe, expect, it } from "vitest";
import { calculatePerformanceReview } from "@/engine/career/progression";
import { deriveContractObjectivesForRole } from "@/engine/career/roleProfile";
import type { Scout, ScoutReport } from "@/engine/core/types";

function makeClubYouthScout(overrides: Partial<Scout> = {}): Scout {
  return {
    id: "scout-youth-club",
    firstName: "Morgan",
    lastName: "Ellis",
    age: 28,
    nationality: "English",
    primarySpecialization: "youth",
    careerPath: "club",
    careerTier: 2,
    currentClubId: "club-cambridge-scholars",
    clubTrust: 70,
    reputation: 43,
    fatigue: 40,
    salary: 600,
    skills: {
      technicalEye: 11,
      physicalAssessment: 10,
      psychologicalRead: 12,
      tacticalUnderstanding: 10,
      dataLiteracy: 8,
      playerJudgment: 12,
      potentialAssessment: 13,
    },
    attributes: {
      networking: 11,
      persuasion: 10,
      endurance: 10,
      adaptability: 10,
      memory: 11,
      intuition: 12,
    },
    regionalKnowledge: { england: 55 },
    employmentContract: {
      clubId: "club-cambridge-scholars",
      tier: 2,
      role: "Regional Youth Scout",
      weeklySalary: 600,
      startSeason: 1,
      endSeason: 2,
      status: "active",
      objectives: {
        reportsPerSeason: 15,
        minimumAverageQuality: 61,
        successfulRecommendations: 1,
      },
      signingBonus: 0,
      performanceBonusRate: 0.09,
      severanceWeeks: 4,
      educationBudget: 1500,
      travelBudget: 2000,
    },
    npcScoutIds: [],
    ...overrides,
  } as Scout;
}

function makeSeasonReport(index: number, season = 2, quality = 71): ScoutReport {
  return {
    id: `rpt-${season}-${index}`,
    playerId: `player-${index}`,
    scoutId: "scout-youth-club",
    submittedWeek: 10 + index * 4,
    submittedSeason: season,
    conviction: "recommend",
    qualityScore: quality,
    clubResponse: "pending",
    summary: "Structured youth scouting report",
    observations: [],
    strengths: [],
    weaknesses: [],
    attributeAssessments: [],
  } as unknown as ScoutReport;
}

describe("Youth Club Scout performance review & objectives (R2)", () => {
  it("scales Youth Specialist club contract report targets below first-team quotas", () => {
    const youthObjectives = deriveContractObjectivesForRole({
      specialization: "youth",
      tier: 2,
    });
    const firstTeamObjectives = deriveContractObjectivesForRole({
      specialization: "firstTeam",
      tier: 2,
    });

    expect(youthObjectives.reportsPerSeason).toBeLessThan(firstTeamObjectives.reportsPerSeason);
    expect(youthObjectives.reportsPerSeason).toBeGreaterThanOrEqual(6);
    expect(youthObjectives.reportsPerSeason).toBeLessThanOrEqual(12);
  });

  it("rewards a Youth Club scout with 4 reports, 2 placements, and 3 discoveries instead of capping at warning", () => {
    const scout = makeClubYouthScout();
    const reports = [1, 2, 3, 4].map((i) => makeSeasonReport(i, 2, 71));

    const review = calculatePerformanceReview(scout, reports, 2, {
      unsignedYouthDiscovered: 3,
      successfulPlacements: 2,
      alumniMilestonesThisSeason: 0,
    });

    expect(review.outcome).not.toBe("warning");
    expect(review.outcome).not.toBe("fired");
    expect(["retained", "promoted"]).toContain(review.outcome);
    expect(review.contractSummary?.objectivesMet).toBeGreaterThanOrEqual(2);
  });

  it("still fires an employed club scout who delivers zero reports, placements, or discoveries", () => {
    const scout = makeClubYouthScout();
    const review = calculatePerformanceReview(scout, [], 2, {
      unsignedYouthDiscovered: 0,
      successfulPlacements: 0,
      alumniMilestonesThisSeason: 0,
    });

    expect(review.outcome).toBe("fired");
  });
});
