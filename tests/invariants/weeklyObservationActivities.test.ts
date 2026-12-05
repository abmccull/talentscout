import { createPlacementSupportCommitment } from "@/engine/youth/placementSupport";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Activity, GameState, Observation, TournamentEvent } from "@/engine/core/types";
import type { WeeklySimulationDiagnosticValue } from "@/engine/core/weeklySimulationTelemetry";
import { addActivity, createWeekSchedule, processCompletedWeek } from "@/engine/core/calendar";
import { createRNG } from "@/engine/rng";
import {
  createObservationEvidenceIndex,
  getPlayerObservationEvidence,
  upsertObservationEvidence,
} from "@/engine/scout/perception";
import { applyWeeklyStrategyAndInteractiveModifiers, createWeeklyChoiceModifiers } from "@/stores/actions/weeklyActivityModifiers";
import { createWeeklyStrategyState } from "@/engine/core/weeklyStrategy";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { processWeeklyObservationActivities, type WeeklyObservationActivitiesInput } from "@/stores/actions/weeklyObservationActivities";
import { processWeeklyPlacementResolution } from "@/stores/actions/weeklyPlacementResolution";
import { processWeeklyProfessionalObservationActivities } from "@/stores/actions/weeklyProfessionalObservationActivities";
import { resolveScoutEffectiveCountry } from "@/stores/actions/weeklySimulationSupport";
import { createConsequenceEngineState } from "@/engine/consequences";
import { buildProfessionalCaseOpportunityLockMetadata } from "@/engine/youth/professionalCaseOpportunities";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));
vi.mock("@/lib/saveProvider", () => ({
  persistGameState: async () => undefined,
}));

vi.mock("@/lib/db", () => ({
  AUTOSAVE_SLOT: 0,
  migrateSaveState: (state: unknown) => state,
  db: {
    mods: { toArray: async () => [] },
    leaderboard: { put: async () => undefined, clear: async () => undefined },
  },
}));

beforeEach(() => {
  vi.resetModules();
});

async function createObservationState(seed: string): Promise<GameState> {
  const { useGameStore } = await import("@/stores/gameStore");
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Observation",
    scoutLastName: "Invariant",
    scoutAge: 24,
    specialization: "youth",
    difficulty: "normal",
    worldSeed: seed,
    selectedCountries: ["england"],
    startingCountry: "england",
    nationality: "English",
    skillAllocations: {
      technicalEye: 2,
      psychologicalRead: 2,
      playerJudgment: 2,
      potentialAssessment: 2,
    },
    originId: "academy-apprentice",
    flawId: "fragile-network",
    doctrineIds: ["evidence-first"],
  });
  return useGameStore.getState().gameState!;
}

function scheduleSchoolMatch(state: GameState): GameState {
  const activity: Activity = {
    type: "schoolMatch",
    slots: 1,
    description: "Observe a local school match",
  };
  return {
    ...state,
    schedule: addActivity(
      createWeekSchedule(state.currentWeek, state.currentSeason),
      activity,
      0,
    ),
  };
}

function scheduleFollowUpSession(state: GameState, targetId: string): GameState {
  const activity: Activity = {
    type: "followUpSession",
    slots: 1,
    targetId,
    description: "Follow up on a priority youth case",
  };
  return {
    ...state,
    schedule: addActivity(
      createWeekSchedule(state.currentWeek, state.currentSeason),
      activity,
      0,
    ),
  };
}

function scheduleVideoAnalysis(state: GameState): GameState {
  const initialSchedule = createWeekSchedule(state.currentWeek, state.currentSeason);
  const schoolVideo: Activity = {
    type: "watchVideo",
    slots: 1,
    targetId: "video-school",
    description: "Review school match footage",
  };
  const grassrootsVideo: Activity = {
    type: "watchVideo",
    slots: 1,
    targetId: "video-grassroots",
    description: "Review grassroots highlights",
  };
  return {
    ...state,
    schedule: addActivity(
      addActivity(initialSchedule, schoolVideo, 0),
      grassrootsVideo,
      1,
    ),
  };
}

function resolveObservationWeek(state: GameState, overrides: Partial<WeeklyObservationActivitiesInput> = {}) {
  const weekResult = processCompletedWeek(
    state.schedule,
    state.scout,
    createRNG(`${state.seed}-week-${state.currentWeek}-${state.currentSeason}`),
  );
  return processWeeklyObservationActivities({
    gameState: state,
    state,
    weekResult,
    qualityByType: new Map(),
    completedInteractiveIds: new Set(),
    completedLiveActivityTypes: new Set(),
    discoveryModifiers: new Map(),
    profileModifiers: new Map(),
    anomalyModifiers: new Map(),
    relationshipModifiers: new Map(),
    reportQualityModifiers: new Map(),
    focusDepthByType: new Map(),
    focusedPlayersByType: new Map(),
    weekSimulation: null,
    ...overrides,
  });
}

function resolveProfessionalVideoWeek(
  state: GameState,
  options: {
    noteDiagnostic?: (
      key: string,
      value: WeeklySimulationDiagnosticValue | undefined,
    ) => void;
  } = {},
) {
  const weekResult = processCompletedWeek(
    state.schedule,
    state.scout,
    createRNG(`${state.seed}-week-${state.currentWeek}-${state.currentSeason}`),
  );
  const observations = { ...state.observations };
  const observationEvidenceIndex = createObservationEvidenceIndex(
    Object.values(observations),
  );
  const playerEvidence = (playerId: string): Observation[] =>
    getPlayerObservationEvidence(observationEvidenceIndex, playerId);
  const recordObservation = (observation: Observation): void => {
    observations[observation.id] = observation;
    upsertObservationEvidence(observationEvidenceIndex, observation);
  };
  const focusedYouth = Object.values(state.unsignedYouth).find(
    (youth) => !youth.placed && !youth.retired,
  );
  const focusTargetId = focusedYouth?.player.id;

  const result = processWeeklyProfessionalObservationActivities({
    sourceState: state,
    state,
    weekResult,
    qualityByType: new Map(),
    scout: state.scout,
    effectiveScoutCountry: resolveScoutEffectiveCountry(
      state.scout,
      state.regionalKnowledge,
      state.currentWeek,
    ),
    rng: createRNG(`${state.seed}-actobs-${state.currentWeek}-${state.currentSeason}`),
    discoveries: state.discoveryRecords ?? [],
    messages: [],
    playersDiscovered: 0,
    observationsGenerated: 0,
    allPlayers: Object.values(state.players),
    extraAttributesPerSession: 0,
    playerEvidence,
    recordObservation,
    observedPlayerIds: new Set(Object.values(observations).map((observation) => observation.playerId)),
    adjustedRange: (minimum, maximum, modifier) => [
      Math.max(1, minimum + modifier),
      Math.max(1, maximum + modifier),
    ],
    discoveryModifier: () => 0,
    relationshipModifier: () => 0,
    reportQualityModifier: () => 0,
    focusDepth: (activityType) => (
      activityType === "watchVideo" && focusTargetId ? 2 : 0
    ),
    focusPlayers: (activityType) => (
      activityType === "watchVideo" && focusTargetId ? [focusTargetId] : []
    ),
    prioritizeYouth: (pool, activityType) => {
      if (activityType !== "watchVideo" || !focusTargetId) return pool;
      const focused = pool.filter((youth) => youth.player.id === focusTargetId);
      const rest = pool.filter((youth) => youth.player.id !== focusTargetId);
      return [...focused, ...rest];
    },
    prioritizePlayers: (pool) => pool,
    tierLabels: {
      poor: "Poor",
      average: "Average",
      good: "Good",
      excellent: "Excellent",
      exceptional: "Exceptional",
    },
    noteDiagnostic: options.noteDiagnostic,
  });

  return {
    ...result,
    observations,
  };
}

describe("weekly observation transaction", () => {
  it("keeps a signed player's family review on their dossier and settles the promised visit once", async () => {
    const state = await createObservationState("signed-family-review");
    const player = Object.values(state.players).find(p => state.clubs[p.clubId])!;
    state.alumniRecords = [{ id: "alumnus", playerId: player.id, placedClubId: player.clubId,
      currentClubId: player.clubId, placedSeason: state.currentSeason, placedWeek: state.currentWeek,
      milestones: [], careerSnapshots: [], careerUpdates: [], currentStatus: "academy", seasonStats: [], becameContact: false }];
    const acceptedAt = { season: state.currentSeason, week: state.currentWeek };
    state.placementReports = { pitch: { id: "pitch", scoutId: state.scout.id, targetClubId: player.clubId, unsignedYouthId: "former-youth",
      conviction: "recommend", qualityScore: 60, ...acceptedAt, clubResponse: "accepted", supportCondition: "familySupport",
      supportCommitment: createPlacementSupportCommitment("familySupport", player.id, acceptedAt, 38, []) } };
    const scheduled = { ...state, schedule: addActivity(createWeekSchedule(state.currentWeek, state.currentSeason),
      { type: "parentCoachMeeting", targetId: player.id, slots: 1, description: "Visit the family" }, 0) };
    const weekResult = processCompletedWeek(scheduled.schedule, state.scout, createRNG("support"));
    expect(processWeeklyPlacementResolution({ sourceState: scheduled, state: scheduled, weekResult })
      .placementReports.pitch.supportCommitment?.status).toBe("open");
    const result = resolveObservationWeek(scheduled);
    const reviewed = processWeeklyPlacementResolution({ sourceState: scheduled, state: result.state, weekResult });
    const promise = reviewed.placementReports.pitch.supportCommitment!;
    expect(promise.status).toBe("fulfilled");
    const evidence = reviewed.observations[promise.evidenceId!];
    expect(evidence).toMatchObject({ playerId: player.id, context: "parentCoachMeeting", attributeReadings: [] });
    expect(evidence.notes[0]).toContain("Reported testimony");
    expect(reviewed.scout.reputationJournal?.entries.filter(entry => entry.id === "placement-support:pitch:fulfilled")).toHaveLength(1);
    expect(reviewed.unsignedYouth).toEqual(state.unsignedYouth);
    const replay = processWeeklyPlacementResolution({ sourceState: scheduled, state: JSON.parse(JSON.stringify(reviewed)), weekResult });
    expect(replay.scout.reputation).toBe(reviewed.scout.reputation);
    expect(replay.contacts).toEqual(reviewed.contacts);
  }, 30_000);
  it("files a background follow-up for the signed player selected in Planner, once", async () => {
    const state = await createObservationState("signed-planner-follow-up");
    const player = Object.values(state.players).find(candidate => state.clubs[candidate.clubId])!;
    const scheduled = scheduleFollowUpSession(state, player.id);
    const key = getInteractiveActivityCompletionKey(scheduled.schedule.activities[0]!, 0);
    const result = resolveObservationWeek(scheduled);
    const readings = Object.values(result.state.observations).filter(observation => observation.activityInstanceId === key);
    expect(readings).toHaveLength(1);
    expect(readings[0]).toMatchObject({ playerId: player.id, context: "followUpSession" });
    expect(readings[0].attributeReadings.length).toBeGreaterThan(0);
    const alreadyWatched = resolveObservationWeek(scheduled, { completedInteractiveIds: new Set([key]) });
    expect(alreadyWatched.observationsGenerated).toBe(0);
  }, 30_000);

  it("settles previewed tournaments and co-scheduled showcases once, including weekly discoveries and scout signals", async () => {
    const initial = await createObservationState("previewed-venue-settlement");
    const tournament: TournamentEvent = {
      id: "county-cup", name: "County Cup", country: "england", category: "international", prestige: "national",
      startWeek: initial.currentWeek, endWeek: initial.currentWeek + 2, season: initial.currentSeason,
      discovered: true, attended: false, poolSizeMultiplier: 1, observationBonus: 2, extraAttributes: 1,
      travelCost: 80,
    };
    const showcase: TournamentEvent = {
      ...tournament, id: "showcase", name: "Local Showcase", category: "agencyShowcase",
      travelCost: 0, organizationCost: 150,
    };
    const upcoming = Array.from({ length: 200 }, (_, index) => ({
      ...tournament, id: "upcoming-" + index, category: "named" as const, discovered: false,
    }));
    const schedule = addActivity(addActivity(createWeekSchedule(initial.currentWeek, initial.currentSeason),
      { type: "grassrootsTournament", slots: 2, description: "Watch the cup", targetId: tournament.id }, 0),
      { type: "agencyShowcase", slots: 1, description: "Host the showcase", targetId: showcase.id }, 2);
    const state: GameState = {
      ...initial, schedule, youthTournaments: Object.fromEntries([tournament, showcase, ...upcoming].map((t) => [t.id, t])),
      scout: { ...initial.scout, unlockedPerks: [...(initial.scout.unlockedPerks ?? []), "youth_wonderkid_radar"] },
      unlockedTools: ["youthDatabase"],
    };
    const { useGameStore } = await import("@/stores/gameStore");
    useGameStore.setState({ gameState: state });
    useGameStore.getState().startWeekSimulation();
    const sim = useGameStore.getState().weekSimulation!;
    expect(sim.youthVenueResults?.totalObservations).toBeGreaterThan(0);
    const first = Object.values(sim.youthVenueResults!.newObservations)[0];
    const record = Object.values(state.unsignedYouth).find((y) => y.player.id === first.playerId)!;
    state.unsignedYouth = { ...state.unsignedYouth, [record.id]: { ...record, player: {
      ...record.player, age: 16, personalityTraits: ["leader", "flair"], personalityRevealed: ["leader"],
    } } };
    first.revealedPersonalityTrait = "flair";
    first.abilityReading = { perceivedCA: 2, caConfidence: 0.6, perceivedPALow: 3, perceivedPAHigh: 5, paConfidence: 0.6 };
    const controls = { weekSimulation: sim };
    const result = resolveObservationWeek(state, controls);
    const fees = result.state.finances!.transactions.slice(state.finances!.transactions.length);
    expect(fees.filter((fee) => fee.description.includes("County Cup"))).toHaveLength(1);
    expect(fees.filter((fee) => fee.description.includes("Local Showcase")).map((fee) => fee.amount)).toEqual([-150]);
    expect(result.state.youthTournaments![tournament.id].attended).toBe(true);
    expect(result.state.youthTournaments![showcase.id].attended).toBe(true);
    expect(result.state.inbox.some((message) => message.title.startsWith("Tournament Discovered:"))).toBe(true);
    expect(result.state.inbox.some((message) => message.title.startsWith("Local Showcase"))).toBe(true);
    expect(result.state.inbox.some((message) => message.title.startsWith("High-Upside Signal:"))).toBe(true);
    expect(result.state.gutFeelings.length).toBeGreaterThan(state.gutFeelings.length);
    expect(result.state.observations[first.id]).toBeDefined();
    expect(result.state.unsignedYouth[record.id].player.age).toBe(16);
    expect(result.state.unsignedYouth[record.id].player.personalityRevealed).toEqual(["leader", "flair"]);
    expect(result.state.finances!.balance).toBe(state.finances!.balance + fees.reduce((sum, fee) => sum + fee.amount, 0));
    const replay = resolveObservationWeek(result.state, controls);
    expect(replay.state.finances!.balance).toBe(result.state.finances!.balance);
    expect(replay.state.unsignedYouth[record.id].player.personalityRevealed).toEqual(["leader", "flair"]);
  }, 30_000);

  it("applies discovery decisions to their preview day and only commits preview effects for accepted evidence", async () => {
    const initial = await createObservationState("youth-venue-choice-authority");
    const state: GameState = { ...initial, unlockedTools: ["youthDatabase"],
      schedule: addActivity(createWeekSchedule(initial.currentWeek, initial.currentSeason),
        { type: "grassrootsTournament", slots: 1, description: "Scout the open trials" }, 0),
    };
    const { useGameStore } = await import("@/stores/gameStore");
    useGameStore.setState({ gameState: state });
    useGameStore.getState().startWeekSimulation();
    const sim = useGameStore.getState().weekSimulation!;
    const preview = Object.values(sim.youthVenueResults!.newObservations);
    expect(preview.length).toBeGreaterThan(0);
    state.weeklyStrategy = { ...createWeeklyStrategyState(state.currentWeek, state.currentSeason), intentId: "discoveryBreadth" };
    sim.dayResults[0].interaction!.selectedOptionId = "scan";
    const context = { gameState: state, weekSimulation: sim };
    const choices = createWeeklyChoiceModifiers(context);
    applyWeeklyStrategyAndInteractiveModifiers(context, choices);
    expect(choices.venueDays.get(0)?.discovery).toBe(1);
    const broad = resolveObservationWeek(state, { weekSimulation: sim, venueDays: choices.venueDays });
    expect(broad.observationsGenerated).toBeGreaterThan(preview.length);
    const key = getInteractiveActivityCompletionKey(state.schedule.activities[0]!, 0);
    const completed = resolveObservationWeek(state, { weekSimulation: sim, completedInteractiveIds: new Set([key]) });
    expect(completed.observationsGenerated).toBe(0);
    expect(completed.playersDiscovered).toBe(0);
    expect(completed.state.unsignedYouth).toEqual(state.unsignedYouth);
  }, 30_000);

  it.each(["academyVisit", "youthTournament"] as const)("keeps live %s evidence authoritative and persists the other scheduled visit", async (type) => {
    const initial = await createObservationState("professional-venue-settlement");
    const activity: Activity = { type, slots: 1, description: "Watch a prospect" };
    const schedule = addActivity(addActivity(createWeekSchedule(initial.currentWeek, initial.currentSeason), activity, 0), activity, 3);
    const state = { ...initial, schedule, unsignedYouth: Object.fromEntries(Object.entries(initial.unsignedYouth)
      .map(([id, youth]) => [id, { ...youth, buzzLevel: 40, visibility: 20 }])) };
    const liveKey = getInteractiveActivityCompletionKey(schedule.activities[0]!, 0);
    const otherKey = getInteractiveActivityCompletionKey(schedule.activities[3]!, 3);
    const result = resolveObservationWeek(state, { completedInteractiveIds: new Set([liveKey]) });
    const generated = Object.values(result.state.observations).filter((obs) => !state.observations[obs.id]);
    expect(generated.length).toBeGreaterThan(0);
    expect(generated.every((obs) => obs.activityInstanceId === otherKey)).toBe(true);
    for (const observation of generated) {
      const youth = Object.values(result.state.unsignedYouth).find((item) => item.player.id === observation.playerId)!;
      expect(youth.buzzLevel).toBeGreaterThan(40);
      expect(youth.visibility).toBeGreaterThan(20);
      expect(youth.discoveredBy).toContain(state.scout.id);
    }
  }, 30_000);

  it("keeps a live film review as the sole observation after fast-forward commits the week", async () => {
    const initial = await createObservationState("live-film-through-store");
    const player = Object.values(initial.players)[0];
    const activity: Activity = { type: "watchVideo", slots: 1, targetId: player.id, description: "Review match film" };
    const schedule = addActivity(createWeekSchedule(initial.currentWeek, initial.currentSeason), activity, 0);
    const { useGameStore } = await import("@/stores/gameStore");
    // This fixture supplies a new calendar in place of the already-open first visit.
    useGameStore.setState({ gameState: { ...initial, schedule, activeObservationSession: null }, activeSession: null });
    useGameStore.getState().startWeekSimulation();
    const key = getInteractiveActivityCompletionKey(schedule.activities[0]!, 0);
    useGameStore.getState().startObservationSession("watchVideo", [{
      playerId: player.id, name: [player.firstName, player.lastName].join(" "), position: player.position,
    }], player.id, { activityInstanceId: key, returnScreen: "weekSimulation" });
    expect(useGameStore.getState().activeSession?.activityInstanceId).toBe(key);
    useGameStore.getState().beginSession();
    const phases = useGameStore.getState().activeSession!.phases;
    for (const phase of phases) {
      const point = phase.dataPoints?.find((entry) => entry.playerId === player.id);
      if (point) useGameStore.getState().selectDataPoint(point.id);
      useGameStore.getState().advanceSessionPhase();
    }
    useGameStore.getState().endObservationSession();
    const live = useGameStore.getState().gameState!;
    expect(live.completedInteractiveSessions).toContain(key);
    const film = Object.values(live.observations).filter((obs) => obs.activityInstanceId === key);
    expect(film).toHaveLength(1);
    await useGameStore.getState().fastForwardWeek();
    const advanced = useGameStore.getState().gameState!;
    expect(advanced.currentWeek).toBe(initial.currentWeek + 1);
    expect(Object.values(advanced.observations).filter((obs) => !live.observations[obs.id])).toEqual([]);
    expect(advanced.observations[film[0].id]).toEqual(film[0]);
  }, 60_000);

  it.each(["watchVideo", "oppositionAnalysis", "agentShowcase", "deepVideoAnalysis"] as const)(
    "settles precisely the unplayed %s day and preserves its other outputs", async (type) => {
      const initial = await createObservationState("indirect-weekly-ownership");
      const target = Object.values(initial.players)[0];
      const activity: Activity = { type, slots: 1, description: "Review evidence", targetId: target.id };
      const schedule = addActivity(addActivity(createWeekSchedule(initial.currentWeek, initial.currentSeason), activity, 0), activity, 3);
      const state = { ...initial, schedule };
      const observed = getInteractiveActivityCompletionKey(schedule.activities[0]!, 0);
      const unobserved = getInteractiveActivityCompletionKey(schedule.activities[3]!, 3);
      const mixed = resolveObservationWeek(state, { completedInteractiveIds: new Set([observed]) });
      const generated = Object.values(mixed.state.observations).filter((obs) => !state.observations[obs.id]);
      expect(generated.length).toBeGreaterThan(0);
      expect(generated.every((obs) => obs.activityInstanceId === unobserved)).toBe(true);
      const allLive = resolveObservationWeek(state, { completedInteractiveIds: new Set([observed, unobserved]) });
      expect(allLive.observationsGenerated).toBe(0);
      if (type === "deepVideoAnalysis") expect(allLive.state.statisticalProfiles[target.id]).toBeDefined();
    }, 30_000,
  );

  it("is deterministic and leaves its source state untouched", async () => {
    const state = scheduleSchoolMatch(await createObservationState("observation-transaction"));
    const before = JSON.stringify(state);

    const first = resolveObservationWeek(state);
    const second = resolveObservationWeek(state);
    const sourceObservationIds = new Set(Object.keys(state.observations));
    const generated = Object.values(first.state.observations).filter(
      (observation) => !sourceObservationIds.has(observation.id),
    );

    expect(first.observationsGenerated).toBeGreaterThan(0);
    expect(first.playersDiscovered).toBeGreaterThan(0);
    expect(first).toEqual(second);
    expect(generated.length).toBe(first.observationsGenerated);
    expect(generated.every((observation) => Boolean(
      observation.situation?.id
      && observation.situation.repetitionKey
      && observation.situation.activityType === "schoolMatch",
    ))).toBe(true);
    expect(JSON.stringify(state)).toBe(before);
  }, 30_000);

  it("uses the career seed to produce distinct observation evidence", async () => {
    const base = scheduleSchoolMatch(await createObservationState("observation-seed-a"));
    const alternate = { ...base, seed: "observation-seed-b" };

    const first = resolveObservationWeek(base);
    const second = resolveObservationWeek(alternate);

    expect(first.state.observations).not.toEqual(second.state.observations);
  }, 30_000);

  it("does not manufacture observations when no observation activity completed", async () => {
    const initial = await createObservationState("observation-empty-week");
    const empty = {
      ...initial,
      schedule: createWeekSchedule(initial.currentWeek, initial.currentSeason),
    };
    const result = resolveObservationWeek(empty);

    expect(result.observationsGenerated).toBe(0);
    expect(result.playersDiscovered).toBe(0);
    expect(result.state.observations).toEqual(empty.observations);
    expect(result.state.observations).toBe(empty.observations);
  }, 30_000);

  it("keeps youth watchVideo output stable when optional diagnostics are enabled", async () => {
    const state = scheduleVideoAnalysis(await createObservationState("observation-video-diagnostics"));
    const before = JSON.stringify(state);
    const diagnostics = new Map<string, WeeklySimulationDiagnosticValue>();

    const baseline = resolveProfessionalVideoWeek(state);
    const withDiagnostics = resolveProfessionalVideoWeek(state, {
      noteDiagnostic: (key, value) => {
        diagnostics.set(key, value ?? null);
      },
    });

    expect(withDiagnostics).toEqual(baseline);
    expect(withDiagnostics.observationsGenerated).toBeGreaterThan(0);
    expect(Object.keys(withDiagnostics.observations).length)
      .toBeGreaterThan(Object.keys(state.observations).length);
    expect(JSON.stringify(state)).toBe(before);
    expect(diagnostics.get("professionalObservation.watchVideoYouth.scheduledActivities")).toBe(2);
    expect(diagnostics.get("professionalObservation.watchVideoYouth.selectedYouthCount"))
      .toBe(withDiagnostics.observationsGenerated - 2);
    expect(diagnostics.get("professionalObservation.watchVideoYouth.focusObservationCount")).toBe(2);
    expect(typeof diagnostics.get("professionalObservation.watchVideoYouth.poolSelectionMs")).toBe("number");
    expect(typeof diagnostics.get("professionalObservation.watchVideoYouth.venueObservationMs")).toBe("number");
    expect(typeof diagnostics.get("professionalObservation.watchVideoYouth.updateMessageMs")).toBe("number");
  }, 30_000);

  it("uses a competing footage appointment to scout somebody else for that day", async () => {
    const state = scheduleVideoAnalysis(await createObservationState("observation-video-diagnostics"));
    const booking = state.schedule.activities[0]!;
    const source = getInteractiveActivityCompletionKey(booking, 0);
    const schoolMarks = (result: ReturnType<typeof resolveProfessionalVideoWeek>) =>
      Object.values(result.observations).filter(observation => observation.activityInstanceId === source);
    const previous = schoolMarks(resolveProfessionalVideoWeek(state));
    expect(previous.length).toBeGreaterThan(0);
    const originalSubject = previous[0].playerId;
    state.schedule.activities[0] = { ...booking, excludeFromFootage: originalSubject };
    const alternative = schoolMarks(resolveProfessionalVideoWeek(state));
    expect(alternative.length).toBeGreaterThan(0);
    expect(alternative.every(observation => observation.playerId !== originalSubject)).toBe(true);
  }, 30_000);

  it("consumes a matching professional-case lock once through weekly completion and does not replay it", async () => {
    const initial = await createObservationState("observation-professional-case-lock");
    const targetYouth = Object.values(initial.unsignedYouth).find(
      (youth) => !youth.placed && !youth.retired,
    );
    expect(targetYouth).toBeTruthy();
    if (!targetYouth) return;

    const caseId = `case_${initial.scout.id}_${targetYouth.player.id}`;
    const state = scheduleFollowUpSession(initial, targetYouth.player.id);
    state.consequenceState = {
      ...createConsequenceEngineState(),
      opportunityLocks: {
        "lock:follow-up": {
          id: "lock:follow-up",
          opportunityId: `professional-case:${caseId}:role-conversion:opening`,
          exclusiveSetId: `professional-case:${caseId}:role-conversion`,
          owner: { kind: "scout", id: state.scout.id },
          status: "active",
          createdAt: { season: state.currentSeason, week: state.currentWeek - 1 },
          expiresAt: { season: state.currentSeason, week: state.currentWeek + 3 },
          sourceDecisionId: "decision:role-conversion",
          metadata: buildProfessionalCaseOpportunityLockMetadata({
            label: "Role-conversion access window",
            playerId: targetYouth.player.id,
            caseId,
            familyId: "role-conversion",
            actorName: "Maya Okoro",
            countryId: targetYouth.player.nationality,
            playerName: `${targetYouth.player.firstName} ${targetYouth.player.lastName}`,
            clubName: "Northbridge Academy",
          }),
        },
      },
    };
    state.scoutingCases = {
      ...state.scoutingCases,
      [caseId]: {
        id: caseId,
        playerId: targetYouth.player.id,
        openedWeek: state.currentWeek - 2,
        openedSeason: state.currentSeason,
        lastUpdatedWeek: state.currentWeek - 2,
        lastUpdatedSeason: state.currentSeason,
      } as NonNullable<GameState["scoutingCases"]>[string],
    };

    const first = resolveObservationWeek(state);
    const factId = `fact:${caseId}:opportunity:lock:follow-up`;
    const messageId = `prospect-follow-up:${caseId}:lock:follow-up`;

    expect(first.state.consequenceState.opportunityLocks["lock:follow-up"]?.status).toBe("consumed");
    expect(first.state.consequenceState.facts[factId]).toMatchObject({
      kind: "professionalCaseOpportunityResolved",
      value: "followUpSession",
    });
    expect(first.state.inbox.filter((message) => message.id === messageId)).toHaveLength(1);

    const replay = resolveObservationWeek(first.state);
    expect(replay.state.consequenceState.opportunityLocks["lock:follow-up"]?.status).toBe("consumed");
    expect(replay.state.consequenceState.facts[factId]).toEqual(first.state.consequenceState.facts[factId]);
    expect(replay.state.inbox.filter((message) => message.id === messageId)).toHaveLength(1);
  }, 30_000);
});

describe("weekly travel fatigue authority", () => {
  it("applies a trip posture multiplier inside calendar processing", async () => {
    const state = await createObservationState("travel-fatigue-contract");
    const activity: Activity = {
      type: "internationalTravel",
      slots: 1,
      targetId: "brazil",
      description: "Travel to Brazil",
    };
    const schedule = addActivity(
      createWeekSchedule(state.currentWeek, state.currentSeason),
      activity,
      0,
    );
    const seed = `${state.seed}-week-${state.currentWeek}-${state.currentSeason}`;
    const controlled = processCompletedWeek(
      schedule,
      state.scout,
      createRNG(seed),
      { internationalTravel: 0.9 },
    );
    const blitz = processCompletedWeek(
      schedule,
      state.scout,
      createRNG(seed),
      { internationalTravel: 1.25 },
    );

    expect(blitz.fatigueChange).toBeGreaterThan(controlled.fatigueChange);
  }, 30_000);
});

describe("weekly placement transaction", () => {
  it("is an identity transaction without scheduled or pending placement work", async () => {
    const initial = await createObservationState("placement-empty-week");
    const state = {
      ...initial,
      schedule: createWeekSchedule(initial.currentWeek, initial.currentSeason),
    };
    const weekResult = processCompletedWeek(
      state.schedule,
      state.scout,
      createRNG(`${state.seed}-week-${state.currentWeek}-${state.currentSeason}`),
    );

    const result = processWeeklyPlacementResolution({
      sourceState: state,
      state,
      weekResult,
    });

    expect(result).toBe(state);
  }, 30_000);
});
