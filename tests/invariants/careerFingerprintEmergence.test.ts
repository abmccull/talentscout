import { describe, expect, it } from "vitest";
import {
  deriveCareerFingerprintProjection,
  type CareerFingerprintAuthority,
} from "@/engine/career/fingerprint";
import {
  filterReachableClubs,
  isReachableClubForScout,
} from "@/engine/world/clubEligibility";
import { applyBalanceTransaction } from "@/engine/finance/expenses";
import { formatWorldConditionCountry } from "@/engine/world/worldConditions";
import type { Club, FinancialRecord, League } from "@/engine/core/types";

function baseAuthority(
  overrides: Partial<CareerFingerprintAuthority> = {},
): CareerFingerprintAuthority {
  return {
    careerPath: "independent",
    careerTier: 3,
    originId: "academy-apprentice",
    doctrineIds: ["evidence-first"],
    worldTraitIds: [],
    activeRecovery: false,
    ...overrides,
  };
}

describe("emergent career fingerprint divergence", () => {
  it("produces distinct emergent career titles from the exact same starting preset under different playstyles", () => {
    const retainerBuilder = deriveCareerFingerprintProjection(
      baseAuthority({
        behavior: {
          reportsSubmitted: 22,
          marketplaceSales: 30,
          activeRetainers: 3,
          youthPlacements: 1,
          alumniMilestones: 0,
          warningsOrFirings: 0,
          reputation: 68,
          rivalWins: 18,
          rivalLosses: 10,
        },
      }),
    );
    const marketBroker = deriveCareerFingerprintProjection(
      baseAuthority({
        behavior: {
          reportsSubmitted: 28,
          marketplaceSales: 52,
          activeRetainers: 1,
          youthPlacements: 0,
          alumniMilestones: 0,
          warningsOrFirings: 0,
          reputation: 74,
          rivalWins: 42,
          rivalLosses: 8,
        },
      }),
    );
    const academyArchitect = deriveCareerFingerprintProjection(
      baseAuthority({
        careerPath: "club",
        careerTier: 2,
        behavior: {
          reportsSubmitted: 16,
          marketplaceSales: 0,
          activeRetainers: 0,
          youthPlacements: 4,
          alumniMilestones: 2,
          warningsOrFirings: 0,
          reputation: 61,
          rivalWins: 9,
          rivalLosses: 6,
        },
      }),
    );
    const comebackScout = deriveCareerFingerprintProjection(
      baseAuthority({
        careerPath: "club",
        careerTier: 2,
        behavior: {
          reportsSubmitted: 14,
          marketplaceSales: 0,
          activeRetainers: 0,
          youthPlacements: 1,
          alumniMilestones: 0,
          warningsOrFirings: 2,
          reputation: 60,
          rivalWins: 12,
          rivalLosses: 11,
        },
      }),
    );
    const domesticStalwart = deriveCareerFingerprintProjection(
      baseAuthority({
        careerPath: "club",
        careerTier: 2,
        behavior: {
          reportsSubmitted: 12,
          marketplaceSales: 0,
          activeRetainers: 0,
          youthPlacements: 1,
          alumniMilestones: 0,
          warningsOrFirings: 0,
          reputation: 52,
          rivalWins: 7,
          rivalLosses: 5,
        },
      }),
    );

    const titles = [
      retainerBuilder.title,
      marketBroker.title,
      academyArchitect.title,
      comebackScout.title,
      domesticStalwart.title,
    ];
    expect(new Set(titles).size).toBe(5);
    expect(titles).toEqual([
      "Retainer Agency Builder",
      "High-Volume Market Broker",
      "Academy Pathway Architect",
      "Comeback Scout",
      "Domestic Club Stalwart",
    ]);
    // Starting background and doctrine remain preserved in the identity detail line.
    const identityLabel = retainerBuilder.labels.find((item) => item.id === "identity");
    expect(identityLabel?.detail).toContain("Academy Apprentice");
    expect(identityLabel?.detail).toContain("Evidence First");
  });
});

describe("club geography reachability guardrails", () => {
  const leagues: Record<string, League> = {
    eng2: {
      id: "eng2",
      name: "English League Two",
      shortName: "L2",
      country: "England",
      tier: 4,
      reputation: 45,
      clubIds: ["club-eng"],
      coverageTier: "full",
    } as unknown as League,
    nz1: {
      id: "nz1",
      name: "New Zealand National League",
      shortName: "NZL",
      country: "New Zealand",
      tier: 1,
      reputation: 42,
      clubIds: ["club-nz"],
      coverageTier: "abstract",
    } as unknown as League,
    gh1: {
      id: "gh1",
      name: "Ghana Talent Circuit",
      shortName: "GHA",
      country: "Ghana",
      tier: 1,
      reputation: 38,
      clubIds: ["club-gh"],
      coverageTier: "contactOnly",
    } as unknown as League,
  };
  const clubs: Club[] = [
    { id: "club-eng", leagueId: "eng2", name: "English Town" } as Club,
    { id: "club-nz", leagueId: "nz1", name: "Cook Strait Terrace" } as Club,
    { id: "club-gh", leagueId: "gh1", name: "Akwapim Foothills" } as Club,
  ];

  it("blocks non-simulated abstract and contact-only overseas clubs at Tiers 1-2", () => {
    const tier2Scout = { careerTier: 2 as const, homeCountry: "england", nationality: "English" };
    for (const context of ["job", "retainer", "marketplace", "consulting"] as const) {
      const reachable = filterReachableClubs(clubs, {
        scout: tier2Scout,
        leagues,
        regionalKnowledge: {},
        context,
      });
      expect(reachable.map((c) => c.id)).toEqual(["club-eng"]);
    }
  });

  it("unlocks Tier 3+ abstract overseas clubs only after earning regional knowledge, while keeping contactOnly blocked", () => {
    const tier3Scout = { careerTier: 3 as const, homeCountry: "england", nationality: "English" };
    expect(
      isReachableClubForScout(clubs[1], {
        scout: tier3Scout,
        leagues,
        regionalKnowledge: { newZealand: { countryId: "newZealand", knowledgeLevel: 15 } as never },
        context: "job",
      }),
    ).toBe(false);
    expect(
      isReachableClubForScout(clubs[1], {
        scout: tier3Scout,
        leagues,
        regionalKnowledge: { newZealand: { countryId: "newZealand", knowledgeLevel: 45 } as never },
        context: "job",
      }),
    ).toBe(true);
    expect(
      isReachableClubForScout(clubs[2], {
        scout: tier3Scout,
        leagues,
        regionalKnowledge: { ghana: { countryId: "ghana", knowledgeLevel: 90 } as never },
        context: "job",
      }),
    ).toBe(false);
  });
});

describe("ledger categorization & world country display formatting", () => {
  it("records explicit positive transaction categories without breaking legacy omitted-category callers", () => {
    const baseFinances = {
      balance: 1000,
      transactions: [],
      totalRevenue: 0,
      totalExpenses: 0,
    } as unknown as FinancialRecord;

    const categorized = applyBalanceTransaction(
      baseFinances,
      500,
      5,
      1,
      "Agency milestone advance",
      "agency-dilemma:test",
      undefined,
      "clientRevenue",
    );
    expect(categorized.transactions[0].category).toBe("clientRevenue");

    const uncategorized = applyBalanceTransaction(
      baseFinances,
      -50,
      5,
      1,
      "Difficulty adjustment",
    );
    expect("category" in uncategorized.transactions[0]).toBe(false);
  });

  it("formats compound country keys cleanly instead of concatenated uppercase tokens", () => {
    expect(formatWorldConditionCountry("ivoryCoast")).toBe("Ivory Coast");
    expect(formatWorldConditionCountry("southKorea")).toBe("South Korea");
    expect(formatWorldConditionCountry("unitedStates")).toBe("United States");
  });
});
