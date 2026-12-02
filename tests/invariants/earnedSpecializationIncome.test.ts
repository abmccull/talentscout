import { describe, expect, it, vi } from "vitest";
import type { Club, Observation, Scout, ScoutReport, Specialization } from "@/engine/core/types";
import { RNG } from "@/engine/rng";
import { createScout } from "@/engine/scout/creation";
import { initializeFinances, processWeeklyFinances } from "@/engine/finance/expenses";
import { acceptConsulting, completeConsulting, generateConsultingOffers, recordConsultingReportDelivery } from "@/engine/finance/consulting";
import { calculatePlacementFee } from "@/engine/finance/placementFees";
import { settleYouthAgencyPlacement } from "@/engine/finance/youthAgencySettlement";
import { checkToolUnlocks, TOOL_DEFINITIONS } from "@/engine/tools/unlockables";

function specialist(specialization: Specialization): Scout {
  return {
    ...createScout({
      scoutFirstName: "Finley", scoutLastName: "Vale", scoutAge: 32, specialization,
      difficulty: "normal", worldSeed: "earned-income", startingCountry: "england",
      selectedCountries: ["england"],
      skillAllocations: {
        technicalEye: 2, physicalAssessment: 1, psychologicalRead: 1, tacticalUnderstanding: 1,
        dataLiteracy: 1, playerJudgment: 1, potentialAssessment: 1,
      },
    }, new RNG("earned-income")),
    careerPath: "independent", careerTier: 4, independentTier: 4, reputation: 70,
  };
}

function fieldwork(scout: Scout, context: Observation["context"], countryId = "england") {
  const observation: Observation = {
    id: "obs", playerId: "player", scoutId: scout.id, season: 1, week: 2, context,
    attributeReadings: [], notes: [], flaggedMoments: [],
    regionalContext: { countryId, accessTier: "remote", accessScore: 0, confidenceBonus: 0, explanation: "" },
  };
  const report: ScoutReport = {
    id: "report", playerId: observation.playerId, scoutId: scout.id, submittedSeason: 1,
    submittedWeek: 3, evidenceObservationIds: [observation.id], conviction: "recommend",
    qualityScore: 65, summary: "", attributeAssessments: [], strengths: [], weaknesses: [], estimatedValue: 500,
  };
  return { reports: { report }, observations: { obs: observation } };
}

describe("earned specialization income", () => {
  it.each(["youth", "regional", "data", "firstTeam"] as const)("gives an idle %s specialist no monthly side income", spec => {
    const scout = specialist(spec);
    const finances = { ...initializeFinances(scout, "independent", "normal"),
      regionalExpertiseRegion: "england", academyPartnerships: 3 };
    const paid = processWeeklyFinances(finances, scout, 4, 1, 48);
    expect(paid.specUniqueIncome).toBe(0);
    expect(paid.transactions.some(tx => tx.referenceId?.endsWith(":specialization-income"))).toBe(false);
  });

  it.each([["data", "databaseQuery", 400], ["regional", "liveMatch", 300]] as const)(
    "pays the %s advisory fee once per period with fresh specialist evidence",
    (spec, context, amount) => {
      const scout = specialist(spec);
      const finances = { ...initializeFinances(scout, "independent", "normal"), regionalExpertiseRegion: "england" };
      const work = fieldwork(scout, context);
      const irrelevant = fieldwork(scout, "liveMatch", "spain");
      expect(processWeeklyFinances(finances, scout, 4, 1, 48, irrelevant).specUniqueIncome).toBe(0);
      const paid = processWeeklyFinances(finances, scout, 4, 1, 48, work);
      expect(paid.specUniqueIncome).toBe(amount);
      expect(paid.balance - processWeeklyFinances(finances, scout, 4, 1, 48).balance).toBe(amount);
      expect(processWeeklyFinances(paid, scout, 4, 1, 48, work).balance).toBe(paid.balance);
      const later = { ...work.reports.report, id: "revision", submittedWeek: 7 };
      const revised = { ...work, reports: { ...work.reports, revision: { ...later, supersedesReportId: "report" } } };
      expect(processWeeklyFinances(paid, scout, 8, 1, 48, revised).specUniqueIncome).toBe(0);
      // A first report filed after the period in which the evidence was gathered still earns its fee.
      expect(processWeeklyFinances(finances, scout, 8, 1, 48, { ...work, reports: { revision: later } })
        .specUniqueIncome).toBe(amount);
    },
  );

  it("pays academy advisory for a signed prospect following payroll, once per distinct club", () => {
    const scout = specialist("youth");
    const finances = { ...initializeFinances(scout, "independent", "normal"), academyPartnerships: 2 };
    const closed = processWeeklyFinances(finances, scout, 4, 1, 48);
    const placement = {
      scout, finances: closed, playerId: "first", playerAge: 17, movementId: "first-move", week: 4, season: 1,
      report: { conviction: "recommend" as const }, placementReport: { placementType: "youthContract" as const },
      club: { id: "academy", reputation: 50 },
    };
    const first = settleYouthAgencyPlacement(placement);
    const second = settleYouthAgencyPlacement({
      ...placement, finances: first.finances, playerId: "second", movementId: "second-move", week: 5,
    });
    const paid = processWeeklyFinances(second.finances, scout, 8, 1, 48);
    expect(paid.specUniqueIncome).toBe(500);
    expect(processWeeklyFinances(paid, scout, 12, 1, 48).specUniqueIncome).toBe(0);
    const replay = settleYouthAgencyPlacement({
      ...placement, finances: paid, playerAge: 22, scout: { ...scout, careerPath: "club", primarySpecialization: "firstTeam" },
    });
    expect(replay.amount).toBe(first.amount);
    expect(replay.sellOnPercentage).toBe(first.sellOnPercentage);
    expect(replay.rewardKind).toBe(first.rewardKind);
    expect(replay.finances).toBe(paid);
  });

  it("settles the quoted specialist consulting fee exactly once after the deliverables", () => {
    const club = { id: "client" } as Club;
    function offer(spec: Specialization) {
      const scout = specialist(spec);
      const finances = initializeFinances(scout, "independent", "normal");
      const rng = new RNG("consulting");
      vi.spyOn(rng, "chance").mockReturnValue(true);
      return generateConsultingOffers(rng, scout, finances, { client: club }, 1, 1)[0];
    }
    const scout = specialist("data");
    const contract = offer("data");
    expect(Math.abs(contract.fee - offer("firstTeam").fee * 1.5)).toBeLessThanOrEqual(1);
    const finances = initializeFinances(scout, "independent", "normal");
    let accepted = acceptConsulting(finances, contract, scout, 1, 1);
    expect(accepted.consultingContracts).toHaveLength(1);
    expect(completeConsulting(accepted, contract.id, 1, 1)).toBe(accepted);
    for (const id of ["one", "two", "three"]) {
      accepted = recordConsultingReportDelivery(accepted, club.id, { id, qualityScore: 70 });
    }
    const paid = completeConsulting(accepted, contract.id, 2, 1);
    expect(paid.balance - accepted.balance).toBe(contract.fee);
    expect(paid.transactions.at(-1)?.amount).toBe(contract.fee);
    expect(completeConsulting(paid, contract.id, 2, 1)).toBe(paid);
    const oldFee = 14_000;
    const historic = { ...accepted, consultingContracts: accepted.consultingContracts.map(c => ({ ...c, fee: oldFee })) };
    expect(completeConsulting(historic, contract.id, 2, 1).balance - historic.balance).toBe(oldFee);
  });

  it("quotes new projects by agency tier, actual work and available procurement funds", () => {
    const club = { id: "client", budget: 1_000_000, scoutingBudget: 100_000 } as Club;
    const high = specialist("data");
    const ranges = new Map<string, number[]>();
    for (let seed = 0; seed < 60; seed++) {
      const quote = (tier: 4 | 5, payer = club) => {
        const scout = { ...high, reputation: 90, independentTier: tier };
        const rng = new RNG("service-" + seed);
        vi.spyOn(rng, "chance").mockReturnValue(true);
        return generateConsultingOffers(rng, scout, initializeFinances(scout), { client: payer }, 1, 1)[0];
      };
      const normal = quote(4), expert = quote(5);
      expect(normal.fee).toBeLessThanOrEqual(2_700);
      expect(expert.fee).toBeGreaterThan(normal.fee);
      expect(expert.fee).toBeLessThanOrEqual(3_000);
      expect(quote(4, { ...club, scoutingBudget: 225 }).fee).toBe(225);
      expect(quote(4, { ...club, budget: 12 })).toBeUndefined();
      const prices = ranges.get(expert.type) ?? [];
      prices.push(expert.fee);
      ranges.set(expert.type, prices);
    }
    expect(ranges.size).toBe(4);
    expect(Math.min(...ranges.get("youthAudit")!)).toBeGreaterThan(Math.max(...ranges.get("talentWorkshop")!));
  });

  it("applies placement premiums before the published fee ceiling", () => {
    const report = { conviction: "recommend" as const };
    const neutral = specialist("regional");
    const base = calculatePlacementFee(20_000, report, neutral, 1, false);
    expect(calculatePlacementFee(20_000, report, specialist("youth"), 1, false)).toBe(Math.round(base * 1.5));
    expect(calculatePlacementFee(20_000, report, specialist("data"), 1, false)).toBe(Math.round(base * 0.75));
    expect(calculatePlacementFee(100_000_000, report, specialist("youth"), 1, false)).toBe(15_000);
  });

  it("uses completed seasons for tenure-based tool requirements", () => {
    const scout = specialist("youth");
    const tool = TOOL_DEFINITIONS.find(tool => tool.id === "travelPlanner")!;
    const original = tool.requirements;
    try {
      tool.requirements = { ...original, minSeasonsPlayed: 2 };
      expect(checkToolUnlocks(scout, [], 1)).not.toContain(tool.id);
      expect(checkToolUnlocks(scout, [], 2)).toContain(tool.id);
      expect(checkToolUnlocks(scout, [tool.id], 3)).not.toContain(tool.id);
    } finally {
      tool.requirements = original;
    }
  });
});

