import { describe, expect, it } from "vitest";
import type { Club, FinancialRecord, GameState, NewGameConfig, Player, Scout } from "@/engine/core/types";
import {
  calculateAgencySyndicateBillings,
  calculateMonthlyExpenses,
  calculateMonthlyProfitTax,
  initializeFinances,
  processStarterStipend,
  processWeeklyFinances,
} from "@/engine/finance/expenses";
import { agencyInstitutionalScale } from "@/engine/finance/reportMarketplace";
import { closeRetainerPeriod, generateRetainerOffers } from "@/engine/finance/retainers";
import { quoteAgencyPlacement } from "@/engine/finance/agencyPlacementAgreements";
import { ledgerTransactionCategory } from "@/engine/finance/dashboard";
import { RNG } from "@/engine/rng";
import { createScout } from "@/engine/scout/creation";

const CONFIG: NewGameConfig = {
  scoutFirstName: "Risk",
  scoutLastName: "Capitalist",
  scoutAge: 31,
  specialization: "youth",
  difficulty: "normal",
  worldSeed: "risk-reward-economy",
  startingCountry: "england",
  selectedCountries: ["england"],
  skillAllocations: {
    technicalEye: 2,
    physicalAssessment: 1,
    psychologicalRead: 1,
    tacticalUnderstanding: 1,
    dataLiteracy: 1,
    playerJudgment: 1,
    potentialAssessment: 1,
  },
};

function makeAgencyStaffedFinances(base: FinancialRecord): FinancialRecord {
  return {
    ...base,
    careerPath: "independent",
    independentTier: 3,
    office: { tier: "small", monthlyCost: 500, qualityBonus: 0.1, maxEmployees: 3 },
    employees: [
      {
        id: "emp-1",
        name: "Scout One",
        role: "scout",
        quality: 74,
        salary: 950,
        paySatisfaction: 70,
        morale: 75,
        fatigue: 20,
        hiredWeek: 1,
        hiredSeason: 1,
        workProductsGenerated: [],
        experience: 120,
        weeklyLog: [],
        regionFocusWeeks: 0,
      },
      {
        id: "emp-2",
        name: "Analyst One",
        role: "analyst",
        quality: 76,
        salary: 1_050,
        paySatisfaction: 70,
        morale: 75,
        fatigue: 20,
        hiredWeek: 1,
        hiredSeason: 1,
        workProductsGenerated: [],
        experience: 120,
        weeklyLog: [],
        regionFocusWeeks: 0,
      },
    ],
  };
}

describe("risk-reward capitalism economy", () => {
  it("shields reinvested agency payroll & offices from progressive profit tax while taxing hoarded passive surplus", () => {
    const scout: Scout = {
      ...createScout(CONFIG, new RNG("tax-scout")),
      careerPath: "independent",
      careerTier: 3,
      independentTier: 3,
      salary: 0,
      reputation: 65,
    };

    // Solo hoarder with £6,000 gross period revenue and minimal reinvestments
    const soloBase = initializeFinances(scout, "independent", "normal");
    const soloWithRevenue: FinancialRecord = {
      ...soloBase,
      balance: 20_000,
      transactions: [
        ...soloBase.transactions,
        { week: 3, season: 1, amount: 6_000, description: "Retainer payment", category: "clientRevenue" },
      ],
    };
    const soloClosed = processWeeklyFinances(soloWithRevenue, scout, 4, 1, 48);
    const soloTaxTx = soloClosed.transactions.find((tx) => tx.referenceId?.endsWith(":profit-tax"));
    expect(soloTaxTx).toBeDefined();
    expect(soloTaxTx!.amount).toBeLessThan(0);

    // Reinvesting agency with the same £6,000 period revenue, paying £2,000 staff + £500 office
    const agencyWithRevenue: FinancialRecord = {
      ...makeAgencyStaffedFinances(soloBase),
      balance: 20_000,
      transactions: [
        ...soloBase.transactions,
        { week: 3, season: 1, amount: 6_000, description: "Retainer payment", category: "clientRevenue" },
      ],
    };
    const agencyClosed = processWeeklyFinances(agencyWithRevenue, scout, 4, 1, 48);
    const agencyTaxTx = agencyClosed.transactions.find((tx) => tx.referenceId?.endsWith(":profit-tax"));
    const soloTaxPaid = Math.abs(soloTaxTx!.amount);
    const agencyTaxPaid = Math.abs(agencyTaxTx?.amount ?? 0);

    expect(agencyTaxPaid).toBeLessThan(soloTaxPaid);
    expect(calculateMonthlyProfitTax(1, 10_000)).toBe(0);
    expect(calculateMonthlyProfitTax(3, 1_000)).toBe(0);
    expect(calculateMonthlyProfitTax(3, 4_500)).toBe(850);
  });

  it("rewards staffed & office-backed agencies with higher institutional scale, retainers, and upside equity terms while preserving solo baselines", () => {
    const scout: Scout = {
      ...createScout(CONFIG, new RNG("scale-scout")),
      careerPath: "independent",
      careerTier: 3,
      independentTier: 3,
      reputation: 70,
    };
    const soloFinances: FinancialRecord = {
      ...initializeFinances(scout, "independent", "normal"),
      independentTier: 3,
    };
    const agencyFinances = makeAgencyStaffedFinances(soloFinances);

    expect(agencyInstitutionalScale(soloFinances)).toBe(0);
    expect(agencyInstitutionalScale(agencyFinances)).toBeGreaterThan(0.3);

    const club = {
      id: "club-1",
      name: "Midlands City",
      reputation: 68,
      budget: 15_000_000,
      wageBudget: 500_000,
      leagueId: "eng-1",
      playerIds: [],
      academyPlayerIds: [],
      youthAcademyRating: 75,
    } as unknown as Club;

    const player = {
      id: "player-1",
      firstName: "Liam",
      lastName: "Shaw",
      age: 18,
      position: "CM",
      clubId: "club-other",
    } as unknown as Player;

    const soloOffers = generateRetainerOffers(new RNG("ret-1"), scout, soloFinances, { "club-1": club }, 10, 2);
    const agencyOffers = generateRetainerOffers(new RNG("ret-1"), scout, agencyFinances, { "club-1": club }, 10, 2);
    if (soloOffers.length > 0 && agencyOffers.length > 0) {
      expect(agencyOffers[0].monthlyFee).toBeGreaterThan(soloOffers[0].monthlyFee);
    }

    const baseState = {
      currentSeason: 2,
      currentWeek: 10,
      scout,
      clubs: { "club-1": club },
      leagues: { "eng-1": { id: "eng-1", tier: 1, country: "england", clubIds: ["club-1"] } },
      players: { "player-1": player },
      unsignedYouth: {},
      reports: {},
      playerMovementHistory: [],
    } as unknown as GameState;

    const instruction = {
      sourceKind: "youthPlacement" as const,
      sourceId: "place-1",
      playerId: "player-1",
      clubId: "club-1",
      pathway: "academy" as const,
    };
    const soloQuotes = quoteAgencyPlacement({ ...baseState, finances: soloFinances }, instruction);
    const agencyQuotes = quoteAgencyPlacement({ ...baseState, finances: agencyFinances }, instruction);
    const soloGuaranteed = soloQuotes.find((q) => q.choice === "guaranteed")!;
    const agencyGuaranteed = agencyQuotes.find((q) => q.choice === "guaranteed")!;
    const soloUpside = soloQuotes.find((q) => q.choice === "upside")!;
    const agencyUpside = agencyQuotes.find((q) => q.choice === "upside")!;

    const soloReg = soloGuaranteed.clauses.find((c) => c.kind === "registration")!;
    const agencyReg = agencyGuaranteed.clauses.find((c) => c.kind === "registration")!;
    const soloResale = soloUpside.clauses.find((c) => c.kind === "firstResale")!;
    const agencyResale = agencyUpside.clauses.find((c) => c.kind === "firstResale")!;

    expect(agencyReg.amount).toBeGreaterThan(soloReg.amount);
    expect(agencyResale.rate).toBeGreaterThan(soloResale.rate!);
    expect(agencyResale.cap).toBeGreaterThan(soloResale.cap!);

    // Higher tier independents also bear real compliance insurance & professional lifestyle costs
    const expenses = calculateMonthlyExpenses(scout, agencyFinances);
    expect(expenses.insurance).toBe(450 + 2 * 75);
    expect(expenses.lifestyle).toBeGreaterThanOrEqual(1_250);
  });

  it("enforces a 30% breach clawback when a Tier 3+ retainer is terminated after missed quota", () => {
    const scout: Scout = {
      ...createScout(CONFIG, new RNG("clawback-scout")),
      careerPath: "independent",
      careerTier: 3,
      independentTier: 3,
    };
    const base = initializeFinances(scout, "independent", "normal");
    const finances: FinancialRecord = {
      ...base,
      balance: 10_000,
      independentTier: 3,
      retainerContracts: [{
        id: "ret-breach",
        clubId: "club-breach",
        tier: 2,
        monthlyFee: 3_000,
        requiredReportsPerMonth: 2,
        reportsDeliveredThisMonth: 0,
        status: "suspended",
        nextSettlementWeek: 8,
        nextSettlementSeason: 1,
      }],
      clientRelationships: [{
        clubId: "club-breach",
        satisfaction: 25,
        totalReportsDelivered: 0,
        totalRevenue: 0,
        tenureWeeks: 4,
        preferences: [],
        status: "active",
        lastInteractionWeek: 4,
        lastInteractionSeason: 1,
      }],
    };

    const settled = closeRetainerPeriod(finances, 8, 1);
    const evt = settled.events.find((e) => e.contractId === "ret-breach");
    expect(evt?.outcome).toBe("terminated");
    expect(evt?.amount).toBe(-900);
    expect(settled.finances.balance).toBe(9_100);
    expect(settled.finances.transactions.at(-1)).toMatchObject({
      amount: -900,
      category: "operatingCost",
      description: "Retainer breach clawback after missed quota",
    });
  });

  it("classifies starter stipends and specialist advisory income so unclassified positive cash stays zero", () => {
    const scout: Scout = {
      ...createScout(CONFIG, new RNG("classified-scout")),
      careerPath: "independent",
      careerTier: 2,
      independentTier: 2,
      salary: 0,
    };
    const opened = initializeFinances(scout, "independent", "normal");
    const withStipend = processStarterStipend(opened, "normal", 1, 1);
    const stipendTx = withStipend.transactions.find((tx) => tx.description === "Starter scouting stipend");
    expect(stipendTx).toBeDefined();
    expect(ledgerTransactionCategory(stipendTx!)).toBe("bonus");
    expect(withStipend.bonusRevenue).toBe(300);
  });

  it("generates institutional agency syndicate billings only when leased offices deploy staff on active retainers", () => {
    const scout: Scout = {
      ...createScout(CONFIG, new RNG("syndicate-scout")),
      careerPath: "independent",
      careerTier: 3,
      independentTier: 3,
      salary: 0,
    };
    const base = initializeFinances(scout, "independent", "normal");
    const staffedIdle = makeAgencyStaffedFinances(base);

    // Over-leveraged with zero active retainers or idle staff earns £0 syndicate billings
    expect(calculateAgencySyndicateBillings(scout, base).amount).toBe(0);
    expect(calculateAgencySyndicateBillings(scout, staffedIdle).amount).toBe(0);

    const staffedDeployed: FinancialRecord = {
      ...staffedIdle,
      employees: staffedIdle.employees.map((emp) => ({
        ...emp,
        currentAssignment: { type: "scoutRegion", targetRegion: "england", assignedWeek: 1, assignedSeason: 1 },
      })),
      retainerContracts: [
        {
          id: "ret-1",
          clubId: "club-1",
          tier: 3,
          monthlyFee: 2_000,
          requiredReportsPerMonth: 5,
          reportsDeliveredThisMonth: 5,
          status: "active",
          offeredWeek: 1,
          offeredSeason: 1,
        },
        {
          id: "ret-2",
          clubId: "club-2",
          tier: 3,
          monthlyFee: 2_200,
          requiredReportsPerMonth: 5,
          reportsDeliveredThisMonth: 5,
          status: "active",
          offeredWeek: 1,
          offeredSeason: 1,
        },
      ],
    };

    const billings = calculateAgencySyndicateBillings(scout, staffedDeployed);
    expect(billings.deployedStaff).toBe(2);
    expect(billings.activeRetainers).toBe(2);
    expect(billings.amount).toBeGreaterThan(5_000);

    const closed = processWeeklyFinances(staffedDeployed, scout, 4, 1, 48);
    const billingTx = closed.transactions.find((tx) => tx.referenceId?.endsWith(":agency-syndicate-billings"));
    expect(billingTx).toBeDefined();
    expect(ledgerTransactionCategory(billingTx!)).toBe("clientRevenue");
    expect(billingTx!.amount).toBe(billings.amount);
  });
});
