import { createCareerAttemptId } from "@/engine/career/careerAttempt";
import { openReputationJournal } from "@/engine/career/reputationJournal";
import { revealGamePortraits } from "@/engine/players/portraits/gameIntegration";
import type {
  GameState,
  NewGameConfig,
  Scout,
  Player,
  Club,
  League,
  Fixture,
  Contact,
  Specialization,
  UnsignedYouth,
  ManagerDirective,
} from "@/engine/core/types";
import { generateDirectives } from "@/engine/firstTeam";
import { checkToolUnlocks } from "@/engine/tools";
import {
  deriveYouthRecruitmentBriefCapacity,
  generateSeasonTournaments,
  generateYouthRecruitmentBriefs,
} from "@/engine/youth";
import { createRNG } from "@/engine/rng";
import { getSeasonLength } from "@/engine/core/gameDate";
import {
  createRunManifest,
  deriveWorldTraitIds,
  applyScoutIdentityContactEffects,
  formatScoutIdentityBrief,
  formatWorldTraitBrief,
  getScoutIdentityContentDefinitionIds,
  getRunSimulationModifiers,
  getWorldTraitContentDefinitionIds,
} from "@/engine/run";
import { getRunContentDefinitionIds } from "@/engine/content/registry";
import { getGameModeIdForSpecialization } from "@/engine/content/modeDefinitions";
import { createConsequenceEngineState } from "@/engine/consequences";
import { createAccessAgreementState } from "@/engine/consequences/accessAgreements";
import { createEventDirectorState } from "@/engine/events/eventDirector";
import { createStoryDirectorStateV2 } from "@/engine/events/storyDirectorV2";
import {
  createCareerEraDirectorState,
  deriveCareerEraContext,
  directCareerEra,
} from "@/engine/events/careerEraDirector";
import { createStakeholderProfileRegistry } from "@/engine/consequences/stakeholderProfiles";
import { createCareerStoryArchiveState } from "@/engine/consequences/careerStoryArchive";
import { createCareerChronologyState, recordCareerTierReached } from "@/engine/career/chronology";
import { createCareerMomentState } from "@/engine/career/careerMoments";
import { generateSeasonEvents } from "@/engine/core/seasonEvents";
import { offerSeasonEventDecisions } from "@/engine/core/seasonEventEffects";
import { rollWorldShock } from "@/engine/world/worldShocks";
import { createEmptyPool } from "@/engine/freeAgents/pool";
import { createDashboardState } from "@/engine/dashboard/state";
import {
  initializeTransferWindows,
  isTransferWindowOpen,
  getCurrentTransferWindow,
} from "@/engine/core/transferWindow";
import {
  applyWorldConditionSeasonStart,
  createWorldConditionState,
  getTravelEligibleCountryKeys,
  getWorldConditionArcContentDefinitionIds,
  getWorldConditionContentDefinitionIds,
  getWorldConditionModifiers,
  initializeWorld,
  createWorldConditionArcState,
  startWorldConditionArcs,
} from "@/engine/world";
import { refreshCulturalCalendarState } from "@/engine/world/culturalCalendarState";
import { createScout } from "@/engine/scout/creation";
import { generateStartingContacts, getContactCoverageCountry } from "@/engine/network/contacts";
import { createWeekSchedule } from "@/engine/core/calendar";
import { createWeeklyStrategyState } from "@/engine/core/weeklyStrategy";
import {
  initializeRegionalKnowledge,
  synchronizeRegionalFamiliarity,
} from "@/engine/specializations/regionalKnowledge";
import { generateManagerProfiles } from "@/engine/analytics";
import { generateRegionalYouth } from "@/engine/youth/generation";
import { completeOpeningMandatePool, makeOpeningGoalkeeperMandate } from "@/engine/finance/goalkeeperMandateOffer";
import { offerNextMandate } from "@/engine/finance/agencyMandateVacancies";
import { refreshSeniorScoutingCall } from "@/engine/finance/seniorScoutingCalls";
import { initializeFinances } from "@/engine/finance";
import {
  createRivalOrganizationState,
  generateRivalScouts,
  getRivalOrganizationContentDefinitionIds,
  initializeRivalOrganizations,
} from "@/engine/rivals";
import { getCountryDataSync, getSecondaryCountries } from "@/data/index";
import { queueGameplayAutosave, snapshotPersistedGameState } from "@/stores/actions/persistGameplayAutosave";
import { useTutorialStore } from "@/stores/tutorialStore";
import {
  applyScenarioSetup,
  getInvalidScenarioReason,
  reconcileScenarioOpeningState,
} from "@/engine/scenarios";
import { getScenarioById } from "@/engine/scenarios/scenarioSetup";
import { getScoutHomeCountry } from "@/engine/world/travel";
import { normalizeCountryKey } from "@/lib/country";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";
import { createOpeningCase } from "@/engine/youth/openingCase";
import { resolveCareerOpeningMode, shouldStartYouthGuidedHour } from "@/engine/youth/openingMode";
import { readPlayerExperience, recordVeteranPrologueTemplate } from "@/lib/playerExperience";
import type { GetState, SetState } from "./actions/types";

const YOUTH_CONTACT_TYPES = new Set([
  "academyCoach",
  "grassrootsOrganizer",
  "schoolCoach",
  "youthAgent",
  "academyDirector",
  "localScout",
]);

function pickRandomUniqueIds(rng: ReturnType<typeof createRNG>, pool: string[], count: number): string[] {
  const available = [...pool];
  const picked: string[] = [];

  while (picked.length < count && available.length > 0) {
    const idx = rng.nextInt(0, available.length - 1);
    picked.push(available[idx]);
    available.splice(idx, 1);
  }

  return picked;
}

function seedContactKnownPlayerIds(
  rng: ReturnType<typeof createRNG>,
  contact: Contact,
  specialization: Specialization,
  players: Record<string, Player>,
  clubs: Record<string, Club>,
  leagues: Record<string, League>,
  unsignedYouth: Record<string, UnsignedYouth>,
  fallbackCountry: string,
): string[] {
  const coverageCountry = getContactCoverageCountry(contact, fallbackCountry);
  const count = rng.nextInt(4, 8);
  const isYouthContact = YOUTH_CONTACT_TYPES.has(contact.type) && specialization === "youth";

  if (isYouthContact) {
    const youthPool = Object.values(unsignedYouth)
      .filter((youth) => !youth.placed && !youth.retired)
      .filter((youth) => !coverageCountry || youth.country === coverageCountry)
      .map((youth) => youth.id);

    return pickRandomUniqueIds(
      rng,
      youthPool.length > 0 ? youthPool : Object.keys(unsignedYouth),
      count,
    );
  }

  const allPlayerIds = Object.keys(players);
  const seniorPool = coverageCountry
    ? allPlayerIds.filter((id) => {
        const player = players[id];
        const club = player ? clubs[player.clubId] : undefined;
        const league = club ? leagues[club.leagueId] : undefined;
        return league?.country === coverageCountry;
      })
    : [];

  return pickRandomUniqueIds(
    rng,
    seniorPool.length > 0 ? seniorPool : allPlayerIds,
    count,
  );
}

/** Construct and enter a new career after the player confirms their setup. */
export async function startNewCareer(config: NewGameConfig, get: GetState, set: SetState): Promise<void> {
  // Apply scenario config overrides before world generation
  // Scenario selection is deliberately outside the Youth EA contract. Ignore
  // any stale transient selection left by an older/full-build session.
  const scenarioId = IS_YOUTH_EARLY_ACCESS ? null : get().selectedScenarioId;
  const scenario = scenarioId ? getScenarioById(scenarioId) : undefined;
  if (scenarioId && !scenario) {
    const reason = getInvalidScenarioReason(scenarioId);
    set({
      selectedScenarioId: null,
      scenarioProgress: {
        scenarioId,
        valid: false,
        objectives: [],
        allRequiredComplete: false,
        failed: true,
        failReason: reason,
        invalidReason: reason,
      },
      scenarioOutcome: "failure",
      scenarioOutcomeScenarioId: scenarioId,
    });
    return;
  }
  const effectiveConfig = scenario ? applyScenarioSetup(config, scenario) : config;

  const selectedCountries = effectiveConfig.selectedCountries ?? ["england"];
  const startingCountry =
    effectiveConfig.startingCountry ??
    effectiveConfig.region ??
    selectedCountries[0] ??
    "england";
  const worldTraitIds = deriveWorldTraitIds(
    effectiveConfig.worldSeed,
    effectiveConfig.specialization,
  );
  const runManifest = createRunManifest({
    rootSeed: effectiveConfig.worldSeed,
    specialization: effectiveConfig.specialization,
    gameModeId: getGameModeIdForSpecialization(effectiveConfig.specialization),
    runKind: scenario ? "challenge" : "career",
    difficulty: effectiveConfig.difficulty,
    selectedCountries,
    startingCountry: selectedCountries.includes(startingCountry)
      ? startingCountry
      : selectedCountries[0],
    integrity: effectiveConfig.difficulty === "ironman" ? "ironman" : "standard",
    worldTraitIds,
    originId: effectiveConfig.originId,
    flawId: effectiveConfig.flawId,
    doctrineIds: effectiveConfig.doctrineIds,
    legacyUnlockIds: effectiveConfig.legacyUnlockIds,
    contentDefinitionIds: [
      ...getRunContentDefinitionIds(
        getGameModeIdForSpecialization(effectiveConfig.specialization),
        scenario?.id,
      ),
      ...getWorldTraitContentDefinitionIds(),
      ...getWorldConditionContentDefinitionIds(),
      ...getWorldConditionArcContentDefinitionIds(),
      ...getScoutIdentityContentDefinitionIds(),
      ...getRivalOrganizationContentDefinitionIds(),
      "narrative-catalog:youth-ea.3",
      "storyline-catalog:storylines.1",
      "consequence-engine:consequences.1",
    ],
  });
  const runModifiers = getRunSimulationModifiers(runManifest);
  const rng = createRNG(effectiveConfig.worldSeed);
  const { leagues, clubs, players, fixtures, territories, subRegions } = await initializeWorld(
    rng,
    selectedCountries,
  );
  let scout = createScout(effectiveConfig, rng);
  // `countries` is the map/travel surface, not a static data catalogue. It
  // must only contain countries actually generated into this world. All
  // secondary talent pools remain present because initializeWorld creates
  // their clubs, players and youth regions even though they have no fixtures.
  const worldCountries = getTravelEligibleCountryKeys({
    countries: [...new Set([...selectedCountries, ...getSecondaryCountries()])],
    territories,
    leagues,
    clubs,
    players,
    fixtures,
    subRegions,
    unsignedYouth: {},
    youthTournaments: {},
  });
  const worldConditionState = createWorldConditionState(
    runManifest,
    worldCountries,
    1,
  );
  const worldConditionArcState = startWorldConditionArcs({
    state: createWorldConditionArcState(),
    rootSeed: runManifest.rootSeed,
    conditions: worldConditionState.active,
    now: { week: 1, season: 1 },
    seasonLength: getSeasonLength(fixtures, 1),
  });
  const initialRegionalKnowledge = initializeRegionalKnowledge(
    worldCountries,
    effectiveConfig.startingCountry ?? effectiveConfig.region ?? selectedCountries[0] ?? "england",
  );
  const synchronizedGeography = synchronizeRegionalFamiliarity(
    scout,
    subRegions,
    initialRegionalKnowledge,
  );
  scout = synchronizedGeography.scout;
  const contacts: Record<string, Contact> = {};
  const startingContacts = applyScoutIdentityContactEffects(
    generateStartingContacts(rng, scout),
    runManifest,
  );

  // Generate initial unsigned youth so the pool is populated from game start.
  // World initialization populates the synchronous country cache, so this
  // lookup is safe without introducing an async branch into new-game setup.
  const initialUnsignedYouth: Record<string, UnsignedYouth> = {};
  const regionalYouthCountries: NonNullable<GameState["regionalYouthCountries"]> = {};
  for (const countryKey of worldCountries) {
    const country = getCountryDataSync(countryKey);
    if (country) {
      const { key, name, nativeNationality, nativeNamePool } = country;
      regionalYouthCountries[key] = { key, name, nativeNationality, nativeNamePool };
    }
  }
  if (effectiveConfig.specialization === "youth" || scout.careerPath === "independent") {
    const youthRng = createRNG(`${effectiveConfig.worldSeed}-youth-s1`);
    for (const countryKey of worldCountries) {
      const countryData = getCountryDataSync(countryKey);
      if (!countryData) continue;
      // Call multiple times per country to overcome 30% chance gate
      const conditionModifiers = getWorldConditionModifiers(
        { worldConditionState },
        countryKey,
      );
      const initialGenerationAttempts = Math.max(
        5,
        Math.round(10 * conditionModifiers.discoveryMultiplier),
      );
      for (let attempt = 0; attempt < initialGenerationAttempts; attempt++) {
        const countrySubRegions = Object.values(synchronizedGeography.subRegions).filter(
          (subRegion) =>
            (subRegion.countryKey ?? normalizeCountryKey(subRegion.country)) === countryData.key,
        );
        const batch = generateRegionalYouth(
          youthRng,
          countryData,
          1,
          attempt + 1,
          countrySubRegions,
          runModifiers.youthTalentMultiplier,
          "initial",
        );
        for (const y of batch) initialUnsignedYouth[y.id] = y;
      }
    }
  }

  // Populate knownPlayerIds after world generation so contacts are grounded
  // in their actual coverage country instead of a random world region.
  const scoutHomeCountry = getScoutHomeCountry(scout);

  for (const c of startingContacts) {
    const knownPlayerIds = seedContactKnownPlayerIds(
      rng,
      c,
      effectiveConfig.specialization,
      players,
      clubs,
      leagues,
      initialUnsignedYouth,
      scoutHomeCountry,
    );
    contacts[c.id] = { ...c, knownPlayerIds };
  }

  // Generate season events and transfer windows for season 1
  const initialSeasonEvents = generateSeasonEvents(
    1,
    getSeasonLength(fixtures, 1),
  );
  const initialTransferWindows = initializeTransferWindows(1);
  const initialTransferWindow = getCurrentTransferWindow(
    initialTransferWindows.map((w) => ({ ...w, isOpen: isTransferWindowOpen([w], 1) })),
    1,
  );
  const initialRecruitmentBriefs = Object.fromEntries(
    generateYouthRecruitmentBriefs(
      createRNG(`${effectiveConfig.worldSeed}-academy-briefs-s1w1`),
      Object.values(clubs),
      players,
      1,
      1,
      {},
      deriveYouthRecruitmentBriefCapacity(
        getWorldConditionModifiers({ worldConditionState }).opportunityMultiplier,
      ),
      getSeasonLength(fixtures, 1),
      effectiveConfig.worldSeed,
      runManifest,
    ).map((brief) => [brief.id, brief]),
  );

  // Build a temporary state object so Phase 2 generators can read world data
  const tempState: GameState = {
    seed: effectiveConfig.worldSeed,
    runManifest,
    currentWeek: 1,
    currentSeason: 1,
    difficulty: effectiveConfig.difficulty,
    scout,
    leagues,
    clubs,
    players,
    fixtures,
    observations: {},
    reports: {},
    reportWorkItems: {},
    scoutingCases: {},
    reportDeliveries: {},
    clubDecisions: {},
    youthRecruitmentBriefs: initialRecruitmentBriefs,
    recommendationReviews: {},
    contacts,
    accessAgreements: createAccessAgreementState(undefined),
    schedule: createWeekSchedule(1, 1),
    weeklyStrategy: createWeeklyStrategyState(1, 1),
    dashboardState: createDashboardState(),
    jobOffers: [],
    performanceReviews: [],
    inbox: [],
    npcScouts: {},
    npcReports: {},
    npcDelegations: {},
    territories,
    countries: worldCountries,
    worldConditionState,
    worldConditionArcState,
    narrativeEvents: [],
    activeStorylines: [],
    eventDirector: createEventDirectorState(),
    storyDirectorV2: createStoryDirectorStateV2(),
    careerEraDirectorState: createCareerEraDirectorState(),
    consequenceState: createConsequenceEngineState(),
    careerStoryArchive: createCareerStoryArchiveState(),
    eventChains: [],
    rivalScouts: {},
    rivalOrganizationState: createRivalOrganizationState(),
    rivalActivities: [],
    unlockedTools: [],
    managerProfiles: {},
    seasonEvents: initialSeasonEvents,
    transferWindow: initialTransferWindow,
    completedScenarioIds: [],
    discoveryRecords: [],
    performanceHistory: [],
    careerChronology: recordCareerTierReached(
      createCareerChronologyState({
        currentSeason: 1,
        careerTier: scout.careerTier,
      }),
      scout.careerTier,
      { week: 1, season: 1 },
    ),
    careerMoments: createCareerMomentState(),
    transferRecords: [],
    playedFixtures: [],
    watchlist: [],
    watchlistTags: {},
    watchlistNotes: {},
    shadowSquad: {},
    contactIntel: {},
    unsignedYouth: initialUnsignedYouth,
    regionalYouthCountries,
    placementReports: {},
    gutFeelings: [],
    reflectionJournal: {},
    alumniRecords: [],
    legacyScore: {
      youthFound: 0,
      firstTeamBreakthroughs: 0,
      internationalCapsFromFinds: 0,
      totalScore: 0,
      clubsWorkedAt: 0,
      countriesScouted: 0,
      careerHighTier: 0,
      totalSeasons: 0,
      bestDiscoveryName: "",
      bestDiscoveryPA: 0,
      scenariosCompleted: 0,
    },
    subRegions: synchronizedGeography.subRegions,
    youthTournaments: {},
    internationalAssignments: [],
    activeInternationalAssignment: null,
    internationalAssignmentHistory: [],
    retiredPlayerIds: [],
    retiredPlayers: {},
    playerMovementHistory: [],
    // First-Team Scouting System
    managerDirectives: [],
    clubResponses: [],
    systemFitCache: {},
    // Transfer Negotiation System (F4)
    activeNegotiations: [],
    // Match Rating System
    matchRatings: {},
    // F14: Financial Strategy Layer
    scoutingInfrastructure: {
      dataSubscription: "none" as const,
      travelBudget: "economy" as const,
      officeEquipment: "basic" as const,
      investmentCosts: { weekly: 0, oneTime: 0 },
    },
    // Data Scouting System
    predictions: [],
    dataAnalysts: [],
    pendingAnalystCandidates: [],
    statisticalProfiles: {},
    anomalyFlags: [],
    analystReports: {},
    // Discipline/Card System
    disciplinaryRecords: {},
    // Regional Scouting Depth (F13)
    regionalKnowledge: initialRegionalKnowledge,
    // Dynamic Board Expectations (F10)
    boardReactions: [],
    // Board satisfaction tracking (A4)
    satisfactionHistory: [],
    // Interactive observation sessions
    completedInteractiveSessions: [],
    // Free Agent System
    freeAgentPool: createEmptyPool(1),
    freeAgentNegotiations: [],
    activeLoans: [],
    loanHistory: [],
    loanRecommendations: [],
    createdAt: Date.now(),
    careerAttemptId: createCareerAttemptId(),
    lastSaved: Date.now(),
    totalWeeksPlayed: 0,
  };

  // ── Phase 2 initialization ──────────────────────────────────────────────

  // 1. Initialize finances (difficulty scales starting cash and stipend)
  const finances = initializeFinances(scout, undefined, effectiveConfig.difficulty);

  // 2. Generate rival scouts (uses a dedicated seed)
  const rivalRng = createRNG(`${effectiveConfig.worldSeed}-rivals-init`);
  const rivalScouts = generateRivalScouts(rivalRng, tempState);
  const rivalOrganizationState = initializeRivalOrganizations(
    effectiveConfig.worldSeed,
    rivalScouts,
    1,
  ).state;

  // 3. Generate manager profiles for all clubs
  const managerRng = createRNG(`${effectiveConfig.worldSeed}-managers-init`);
  const managerProfiles = generateManagerProfiles(managerRng, clubs, { players, leagues });

  // 4. Check for any starting tools the scout might already qualify for
  const startingTools = checkToolUnlocks(scout, [], 0);

  // 5. Generate initial manager directives for first-team scouts
  let initialDirectives: ManagerDirective[] = [];
  if (effectiveConfig.specialization === "firstTeam" && scout.currentClubId) {
    const directiveRng = createRNG(`${effectiveConfig.worldSeed}-directives-s1`);
    const club = clubs[scout.currentClubId];
    const manager = managerProfiles[scout.currentClubId];
    if (club && manager) {
      initialDirectives = generateDirectives(
        directiveRng,
        club,
        manager,
        players,
        1,
      );
    }
  }

  const specializationLabel =
    effectiveConfig.specialization === "youth" ? "Youth Scout"
    : effectiveConfig.specialization === "firstTeam" ? "First Team Scout"
    : effectiveConfig.specialization === "regional" ? "Regional Expert"
    : "Data Scout";
  const scoutIdentityBrief = formatScoutIdentityBrief(runManifest);

  const employmentIntro = scout.currentClubId
    ? `You are employed as a club scout with a weekly salary of £${scout.salary}. Your club expects reports aligned with their scouting priorities. Build trust with your employer to earn more influence over signings.`
    : `You are a freelance scout. Turn distinct evidence-backed cases into marketplace sales, placements, and trusted client work. Build your reputation through delivery and the consequences of your judgment.`;

  // Generate initial youth tournaments for season 1
  const tournamentRng = createRNG(`${effectiveConfig.worldSeed}-tournaments-s1`);
  const initialTournaments = generateSeasonTournaments(tournamentRng, 1, tempState.countries, scout);
  const openingShock = rollWorldShock(tempState, "opening");

  const rawGameState: GameState = {
    ...tempState,
    clubs: openingShock.updatedClubs,
    worldShocks: [openingShock.shock],
    youthTournaments: initialTournaments,
    inbox: [
      {
        id: "welcome",
        week: 1,
        season: 1,
        type: "event",
        title: "Welcome to TalentScout",
        body: IS_YOUTH_EARLY_ACCESS ? [
          `Welcome, ${scout.firstName}. Your Youth Scout career starts here.`,
          employmentIntro,
          "Head to the live touchline from Desk. Watch each animated passage and log Strengths (+), Red Flags (−), or Re-tests (?) on specific football skills.",
          "After full time, review your Touchline Debrief and file a scout report with your call, evidence, and next test.",
          "Planner has seven day slots each week. Book a live watch, meet a local contact, study tape, or take a recovery day.",
          "Follow your leads in Prospects and your filings in Reports. Career tracks placement fees in pounds (£) and the players you helped place.",
          "The game supports 22 scouting countries. World shows the countries in this career and what it costs to travel there.",
        ].join("\n\n") : [
          `Welcome, ${scout.firstName} ${scout.lastName}. Your career as a ${specializationLabel} begins now.`,
          "",
          employmentIntro,
          "",
          "YOUR ROLE",
          "As a scout, your job is to find players worth signing and write convincing reports that persuade clubs to act. You observe players at matches, through video analysis, and via contacts on the ground.",
          "",
          "SCHEDULING ACTIVITIES",
          "Open the Calendar screen each week to plan your time. You have 7 day-slots (Monday through Sunday). Schedule activities such as attending matches, writing reports, networking meetings, or rest. Once your week is planned, press Advance Week to simulate it.",
          "",
          "SCOUTING MATCHES",
          "Find an upcoming fixture in the Calendar or Fixture list and schedule an Attend Match activity. During the match you can focus on up to 3 players — choose a lens (Technical, Physical, Mental, or Tactical) to direct your observations. The more sessions you spend watching a player, the narrower your confidence ranges become on their report.",
          "",
          "WRITING REPORTS",
          "After observing a player at least once, open their Player Profile and navigate to the Report Writer. Choose your conviction level carefully: a Table Pound stakes your personal reputation and should only be used when you are certain about a player.",
          "",
          "BUILDING YOUR NETWORK",
          "Schedule networking meetings to develop contacts — agents, academy coaches, club staff, and journalists. High-quality contacts share tips about players you have not yet spotted yourself.",
          "",
          "REPUTATION AND CAREER PROGRESSION",
          "Your first filing opens an accountable scouting case; revisions require new evidence and do not inflate output. Delivery, calibrated conviction, and later player outcomes build or damage your standing. As your reputation grows, clubs offer better roles and wider territories.",
          "",
          "Good luck, scout. The pitch is waiting.",
        ].join("\n"),
        read: false,
        actionRequired: false,
      },
      {
        id: "starter-bonus",
        week: 1,
        season: 1,
        type: "event",
        title: "Welcome Package",
        body: "Welcome to scouting! As part of your starter package, your first report sold will earn a 50% bonus payment, and your first placement fee will earn a 25% bonus. Make them count!",
        read: false,
        actionRequired: false,
      },
      {
        id: `run-conditions-${runManifest.fingerprint}`,
        week: 1,
        season: 1,
        type: "news",
        title: "This Career's Football World",
        body: [
          "Every TalentScout career has persistent world conditions. These conditions change talent supply, rival pressure, event pacing, and the market for the entire run.",
          "",
          ...(scoutIdentityBrief
            ? ["YOUR SCOUTING DNA", scoutIdentityBrief, ""]
            : []),
          formatWorldTraitBrief(runManifest.worldTraitIds),
          "",
          `Run fingerprint: ${runManifest.fingerprint.toUpperCase()}`,
        ].join("\n"),
        read: false,
        actionRequired: false,
      },
      openingShock.inboxMessage,
    ],
    // Phase 2 populated values
    finances,
    rivalScouts,
    rivalOrganizationState,
    rivalActivities: [],
    managerProfiles,
    unlockedTools: startingTools,
    managerDirectives: initialDirectives,
  };
  // A scenario must establish its real date before any date-sensitive
  // opening identity or world announcement is authored. The reconciler also
  // supplies deterministic pre-scenario fixture history and current windows.
  const scenarioState = scenario
    ? reconcileScenarioOpeningState(rawGameState, scenario)
    : applyWorldConditionSeasonStart(rawGameState);
  // Opening identities must see the complete Phase 2 cast, economy, world
  // conditions, and (for challenges) canonical scenario date.
  scenarioState.stakeholderProfiles = createStakeholderProfileRegistry(scenarioState);
  scenarioState.careerEraDirectorState = directCareerEra(
    createCareerEraDirectorState(),
    deriveCareerEraContext(
      scenarioState,
      getSeasonLength(scenarioState.fixtures, scenarioState.currentSeason),
    ),
  );
  scenarioState.culturalCalendarState = refreshCulturalCalendarState(scenarioState);
  const tutorialState = useTutorialStore.getState();
  const useOpeningHistory = effectiveConfig.worldSeedSource === "generated";
  const openingMode = resolveCareerOpeningMode({
    requested: effectiveConfig.openingMode,
    specialization: effectiveConfig.specialization,
    hasScenario: Boolean(scenario),
    tutorialCompleted: useOpeningHistory && tutorialState.guidedSessionCompleted,
    tutorialsDismissed: useOpeningHistory && tutorialState.dismissed,
  });
  const openingInput = {
        seed: effectiveConfig.worldSeed,
        scout: scenarioState.scout,
        unsignedYouth: scenarioState.unsignedYouth,
        contacts: scenarioState.contacts,
        youthRecruitmentBriefs: scenarioState.youthRecruitmentBriefs,
        preferredCountry: effectiveConfig.selectedCountries?.[0] ?? "england",
        week: scenarioState.currentWeek,
        season: scenarioState.currentSeason,
  };
  const veteranPrologue = openingMode === "dynamic"
    ? (await import("@/engine/youth/veteranPrologue")).createVeteranPrologueCase({
        ...openingInput,
        persona: {
          specialization: scenarioState.scout.primarySpecialization,
          careerPath: scenarioState.scout.careerPath,
          originId: effectiveConfig.originId,
          flawId: effectiveConfig.flawId,
          doctrineIds: effectiveConfig.doctrineIds,
          nationality: effectiveConfig.nationality,
          startingCountry,
        },
        recentTemplateIds: useOpeningHistory ? readPlayerExperience().recentVeteranPrologueTemplateIds : [],
      })
    : null;
  if (veteranPrologue && useOpeningHistory) {
    recordVeteranPrologueTemplate(veteranPrologue.templateId);
  }
  const openingCase = openingMode === "tutorial"
    ? createOpeningCase(openingInput)
    : veteranPrologue?.openingCase ?? null;
  let finalGameState: GameState = {
    ...scenarioState,
    // Guide choice belongs to this career, independently of another save's tutorial cache.
    guidedSessionRequested: effectiveConfig.specialization === "youth"
      ? shouldStartYouthGuidedHour({ openingMode, guideFirstHour: effectiveConfig.guideFirstHour }) && Boolean(openingCase)
      : !scenario,
    ...(openingCase ? { openingCase } : {}),
    ...(veteranPrologue ? { veteranPrologue } : {}),
  };
  if (openingCase?.playerId) {
    finalGameState = revealGamePortraits(finalGameState, [openingCase.playerId], "opening");
  }
  if (finalGameState.scout.primarySpecialization === "youth") {
    finalGameState = completeOpeningMandatePool(finalGameState);
    const goalkeeperMandate = makeOpeningGoalkeeperMandate(finalGameState);
    if (goalkeeperMandate && finalGameState.finances)
      finalGameState = { ...finalGameState, finances: { ...finalGameState.finances, goalkeeperMandate } };
  } else {
    finalGameState = offerNextMandate(refreshSeniorScoutingCall(finalGameState));
  }

  set({
    comparisonPlayerIds: [],
    gameState: offerSeasonEventDecisions({
      ...finalGameState,
      scout: openReputationJournal(finalGameState.scout, finalGameState.currentSeason, true),
    }),
    isLoaded: true,
    saveRecoveryNotice: null,
    currentScreen: "dashboard",
    selectedPlayerId: openingCase?.playerId ?? null,
    requestedCareerMomentId: null,
    requestedReportId: null,
    playerProfileOrigin: null,
    portfolioReturnView: null,
    selectedScenarioId: null,
    scenarioProgress: null,
    scenarioOutcome: null,
  });

  // Teaching and career variety are separate: the authored case teaches the
  // loop once, while generated veteran prologues never reactivate mentor UI.
  if (shouldStartYouthGuidedHour({
    openingMode,
    guideFirstHour: effectiveConfig.guideFirstHour,
  }) && openingCase) {
    useTutorialStore.getState().startGuidedSession(
      !!effectiveConfig.startingClubId,
      "discoveryHook",
      {
        forceReplay:
          tutorialState.guidedSessionCompleted || tutorialState.dismissed,
        careerId: finalGameState.scout.id,
      },
    );
  } else if (effectiveConfig.specialization !== "youth" && !scenario) {
    useTutorialStore.getState().startGuidedSession(
      !!effectiveConfig.startingClubId,
      "firstWeek",
      { careerId: finalGameState.scout.id },
    );
  } else {
    useTutorialStore.getState().skipGuidedSession();
  }
  if (openingCase) {
    const openingPlayerIds = new Set(openingCase.playerPoolIds);
    const openingPool = Object.values(finalGameState.unsignedYouth)
      .filter((youth) => openingPlayerIds.has(youth.player.id))
      .sort((left, right) =>
        openingCase.playerPoolIds.indexOf(left.player.id)
        - openingCase.playerPoolIds.indexOf(right.player.id)
      )
      .map((youth) => ({
        playerId: youth.player.id,
        name: `${youth.player.firstName} ${youth.player.lastName}`,
        position: youth.player.position,
      }));
    get().startObservationSession(
      veteranPrologue?.activityType ?? "schoolMatch",
      openingPool,
      openingCase.playerId,
      {
        activityInstanceId: veteranPrologue?.activityInstanceId ?? openingCase.id,
        returnScreen: "reportWriter",
        contactId: openingCase.sourceContactId,
      },
    );
  } else {
    // The standard path lands on the dashboard before the guided session starts.
    useTutorialStore.getState().completeMilestone("viewedDashboard");
  }
  const { gameState: startedState, activeSession } = get();
  if (startedState) {
    queueGameplayAutosave(
      snapshotPersistedGameState(startedState, activeSession),
      set,
    );
  }
}
