import { describe, expect, it } from "vitest";
import type {
  AgencyEmployee,
  ClientFieldwork,
  FinancialRecord,
  GameState,
  Observation,
  RegionalKnowledge,
  Scout,
} from "@/engine/core/types";
import { createRNG } from "@/engine/rng";
import {
  applyRegionalPresenceToObservation,
  createRegionalPresenceResolver,
  deriveRegionalPresence,
  deriveTerritorialStrategy,
  getRegionalTravelQuote,
} from "@/engine/world/regionalPresence";
import {
  bookTravel,
  getScoutHomeCountry,
  getTravelPostureEffects,
} from "@/engine/world/travel";
import { processRegionalKnowledgeGrowth } from "@/engine/specializations/regionalKnowledge";
import { assignEmployeeToSatellite } from "@/engine/finance/internationalExpansion";
import { fireEmployee } from "@/engine/finance/agency";
import { resolveEmployeeEvent } from "@/engine/finance/employeeEvents";
import { generateInternationalAssignment } from "@/engine/world/international";
import { createRunManifest } from "@/engine/run";
import { createWorldConditionState } from "@/engine/world/worldConditions";

function knowledge(countryId: string, level: number): RegionalKnowledge {
  return {
    countryId,
    knowledgeLevel: level,
    discoveredLeagues: [],
    culturalInsights: [],
    localContacts: [],
    scoutingEfficiency: 1,
  };
}

function scout(): Scout {
  return {
    id: "scout",
    firstName: "Rae",
    lastName: "Mora",
    age: 39,
    nationality: "English",
    homeCountry: "england",
    attributes: { adaptability: 10, intuition: 12 } as Scout["attributes"],
    skills: {} as Scout["skills"],
    primarySpecialization: "regional",
    specializationLevel: 10,
    specializationXp: 0,
    unlockedPerks: [],
    careerTier: 4,
    careerPath: "independent",
    reputation: 55,
    clubTrust: 0,
    specializationReputation: 40,
    salary: 0,
    savings: 0,
    reportsSubmitted: 0,
    successfulFinds: 0,
    discoveryCredits: [],
    fatigue: 0,
    skillXp: {},
    attributeXp: {},
    npcScoutIds: [],
    countryReputations: {
      england: {
        country: "england",
        familiarity: 50,
        reportsSubmitted: 0,
        successfulFinds: 0,
        contactCount: 0,
      },
      brazil: {
        country: "brazil",
        familiarity: 95,
        reportsSubmitted: 12,
        successfulFinds: 3,
        contactCount: 2,
      },
    },
    boardDirectives: [],
  } as Scout;
}

function employee(id: string, role: AgencyEmployee["role"] = "scout"): AgencyEmployee {
  return {
    id,
    name: id,
    role,
    quality: 14,
    salary: 1_000,
    morale: 80,
    fatigue: 10,
    hiredWeek: 1,
    hiredSeason: 1,
    reportsGenerated: [],
    experience: 0,
    weeklyLog: [],
    regionFocusWeeks: 0,
  };
}

function finances(): FinancialRecord {
  return {
    balance: 50_000,
    transactions: [],
    employees: [employee("local-scout"), employee("analyst", "analyst")],
    satelliteOffices: [
      {
        id: "office-brazil",
        region: "brazil",
        monthlyCost: 1_200,
        qualityBonus: 0.1,
        maxEmployees: 3,
        employeeIds: ["local-scout", "analyst"],
        openedWeek: 1,
        openedSeason: 1,
      },
    ],
  } as unknown as FinancialRecord;
}

function state(overrides: Partial<GameState> = {}): GameState {
  return {
    seed: "regional-presence",
    currentWeek: 8,
    currentSeason: 2,
    scout: scout(),
    countries: ["england", "brazil"],
    territories: {
      england: {
        id: "england",
        name: "England",
        country: "England",
        countryKey: "england",
        leagueIds: ["eng-league"],
        maxScouts: 3,
        assignedScoutIds: [],
      },
      brazil: {
        id: "brazil",
        name: "Brazil",
        country: "Brazil",
        countryKey: "brazil",
        leagueIds: ["bra-league"],
        maxScouts: 3,
        assignedScoutIds: [],
      },
    },
    leagues: {
      "eng-league": { id: "eng-league", country: "England", clubIds: ["eng-club"] },
      "bra-league": { id: "bra-league", country: "Brazil", clubIds: ["bra-club"] },
    },
    clubs: {
      "eng-club": { id: "eng-club", leagueId: "eng-league" },
      "bra-club": { id: "bra-club", leagueId: "bra-league" },
    },
    players: {
      prospect: {
        id: "prospect",
        clubId: "bra-club",
        firstName: "Jo",
        lastName: "Silva",
      },
    },
    fixtures: {
      "eng-fixture": { id: "eng-fixture", leagueId: "eng-league" },
      "bra-fixture": { id: "bra-fixture", leagueId: "bra-league" },
    },
    subRegions: {
      england: { id: "england", name: "London", country: "England", countryKey: "england", familiarity: 0 },
      brazil: { id: "brazil", name: "Sao Paulo", country: "Brazil", countryKey: "brazil", familiarity: 0 },
    },
    unsignedYouth: {},
    youthTournaments: {},
    regionalKnowledge: {
      england: knowledge("england", 25),
      brazil: knowledge("brazil", 65),
    },
    contacts: {
      brazilAgent: {
        id: "brazilAgent",
        name: "Ana Costa",
        type: "agent",
        organization: "Costa Football",
        relationship: 80,
        reliability: 70,
        knownPlayerIds: ["prospect"],
        country: "brazil",
        trustLevel: 75,
      },
    },
    finances: finances(),
    npcScouts: {},
    ...overrides,
  } as unknown as GameState;
}

describe("regional presence invariants", () => {
  it("keeps legacy bookings neutral and persists a posture on every new trip", () => {
    const neutralEffects = {
      observationSignalMultiplier: 1,
      observationUncertaintyMultiplier: 1,
      regionalKnowledgeMultiplier: 1,
      contactQualityMultiplier: 1,
      discoveryMultiplier: 1,
      opportunityMultiplier: 1,
      costMultiplier: 1,
      fatigueMultiplier: 1,
      observationContextSignalBias: {},
      observationContextUncertaintyBias: {},
    };
    expect(getTravelPostureEffects(undefined)).toEqual(neutralEffects);
    expect(getTravelPostureEffects("legacy-posture" as never)).toEqual(neutralEffects);
    expect(bookTravel(scout(), "brazil", 9, 2).travelBooking?.posture)
      .toBe("assignmentFirst");
  });

  it("keeps the permanent home base stable when foreign familiarity overtakes it", () => {
    expect(getScoutHomeCountry(state().scout)).toBe("england");
  });

  it("turns offices, assigned staff, contacts, and knowledge into bounded effects", () => {
    const established = deriveRegionalPresence(state(), "Brazil");
    const remote = deriveRegionalPresence(
      state({
        finances: { ...finances(), satelliteOffices: [] },
        contacts: {},
        regionalKnowledge: {
          england: knowledge("england", 25),
          brazil: knowledge("brazil", 0),
        },
      }),
      "brazil",
    );

    expect(established.generatedWorldEligible).toBe(true);
    expect(established.accessScore).toBeGreaterThan(remote.accessScore);
    expect(established.dimensions.access).toBeGreaterThan(remote.dimensions.access);
    expect(established.dimensions.intelligence).toBeGreaterThan(remote.dimensions.intelligence);
    expect(established.dimensions.relationships).toBeGreaterThan(remote.dimensions.relationships);
    expect(established.dimensions.logistics).toBeGreaterThan(remote.dimensions.logistics);
    expect(established.effects.discoveryMultiplier).toBeGreaterThan(1);
    expect(established.effects.observationConfidenceBonus).toBeGreaterThan(0);
    expect(established.effects.dataConfidenceBonus).toBeGreaterThan(0);
    expect(established.effects.opportunityMultiplier).toBeGreaterThan(1);
    expect(established.effects.travelCostMultiplier).toBeLessThan(1);
    expect(established.effects.travelFatigueMultiplier).toBeLessThan(1);
    expect(established.effects.travelSlotReduction).toBe(1);
    expect(established.effects.passiveKnowledgeGain).toBeGreaterThan(0);
  });

  it("makes protected access and an agency regional commitment change real outcomes", () => {
    const remoteFinances = {
      ...finances(),
      careerPath: "independent" as const,
      employees: [],
      satelliteOffices: [],
    };
    const remoteOverrides = {
      finances: remoteFinances,
      contacts: {},
      regionalKnowledge: {
        england: knowledge("england", 25),
        brazil: knowledge("brazil", 0),
      },
    };
    const remote = deriveRegionalPresence(state(remoteOverrides), "brazil");
    const protectedAccess = deriveRegionalPresence(state({
      ...remoteOverrides,
      accessAgreements: {
        "brazil-channel": {
          id: "brazil-channel",
          grantor: { kind: "contact", id: "academy-director" },
          beneficiary: { kind: "scout", id: "scout" },
          scope: "regionalIntro",
          status: "active",
          exclusive: true,
          confidential: false,
          createdAt: { season: 2, week: 4 },
          countryId: "brazil",
        },
      },
    }), "brazil");
    const regionalCommitment = deriveRegionalPresence(state({
      ...remoteOverrides,
      finances: {
        ...remoteFinances,
        agencyStrategyState: {
          policy: "regionalDepth",
          selectedAt: { season: 2, week: 6 },
          lockedUntil: { season: 2, week: 10 },
          focusRegionId: "brazil",
        },
      },
    }), "brazil");

    expect(protectedAccess.sources.some((source) => source.kind === "accessAgreement")).toBe(true);
    expect(protectedAccess.dimensions.access).toBeGreaterThan(remote.dimensions.access);
    expect(protectedAccess.effects.opportunityMultiplier).toBeGreaterThan(remote.effects.opportunityMultiplier);
    expect(regionalCommitment.sources.some((source) => source.kind === "operatingPolicy")).toBe(true);
    expect(regionalCommitment.dimensions.intelligence).toBeGreaterThan(remote.dimensions.intelligence);
    expect(regionalCommitment.effects.discoveryMultiplier).toBeGreaterThan(remote.effects.discoveryMultiplier);
    expect(regionalCommitment.effects.passiveKnowledgeGain).toBeGreaterThan(remote.effects.passiveKnowledgeGain);
  });

  it("lets specialist staff improve the capability they actually provide", () => {
    const analystRecord = finances();
    analystRecord.employees = [employee("specialist", "analyst")];
    analystRecord.satelliteOffices[0].employeeIds = ["specialist"];
    const administratorRecord = finances();
    administratorRecord.employees = [employee("specialist", "administrator")];
    administratorRecord.satelliteOffices[0].employeeIds = ["specialist"];

    const analystPresence = deriveRegionalPresence(state({ finances: analystRecord }), "brazil");
    const administratorPresence = deriveRegionalPresence(
      state({ finances: administratorRecord }),
      "brazil",
    );

    expect(analystPresence.dimensions.intelligence)
      .toBeGreaterThan(administratorPresence.dimensions.intelligence);
    expect(administratorPresence.dimensions.logistics)
      .toBeGreaterThan(analystPresence.dimensions.logistics);
  });

  it("quotes a staffed route cheaper, shorter, and less fatiguing than base travel", () => {
    const quote = getRegionalTravelQuote(state(), "brazil");

    expect(quote.cost).toBeLessThan(quote.baseCost);
    expect(quote.slots).toBeLessThanOrEqual(quote.baseSlots);
    expect(quote.duration).toBeLessThanOrEqual(quote.baseDuration);
    expect(quote.fatigueMultiplier).toBeLessThan(1);
  });

  it("makes trip postures create real cost, fatigue, and opportunity tradeoffs", () => {
    const assignmentQuote = getRegionalTravelQuote(state(), "brazil", "assignmentFirst");
    const deepDiveQuote = getRegionalTravelQuote(state(), "brazil", "deepDive");
    const blitzQuote = getRegionalTravelQuote(state(), "brazil", "opportunityBlitz");
    const assignmentScout = scout();
    assignmentScout.travelBooking = {
      destinationCountry: "brazil",
      departureWeek: 7,
      returnWeek: 10,
      cost: assignmentQuote.cost,
      isAbroad: true,
      posture: "assignmentFirst",
    };
    const blitzScout = {
      ...assignmentScout,
      travelBooking: {
        ...assignmentScout.travelBooking,
        cost: blitzQuote.cost,
        posture: "opportunityBlitz" as const,
      },
    };
    const assignmentPresence = deriveRegionalPresence(
      state({ scout: assignmentScout }),
      "brazil",
    );
    const blitzPresence = deriveRegionalPresence(state({ scout: blitzScout }), "brazil");

    expect(deepDiveQuote.cost).toBeGreaterThan(assignmentQuote.cost);
    expect(blitzQuote.cost).toBeGreaterThan(deepDiveQuote.cost);
    expect(blitzQuote.fatigueMultiplier).toBeGreaterThan(deepDiveQuote.fatigueMultiplier);
    expect(blitzPresence.effects.discoveryMultiplier)
      .toBeGreaterThan(assignmentPresence.effects.discoveryMultiplier);
    expect(blitzPresence.effects.opportunityMultiplier)
      .toBeGreaterThan(assignmentPresence.effects.opportunityMultiplier);

    const quoteFromControlledTrip = getRegionalTravelQuote(
      state({ scout: assignmentScout }),
      "brazil",
      "deepDive",
    );
    const quoteFromBlitzTrip = getRegionalTravelQuote(
      state({ scout: blitzScout }),
      "brazil",
      "deepDive",
    );
    expect(quoteFromBlitzTrip.fatigueMultiplier)
      .toBeCloseTo(quoteFromControlledTrip.fatigueMultiplier, 8);
  });

  it("turns a seeded regional transport shock into real quote and explanation changes", () => {
    let conditioned: GameState | undefined;
    for (let index = 0; index < 500 && !conditioned; index += 1) {
      const runManifest = createRunManifest({
        rootSeed: `transport-condition-${index}`,
        specialization: "regional",
        difficulty: "normal",
        selectedCountries: ["england", "brazil"],
        worldTraitIds: [],
      });
      const worldConditionState = createWorldConditionState(
        runManifest,
        ["england", "brazil"],
        2,
      );
      if (worldConditionState.active.some((condition) =>
        condition.definitionId === "transport-disruption"
        && condition.countryId === "brazil"
      )) {
        conditioned = state({ runManifest, worldConditionState });
      }
    }
    expect(conditioned).toBeDefined();

    const baseline = getRegionalTravelQuote(
      state({ worldConditionState: undefined }),
      "brazil",
    );
    const shocked = getRegionalTravelQuote(conditioned!, "brazil");
    const presence = deriveRegionalPresence(conditioned!, "brazil");

    expect(shocked.cost).toBeGreaterThan(baseline.cost);
    expect(shocked.duration).toBeGreaterThanOrEqual(baseline.duration + 1);
    expect(shocked.fatigueMultiplier).toBeGreaterThan(baseline.fatigueMultiplier);
    expect(presence.worldConditionNames).toContain("Transport Disruption");
    expect(presence.summary).toContain("Seasonal context");
  });

  it("turns regional opportunity coverage into a materially different assignment mix", () => {
    const rng = createRNG("presence-opportunity-mix");
    const counts = { brazil: 0, spain: 0 };
    const assignmentScout = scout();
    assignmentScout.countryReputations.brazil.familiarity = 50;

    for (let index = 0; index < 400; index++) {
      const assignment = generateInternationalAssignment(
        rng,
        assignmentScout,
        ["brazil", "spain"],
        9,
        undefined,
        new Map([
          ["brazil", 1.45],
          ["spain", 0.75],
        ]),
      );
      if (assignment?.country === "brazil" || assignment?.country === "spain") {
        counts[assignment.country] += 1;
      }
    }

    expect(counts.brazil).toBeGreaterThan(counts.spain);
    expect(counts.brazil + counts.spain).toBe(400);
  });

  it("applies regional confidence once and records the player-facing cause", () => {
    const observation: Observation = {
      id: "observation",
      playerId: "prospect",
      scoutId: "scout",
      week: 8,
      season: 2,
      context: "liveMatch",
      attributeReadings: [{
        attribute: "passing",
        perceivedValue: 13,
        confidence: 0.5,
        observationCount: 1,
        rangeLow: 10,
        rangeHigh: 16,
      }],
      notes: [],
      flaggedMoments: [],
    };

    const applied = applyRegionalPresenceToObservation(state(), observation);
    const replayed = applyRegionalPresenceToObservation(state(), applied);

    expect(applied.attributeReadings[0].confidence).toBeGreaterThan(0.5);
    expect(applied.attributeReadings[0].perceivedValue).toBe(observation.attributeReadings[0].perceivedValue);
    const changedTruth = state();
    changedTruth.players.prospect = {
      ...changedTruth.players.prospect,
      attributes: { ...changedTruth.players.prospect.attributes, passing: 1 },
    };
    expect(applyRegionalPresenceToObservation(changedTruth, observation).attributeReadings)
      .toEqual(applied.attributeReadings);
    const edgeReadings = [[1, 1, 2], [11, 10, 12], [20, 19, 20]];
    for (const [value, low, high] of edgeReadings) {
      const bounded = {
        ...observation,
        attributeReadings: [{ ...observation.attributeReadings[0], perceivedValue: value,
          rangeLow: low, rangeHigh: high, confidence: 0.98 }],
      };
      const [reading] = applyRegionalPresenceToObservation(state(), bounded).attributeReadings;
      expect(reading.confidence).toBeLessThan(1);
      expect(reading.rangeLow).toBeGreaterThanOrEqual(low);
      expect(reading.rangeHigh).toBeLessThanOrEqual(high);
      expect(reading.rangeLow).toBeLessThan(reading.rangeHigh!);
    }
    expect(applied.regionalContext).toMatchObject({ countryId: "brazil" });
    expect(applied.notes.join(" ")).toContain("Regional context");
    expect(replayed).toEqual(applied);
  });

  it("reuses canonical country presence without changing observation output", () => {
    const sourceState = state();
    const observation: Observation = {
      id: "cached-live-observation",
      playerId: "prospect",
      scoutId: "scout",
      week: 8,
      season: 2,
      context: "liveMatch",
      attributeReadings: [{
        attribute: "passing",
        perceivedValue: 13,
        confidence: 0.5,
        observationCount: 1,
        rangeLow: 10,
        rangeHigh: 16,
      }],
      notes: [],
      flaggedMoments: [],
    };
    const videoObservation: Observation = {
      ...observation,
      id: "cached-video-observation",
      context: "videoAnalysis",
    };
    const resolvePresence = createRegionalPresenceResolver(sourceState);

    expect(resolvePresence("Brazil")).toBe(resolvePresence("brazil"));
    expect([
      applyRegionalPresenceToObservation(
        sourceState,
        observation,
        resolvePresence,
      ),
      applyRegionalPresenceToObservation(
        sourceState,
        videoObservation,
        resolvePresence,
      ),
    ]).toEqual([
      applyRegionalPresenceToObservation(sourceState, observation),
      applyRegionalPresenceToObservation(sourceState, videoObservation),
    ]);
  });

  it("lets maintained infrastructure grow knowledge while the player is elsewhere", () => {
    const before = state();
    const result = processRegionalKnowledgeGrowth(before, createRNG("presence-growth"));

    expect(result.regionalKnowledge.brazil.knowledgeLevel).toBeGreaterThan(65);
  });

  it("reduces visible presence effects when a shallow neglected region goes stale", () => {
    const beforeState = state({
      contacts: {},
      finances: { ...finances(), satelliteOffices: [], employees: [] },
      regionalKnowledge: {
        england: knowledge("england", 25),
        brazil: {
          ...knowledge("brazil", 14),
          maintenanceState: {
            lastProcessedSeason: 2,
            lastProcessedWeek: 7,
            neglectedWeeks: 3,
          },
        },
      },
    });

    const before = deriveRegionalPresence(beforeState, "brazil");
    const tick = processRegionalKnowledgeGrowth(beforeState, createRNG("presence-stale"));
    const after = deriveRegionalPresence(
      { ...beforeState, regionalKnowledge: tick.regionalKnowledge },
      "brazil",
    );

    expect(tick.regionalKnowledge.brazil.knowledgeLevel).toBe(13.2);
    expect(after.dimensions.intelligence).toBeLessThan(before.dimensions.intelligence);
    expect(after.dimensions.logistics).toBeLessThanOrEqual(before.dimensions.logistics);
    expect(after.effects.observationConfidenceBonus).toBeLessThan(before.effects.observationConfidenceBonus);
    expect(after.sources.find((source) => source.kind === "regionalKnowledge")?.score)
      .toBeLessThan(before.sources.find((source) => source.kind === "regionalKnowledge")?.score ?? 0);
  });

  it("keeps an employee assigned to at most one satellite office", () => {
    const record = finances();
    record.satelliteOffices.push({
      id: "office-england",
      region: "england",
      monthlyCost: 1_200,
      qualityBonus: 0.1,
      maxEmployees: 3,
      employeeIds: [],
      openedWeek: 2,
      openedSeason: 1,
    });

    const reassigned = assignEmployeeToSatellite(record, "local-scout", "office-england");
    const memberships = reassigned.satelliteOffices.filter(
      (office) => office.employeeIds.includes("local-scout"),
    );

    expect(memberships.map((office) => office.id)).toEqual(["office-england"]);
  });

  it("removes fired employees from regional office coverage", () => {
    const fired = fireEmployee(finances(), "local-scout", 8, 2);

    expect(fired.employees.some((candidate) => candidate.id === "local-scout")).toBe(false);
    expect(
      fired.satelliteOffices.some((office) => office.employeeIds.includes("local-scout")),
    ).toBe(false);
  });

  it("releases an unfinished booking when staff leave, preserving their completed evidence", () => {
    const record = finances();
    const delegated = { week: 8, season: 2 };
    const booked = { id: "visit", employeeId: "local-scout", status: "active", delegated,
      visit: { ...delegated, status: "assigned", employeeId: "local-scout", day: 4 } } as ClientFieldwork;
    const attended = { ...booked, id: "attended", visit: { ...booked.visit!, status: "attended" as const },
      staffNote: { employeeName: "local-scout", employeeId: "local-scout", date: delegated, readings: ["Tracked the runner."] } };
    record.clientFieldwork = [booked, attended];
    record.pendingEmployeeEvents = [{ id: "poach", type: "poaching", employeeId: "local-scout", description: "",
      deadline: 9, deadlineSeason: 2, options: [{ label: "Let them go", moraleChange: 0, effect: "acceptPoach" }] }];
    const after = resolveEmployeeEvent(record, "poach", 0, 8, 2);
    expect(after.formerEmployees).toMatchObject([{ id: "local-scout", reason: "poached", ended: delegated }]);
    expect(after.satelliteOffices[0].employeeIds).toEqual(["analyst"]);
    expect(after.clientFieldwork?.[0]).toMatchObject({ employeeId: undefined, visit: { status: "open", employeeId: undefined } });
    expect(after.clientFieldwork?.[1]).toBe(attended);
    expect(after.balance).toBe(record.balance);
    expect(fireEmployee(after, "local-scout", 8, 2)).toBe(after);
  });

  it("does not create presence effects for a ghost country", () => {
    const ghost = deriveRegionalPresence(state(), "spain");
    expect(ghost.generatedWorldEligible).toBe(false);
    expect(ghost.accessScore).toBe(0);
    expect(ghost.dimensions).toEqual({
      access: 0,
      intelligence: 0,
      relationships: 0,
      logistics: 0,
    });
    expect(ghost.effects.discoveryMultiplier).toBe(0);
    expect(ghost.effects.opportunityMultiplier).toBe(0);
  });

  it("ages dated local intelligence without penalizing undated legacy saves", () => {
    const remoteFinances = { ...finances(), employees: [], satelliteOffices: [] };
    const baseContact = state().contacts.brazilAgent;
    const legacy = deriveRegionalPresence(state({
      finances: remoteFinances,
      contacts: { brazilAgent: baseContact },
    }), "brazil");
    const fresh = deriveRegionalPresence(state({
      finances: remoteFinances,
      contacts: {
        brazilAgent: {
          ...baseContact,
          lastInteractionAt: { season: 2, week: 7 },
        },
      },
    }), "brazil");
    const stale = deriveRegionalPresence(state({
      finances: remoteFinances,
      contacts: {
        brazilAgent: {
          ...baseContact,
          lastInteractionAt: { season: 1, week: 25 },
        },
      },
    }), "brazil");

    expect(legacy.territorialContext.intel).toMatchObject({ freshness: "unknown" });
    expect(fresh.territorialContext.intel).toMatchObject({ freshness: "live", ageWeeks: 1 });
    expect(stale.territorialContext.intel.freshness).toBe("stale");
    expect(stale.effects.observationConfidenceBonus)
      .toBeLessThan(fresh.effects.observationConfidenceBonus);
  });

  it("derives calendar and rules pressure from the active football world", () => {
    const contextual = deriveRegionalPresence(state({
      fixtures: {
        "bra-fixture": {
          id: "bra-fixture",
          leagueId: "bra-league",
          homeClubId: "bra-club",
          awayClubId: "eng-club",
          week: 8,
          season: 2,
          played: false,
        },
      },
      youthTournaments: {
        showcase: {
          id: "showcase",
          name: "Brazil Youth Showcase",
          country: "Brazil",
          countryKey: "brazil",
          category: "named",
          prestige: "national",
          startWeek: 8,
          endWeek: 10,
          season: 2,
          discovered: true,
          attended: false,
          poolSizeMultiplier: 1,
          observationBonus: 1,
          extraAttributes: 0,
        },
      },
      seasonEvents: [{
        id: "youth-cup",
        type: "youthCup",
        name: "Youth Cup",
        startWeek: 7,
        endWeek: 9,
        description: "Live youth competition",
      }, {
        id: "deadline",
        type: "transferDeadlineDrama",
        name: "Transfer Deadline",
        startWeek: 8,
        endWeek: 8,
        description: "Registration decisions are time-sensitive",
      }],
    }), "brazil");

    expect(contextual.territorialContext.calendar).toMatchObject({
      intensity: "crowded",
      visibleFixtureWindows: 1,
      visibleTournamentWindows: 1,
    });
    expect(contextual.territorialContext.rules).toMatchObject({
      climate: "uncertain",
      signals: expect.arrayContaining(["Deadline pressure"]),
    });
  });

  it("turns visible rival watchers into territorial market pressure", () => {
    const contestedState = state({
      rivalScouts: {
        watcher: {
          id: "watcher",
          name: "Marina Vale",
          quality: 5,
          specialization: "youth",
          clubId: "eng-club",
          targetPlayerIds: ["prospect"],
          currentTarget: "prospect",
          competingForPlayers: ["prospect"],
          scoutingProgress: { prospect: 5 },
          reputation: 75,
          personality: "aggressive",
          isNemesis: false,
          aggressiveness: 1,
          budgetTier: "high",
          winsAgainstPlayer: 0,
          lossesToPlayer: 0,
        },
      },
    });
    const open = deriveRegionalPresence(state({ rivalScouts: {} }), "brazil");
    const contested = deriveRegionalPresence(contestedState, "brazil");

    expect(contested.territorialContext.rivalMarket.watcherCount).toBe(1);
    expect(["contested", "closing"]).toContain(
      contested.territorialContext.rivalMarket.pressureBand,
    );
    expect(contested.effects.opportunityMultiplier).toBeLessThan(open.effects.opportunityMultiplier);
  });

  it("makes deep specialization and supported breadth carry different tradeoffs", () => {
    const specialistState = state({
      finances: { ...finances(), employees: [], satelliteOffices: [] },
      contacts: {},
      regionalKnowledge: {
        england: knowledge("england", 90),
        brazil: knowledge("brazil", 0),
      },
    });
    const specialist = deriveTerritorialStrategy(specialistState);
    const network = deriveTerritorialStrategy(state());

    expect(specialist.posture).toBe("specialist");
    expect(network.posture).toBe("network");
    expect(specialist.depthScore).toBeGreaterThan(specialist.breadthScore / 2);
    expect(specialist.tradeoffs.join(" ")).toContain("remote access");
    expect(network.tradeoffs.join(" ")).toContain("stale-intelligence risk");
  });
});
