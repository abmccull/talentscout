import { describe, expect, it } from "vitest";

import type {
  AgencyEmployee,
  Club,
  FinancialRecord,
  GameState,
  JobOffer,
  NewGameConfig,
  Player,
  RetainerContract,
  Scout,
  Territory,
} from "@/engine/core/types";
import {
  advanceIndependentTier,
  attemptCareerTierAdvancement,
  canChooseCareerPath,
  calculatePerformanceReview,
  checkIndependentTierAdvancement,
  endClubEmployment,
  ensureLeadershipDelegationTeam,
  generateJobOffersForTier,
  transitionToClubEmployment,
  updateReputation,
} from "@/engine/career";
import { getClubPathOpening } from "@/engine/career/pathChoice";
import { monthlyEquivalentOfWeeklyAmount } from "@/engine/core/annualization";
import {
  applyLegacyPerks,
  generateCompletedCareer,
  generateLegacyProfile,
  markCareerVoluntarilyRetired,
  VOLUNTARY_RETIREMENT_MARKER,
} from "@/engine/career/legacy";
import { createScout } from "@/engine/scout/creation";
import { initializeFinances, applyBalanceTransaction } from "@/engine/finance";
import {
  delegateScoutingTask,
  processNPCDelegations,
} from "@/engine/core/quickScout";
import { RNG } from "@/engine/rng";
import { createFinanceActions } from "@/stores/actions/financeActions";
import type {
  GameStoreState,
  GetState,
  SetState,
} from "@/stores/actions/types";
import { completedPromotionWork } from "../fixtures/careerPromotion";

const CONFIG: NewGameConfig = {
  scoutFirstName: "Organic",
  scoutLastName: "Journey",
  scoutAge: 29,
  specialization: "youth",
  difficulty: "normal",
  worldSeed: "organic-career-proof",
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

const CLUBS: Record<string, Club> = {
  academy_fc: {
    id: "academy_fc",
    name: "Academy FC",
    shortName: "AFC",
    leagueId: "league_1",
    reputation: 28,
    budget: 2_000_000,
    scoutingPhilosophy: "academyFirst",
    managerId: "manager_1",
    playerIds: ["player_1"],
    youthAcademyRating: 15,
  },
};

const TERRITORY: Territory = {
  id: "territory_england",
  name: "England",
  country: "England",
  countryKey: "england",
  leagueIds: ["league_1"],
  maxScouts: 4,
  assignedScoutIds: [],
};

const PLAYER = {
  id: "player_1",
  firstName: "Sam",
  lastName: "Prospect",
  age: 18,
  position: "ST",
  clubId: "academy_fc",
  currentAbility: 112,
  potentialAbility: 158,
  attributes: {
    firstTouch: 13,
    passing: 11,
    dribbling: 14,
    shooting: 14,
    heading: 10,
    pace: 15,
    strength: 10,
    stamina: 13,
    agility: 14,
    composure: 12,
    positioning: 12,
    workRate: 13,
    decisionMaking: 11,
    offTheBall: 14,
    pressing: 12,
    defensiveAwareness: 7,
  },
} as unknown as Player;

function recordReportWork(
  scout: Scout,
  targetReportCount: number,
  quality = 100,
): Scout {
  let worked = scout;
  while (worked.reportsSubmitted < targetReportCount) {
    worked = updateReputation(worked, { type: "reportSubmitted", quality });
    worked = { ...worked, reportsSubmitted: worked.reportsSubmitted + 1 };
  }
  return worked;
}

function activeRetainer(index: number): RetainerContract {
  return {
    id: `retainer_${index}`,
    clubId: `client_${index}`,
    tier: 2,
    monthlyFee: 1_500,
    requiredReportsPerMonth: 2,
    reportsDeliveredThisMonth: 0,
    status: "active",
  };
}

function agencyEmployee(): AgencyEmployee {
  return {
    id: "employee_1",
    name: "Casey Analyst",
    role: "analyst",
    quality: 65,
    salary: 900,
    morale: 70,
    fatigue: 0,
    hiredWeek: 8,
    hiredSeason: 2,
    reportsGenerated: [],
    experience: 2,
    weeklyLog: [],
    regionFocusWeeks: 0,
  };
}

function careerState(scout: Scout, finances: FinancialRecord): GameState {
  return {
    seed: CONFIG.worldSeed,
    currentWeek: 12,
    currentSeason: 2,
    scout,
    finances,
    clubs: CLUBS,
    leagues: {},
    players: { [PLAYER.id]: PLAYER },
    fixtures: {},
    territories: { [TERRITORY.id]: TERRITORY },
    countries: ["england"],
    npcScouts: {},
    npcReports: {},
    npcDelegations: {},
    managerDirectives: [],
    jobOffers: [],
    inbox: [],
    reports: {},
    placementReports: {},
    discoveryRecords: [],
    completedScenarioIds: [],
    legacyScore: {
      youthFound: 0,
      firstTeamBreakthroughs: 0,
      internationalCapsFromFinds: 0,
      totalScore: 80,
      clubsWorkedAt: 1,
      countriesScouted: 1,
      careerHighTier: scout.careerTier,
      totalSeasons: 1,
      bestDiscoveryName: "",
      bestDiscoveryPA: 0,
      scenariosCompleted: 0,
    },
    boardProfile: undefined,
    systemFitCache: {},
  } as unknown as GameState;
}

function choosePathThroughStore(state: GameState, path: "club" | "independent", reviewedOffer?: JobOffer): GameState {
  let store = { gameState: state } as unknown as GameStoreState;
  const get: GetState = () => store;
  const set: SetState = (partial) => {
    const update = typeof partial === "function" ? partial(store) : partial;
    store = { ...store, ...update };
  };
  createFinanceActions(get, set).chooseCareerPath(path, reviewedOffer);
  return store.gameState as GameState;
}

describe("organic career journey", () => {
  it("earns the path decision from report work, then creates genuinely divergent states", () => {
    const created = createScout(CONFIG, new RNG("organic-career-scout"));
    const openingFinances = initializeFinances(created, "independent", "normal");

    expect(created).toMatchObject({
      careerTier: 1,
      careerPath: "independent",
      careerPathChosen: false,
      reportsSubmitted: 0,
      reputation: 10,
    });
    expect(canChooseCareerPath(created, openingFinances)).toBe(false);

    const worked = recordReportWork(created, 5);
    const earnedTier = checkIndependentTierAdvancement(worked, openingFinances);
    expect(earnedTier).toBe(2);
    const tierTwo = advanceIndependentTier(worked, openingFinances, earnedTier!);

    expect(tierTwo.scout).toMatchObject({
      careerTier: 2,
      independentTier: 2,
      careerPathChosen: false,
      reportsSubmitted: 5,
      reputation: 20,
    });
    expect(canChooseCareerPath(tierTwo.scout, tierTwo.finances)).toBe(true);

    const choicePoint = careerState(tierTwo.scout, tierTwo.finances);
    const independent = choosePathThroughStore(structuredClone(choicePoint), "independent");
    const employed = choosePathThroughStore(structuredClone(choicePoint), "club");
    const { offer, generatedOffers } = getClubPathOpening(choicePoint);
    expect(choicePoint.jobOffers).toEqual([]);
    expect(choicePoint.scout.careerPathChosen).toBe(false);
    expect(offer).toBeDefined();
    expect(choosePathThroughStore(choicePoint, "club", offer)).toEqual(employed);
    expect(choosePathThroughStore(choicePoint, "club", { ...generatedOffers[0], salary: 1 })).toBe(choicePoint);
    const existingOffer = { ...generatedOffers[0], id: "available-club-offer", salary: 901 };
    const withExistingOffer = { ...choicePoint, jobOffers: [existingOffer] };
    expect(getClubPathOpening(withExistingOffer)).toEqual({ offer: existingOffer, generatedOffers: [] });
    expect(choosePathThroughStore(withExistingOffer, "club", offer)).toBe(withExistingOffer);
    expect(choosePathThroughStore(withExistingOffer, "club", existingOffer).scout.salary).toBe(901);
    const noExtras = { ...existingOffer, performanceBonusRate: 0, severanceWeeks: 0, educationBudget: 0, travelBudget: 0 };
    const withNoExtras = { ...choicePoint, jobOffers: [noExtras] };
    expect(choosePathThroughStore(withNoExtras, "club", noExtras).scout.employmentContract).toMatchObject({
      performanceBonusRate: 0, severanceWeeks: 0, educationBudget: 0, travelBudget: 0,
    });
    const legacyOpening = {
      ...choicePoint,
      scout: { ...choicePoint.scout, careerTier: 3 as const },
      jobOffers: [{ ...existingOffer, tier: 3 as const, signingBonus: undefined }],
    };
    const reviewedOpening = getClubPathOpening(legacyOpening).offer;
    expect(reviewedOpening?.signingBonus).toBe(0);
    const legacyEmployment = choosePathThroughStore(legacyOpening, "club", reviewedOpening);
    expect(legacyEmployment.scout.employmentContract?.signingBonus).toBe(0);
    expect(legacyEmployment.finances?.balance).toBe(legacyOpening.finances?.balance);

    expect(independent.scout).toMatchObject({
      careerPath: "independent",
      careerPathChosen: true,
      independentTier: 2,
      careerTier: 2,
      reportsSubmitted: 5,
    });
    expect(independent.scout.currentClubId).toBeUndefined();
    expect(employed.scout).toMatchObject({
      careerPath: "club",
      careerPathChosen: true,
      careerTier: 2,
      currentClubId: "academy_fc",
      reportsSubmitted: 5,
    });
    expect(employed.scout.salary).toBeGreaterThan(0);
    expect(employed.finances?.monthlyIncome).toBe(
      monthlyEquivalentOfWeeklyAmount(employed.scout.salary),
    );
    expect(employed.jobOffers).toEqual([]);
  });

  it("keeps report craft useful while verified outcomes remain decisive", () => {
    const created = createScout(CONFIG, new RNG("organic-report-pacing"));
    const openingCases = recordReportWork(created, 5, 35);
    const establishedCase = recordReportWork(openingCases, 6, 50);
    const validatedCase = updateReputation(establishedCase, {
      type: "reportValidated",
      accuracy: 100,
    });

    expect(openingCases.reputation).toBe(20);
    expect(establishedCase.reputation).toBeCloseTo(20.3);
    expect(validatedCase.reputation).toBeCloseTo(23.3);
    expect(establishedCase.reportsSubmitted).toBe(6);
  });

  it("advances through earned business gates and unlocks a save-stable delegation team", () => {
    const created = createScout(CONFIG, new RNG("organic-leadership-scout"));
    const openingFinances = initializeFinances(created, "independent", "normal");
    const firstWork = recordReportWork(created, 5);
    const tierTwo = advanceIndependentTier(
      firstWork,
      openingFinances,
      checkIndependentTierAdvancement(firstWork, openingFinances)!,
    );
    const committed = choosePathThroughStore(
      careerState(tierTwo.scout, tierTwo.finances),
      "independent",
    );

    let leadershipWork = recordReportWork(committed.scout, 50);
    // Established craft is deliberately insufficient for senior promotion;
    // mature, accurate outcomes build the remaining professional standing.
    for (let index = 0; index < 6; index += 1) {
      leadershipWork = updateReputation(leadershipWork, {
        type: "reportValidated",
        accuracy: 100,
      });
    }
    let leadershipFinances = applyBalanceTransaction(
      committed.finances!,
      25_000,
      8,
      2,
      "Verified report marketplace and retainer income",
    );
    leadershipFinances = {
      ...leadershipFinances,
      completedCourses: [
        ...leadershipFinances.completedCourses,
        "fa_level_3",
      ],
      retainerContracts: [activeRetainer(1), activeRetainer(2), activeRetainer(3)],
      employees: [agencyEmployee()],
    };

    const tierThreeNumber = checkIndependentTierAdvancement(
      leadershipWork,
      leadershipFinances,
      completedPromotionWork(leadershipWork, "client_1"),
    );
    expect(tierThreeNumber).toBe(3);
    const tierThree = advanceIndependentTier(
      leadershipWork,
      leadershipFinances,
      tierThreeNumber!,
      completedPromotionWork(leadershipWork, "client_1"),
    );
    const tierFourNumber = checkIndependentTierAdvancement(
      tierThree.scout,
      tierThree.finances,
      completedPromotionWork(tierThree.scout, "client_1"),
    );
    expect(tierFourNumber).toBe(4);
    const tierFour = advanceIndependentTier(
      tierThree.scout,
      tierThree.finances,
      tierFourNumber!,
      completedPromotionWork(tierThree.scout, "client_1"),
    );

    const promotedState = careerState(tierFour.scout, tierFour.finances);
    const bootstrapped = ensureLeadershipDelegationTeam(
      promotedState,
      new RNG("organic-leadership-bootstrap"),
    );
    expect(bootstrapped.addedScoutIds).toHaveLength(2);
    expect(bootstrapped.state.scout.npcScoutIds).toEqual(
      expect.arrayContaining(bootstrapped.addedScoutIds),
    );
    expect(Object.values(bootstrapped.state.npcScouts).every((npc) => npc.territoryId)).toBe(true);

    const reloaded = structuredClone(bootstrapped.state);
    const repeated = ensureLeadershipDelegationTeam(
      reloaded,
      new RNG("organic-leadership-bootstrap"),
    );
    expect(repeated.addedScoutIds).toEqual([]);
    expect(Object.keys(repeated.state.npcScouts)).toEqual(
      bootstrapped.addedScoutIds,
    );

    const delegated = delegateScoutingTask(
      repeated.state,
      bootstrapped.addedScoutIds[0],
      PLAYER.id,
    );
    expect(delegated.result.accepted).toBe(true);
    let delegationState = delegated.state;
    for (let week = 0; week < delegated.result.estimatedWeeks; week++) {
      delegationState = processNPCDelegations(
        delegationState,
        new RNG(`organic-delegation-week-${week}`),
      ).state;
    }
    const delegation = Object.values(delegationState.npcDelegations)[0];
    expect(delegation).toMatchObject({ completed: true, weeksRemaining: 0 });
    expect(delegation.resultReportId).toBeTruthy();
    expect(delegationState.npcReports[delegation.resultReportId!]).toMatchObject({
      playerId: PLAYER.id,
      npcScoutId: bootstrapped.addedScoutIds[0],
    });
  });

  it("uses one qualification gate for independent milestones and club reviews", () => {
    const created = createScout(CONFIG, new RNG("career-tier-authority"));
    const independentScout = {
      ...created,
      careerPath: "independent" as const,
      careerPathChosen: true,
      careerTier: 3 as const,
      independentTier: 3 as const,
      reputation: 80,
      reportsSubmitted: 100,
    };
    const baseFinances = initializeFinances(
      independentScout,
      "independent",
      "normal",
    );
    const qualifiedBusiness = {
      ...baseFinances,
      balance: 50_000,
      retainerContracts: [activeRetainer(1), activeRetainer(2), activeRetainer(3)],
      employees: [agencyEmployee()],
      completedCourses: [],
    };

    expect(checkIndependentTierAdvancement(
      independentScout,
      qualifiedBusiness,
      completedPromotionWork(independentScout, "client_1"),
    )).toBeNull();
    expect(advanceIndependentTier(
      independentScout,
      qualifiedBusiness,
      4,
      completedPromotionWork(independentScout, "client_1"),
    ).scout.careerTier).toBe(3);

    const withQualification = {
      ...qualifiedBusiness,
      completedCourses: ["fa_level_3"],
    };
    const independentPromotion = attemptCareerTierAdvancement(
      independentScout,
      withQualification,
      "independentMilestone",
      completedPromotionWork(independentScout, "client_1"),
    );
    expect(independentPromotion.decision).toMatchObject({
      eligible: true,
      targetTier: 4,
    });
    expect(independentPromotion.scout).toMatchObject({
      careerTier: 4,
      independentTier: 4,
    });
    expect(independentPromotion.finances?.independentTier).toBe(4);

    const clubScout = {
      ...independentScout,
      careerPath: "club" as const,
      independentTier: undefined,
      currentClubId: "academy_fc",
    };
    const blockedClubReview = attemptCareerTierAdvancement(
      clubScout,
      qualifiedBusiness,
      "performanceReview",
      completedPromotionWork(clubScout, "academy_fc"),
    );
    expect(blockedClubReview.decision.blockers).toContain("qualification");
    expect(blockedClubReview.scout.careerTier).toBe(3);

    const clubPromotion = attemptCareerTierAdvancement(
      clubScout,
      withQualification,
      "performanceReview",
      completedPromotionWork(clubScout, "academy_fc"),
    );
    expect(clubPromotion.decision).toMatchObject({
      eligible: true,
      targetTier: 4,
    });
    expect(clubPromotion.scout.careerTier).toBe(4);

    const reviewCannotAdvanceIndependent = attemptCareerTierAdvancement(
      independentScout,
      withQualification,
      "performanceReview",
    );
    expect(reviewCannotAdvanceIndependent.decision.eligible).toBe(false);
    expect(reviewCannotAdvanceIndependent.decision.blockers).toContain("careerPath");
  });

  it("preserves the career through firing, recovery, retirement, and New Game+ inheritance", () => {
    const created = createScout(CONFIG, new RNG("organic-recovery-scout"));
    const worked = recordReportWork(created, 5);
    const finances = initializeFinances(worked, "independent", "normal");
    const tierTwo = advanceIndependentTier(
      worked,
      finances,
      checkIndependentTierAdvancement(worked, finances)!,
    );
    const employed = choosePathThroughStore(
      careerState(tierTwo.scout, tierTwo.finances),
      "club",
    );

    const failedReview = calculatePerformanceReview(
      employed.scout,
      [],
      employed.currentSeason,
    );
    expect(failedReview.outcome).toBe("fired");
    const availableForWork = endClubEmployment(employed.scout);
    expect(availableForWork).toMatchObject({
      careerPath: "independent",
      careerPathChosen: true,
      careerTier: 2,
      reportsSubmitted: 5,
      salary: 0,
    });
    expect(availableForWork.currentClubId).toBeUndefined();

    const recoveryOffers = generateJobOffersForTier(
      new RNG("organic-recovery-offer"),
      availableForWork,
      CLUBS,
      3,
      2,
    );
    expect(recoveryOffers.length).toBeGreaterThan(0);
    const rehired = transitionToClubEmployment(
      availableForWork,
      employed.finances!,
      recoveryOffers[0],
      3,
      ["england"],
    );
    expect(rehired.scout).toMatchObject({
      careerPath: "club",
      currentClubId: "academy_fc",
      reportsSubmitted: 5,
    });

    const retirementState = careerState(rehired.scout, rehired.finances);
    retirementState.currentSeason = 4;
    retirementState.legacyScore = {
      ...retirementState.legacyScore,
      careerHighTier: 4,
      totalSeasons: 3,
    };
    const retired = markCareerVoluntarilyRetired(retirementState);
    expect(retired?.completedScenarioIds).toContain(VOLUNTARY_RETIREMENT_MARKER);

    const archive = generateLegacyProfile(retired!);
    expect(archive.completedCareers).toHaveLength(1);
    expect(archive.completedCareers[0]).toMatchObject({
      scoutName: "Organic Journey",
      finalTier: 4,
      seasonsPlayed: 3,
    });
    expect(archive.completedCareers[0].signature).toMatchObject({
      version: 1,
      id: expect.stringMatching(/^career-signature:/),
      startHook: expect.any(String),
    });
    expect(archive.completedCareers[0].finalChapter?.summary).toEqual(expect.any(String));
    expect(archive.legacyPerks.map((perk) => perk.id)).toEqual(
      expect.arrayContaining([
        "starting_network",
        "reputation_head_start",
        "financial_cushion",
      ]),
    );

    const inheritance = applyLegacyPerks(
      { ...CONFIG, worldSeed: "organic-career-new-game-plus" },
      archive,
      ["starting_network", "reputation_head_start", "financial_cushion"],
    );
    expect(inheritance).toMatchObject({
      extraContacts: 2,
      reputationBonus: 10,
      budgetBonusPercent: 20,
    });
    expect(inheritance.config.worldSeed).toBe("organic-career-new-game-plus");
    expect(inheritance.config.legacyUnlockIds).toEqual([
      "legacy-perk:starting_network",
      "legacy-perk:reputation_head_start",
      "legacy-perk:financial_cushion",
    ]);
  });

  it("archives report-case hit rate without counting revisions as new judgments", () => {
    const scout = {
      ...createScout(CONFIG, new RNG("organic-legacy-report-cases")),
      successfulFinds: 1,
    };
    const state = careerState(
      scout,
      initializeFinances(scout, "independent", "normal"),
    );
    state.reports = {
      first: {
        id: "first",
        caseId: "case-player-1",
        scoutId: scout.id,
        playerId: PLAYER.id,
        submittedWeek: 3,
        submittedSeason: 1,
        revision: 1,
      },
      revision: {
        id: "revision",
        caseId: "case-player-1",
        scoutId: scout.id,
        playerId: PLAYER.id,
        submittedWeek: 7,
        submittedSeason: 1,
        revision: 2,
        supersedesReportId: "first",
      },
    } as unknown as GameState["reports"];

    expect(generateCompletedCareer(state).hitRate).toBe(1);
  });
});
