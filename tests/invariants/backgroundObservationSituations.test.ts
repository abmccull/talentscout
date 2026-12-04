import { describe, expect, it, vi } from "vitest";

import { addActivity, createWeekSchedule } from "@/engine/core/calendar";
import type {
  Activity,
  CulturalInsight,
  GameState,
  Observation,
} from "@/engine/core/types";
import { createBackgroundObservationSituation } from "@/engine/observation/backgroundSituation";
import { generatePlayer } from "@/engine/players/generation";
import { createRNG } from "@/engine/rng";
import { produceWeeklyVenueObservation, produceWeeklyPlayerObservation } from "@/stores/actions/weeklyObservationProducer";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { useGameStore } from "@/stores/gameStore";

vi.mock("@/lib/demo", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/demo")>(),
  IS_YOUTH_EARLY_ACCESS: false,
}));

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

vi.mock("@/lib/db", () => ({
  AUTOSAVE_SLOT: 0,
  migrateSaveState: (state: unknown) => state,
  db: {
    mods: { toArray: async () => [] },
    leaderboard: { put: async () => undefined, clear: async () => undefined },
  },
}));

const BRAZIL_INSIGHT: CulturalInsight = {
  type: "developmentCulture",
  description: "Informal small-sided development sharpens improvisation.",
  gameplayEffect: "Technical evidence is easier to interpret in local context.",
};

async function createSituationState(seed: string): Promise<GameState> {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Background",
    scoutLastName: "Observer",
    scoutAge: 29,
    specialization: "data",
    difficulty: "normal",
    worldSeed: seed,
    selectedCountries: ["england", "brazil"],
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
  const state = useGameStore.getState().gameState!;
  const activity: Activity = {
    type: "deepVideoAnalysis",
    slots: 1,
    description: "Deep video review",
  };
  return {
    ...state,
    schedule: addActivity(
      createWeekSchedule(state.currentWeek, state.currentSeason),
      activity,
      0,
    ),
    scout: {
      ...state.scout,
      travelBooking: {
        destinationCountry: "brazil",
        departureWeek: state.currentWeek,
        returnWeek: state.currentWeek + 2,
        cost: 1_000,
        isAbroad: true,
        posture: "deepDive",
      },
    },
    regionalKnowledge: {
      ...state.regionalKnowledge,
      brazil: {
        countryId: "brazil",
        knowledgeLevel: 45,
        discoveredLeagues: [],
        culturalInsights: [BRAZIL_INSIGHT],
        localContacts: [],
        scoutingEfficiency: 1,
      },
    },
  };
}

function firstPlayer(state: GameState) {
  const player = Object.values(state.players)[0]
    ?? Object.values(state.unsignedYouth)[0]?.player;
  if (!player) throw new Error("Expected generated player pool");
  return player;
}

function createObservationStub(
  id: string,
  playerId: string,
  context: Observation["context"],
): Observation {
  return {
    id,
    playerId,
    scoutId: "background-test-scout",
    week: 1,
    season: 1,
    context,
    attributeReadings: [],
    notes: [],
    flaggedMoments: [],
  };
}

describe("background observation situation authority", () => {
  it("uses the tournament host for live and weekly regional accuracy, including visiting players", async () => {
    const state = await createSituationState("hosted-observation");
    const youth: GameState["unsignedYouth"][string] = {
      id: "visiting-youth", country: "england", regionId: "london",
      player: generatePlayer(createRNG("visiting-player"), {
        clubId: "", nationality: "German", ageRange: [16, 16], position: "CM", abilityRange: [105, 105],
      }),
      buzzLevel: 30, visibility: 20, discoveredBy: [], venueAppearances: ["youthFestival"],
      generatedSeason: state.currentSeason, placed: false, retired: false,
    };
    const template = Object.values(state.youthTournaments)[0];
    const tournament = { ...template, id: "international-visit", country: "brazil", countryKey: "brazil" };
    const schedule = addActivity(createWeekSchedule(state.currentWeek, state.currentSeason), {
      type: "youthFestival", targetId: tournament.id, slots: 1, description: "International academy festival",
    }, 0);
    const key = getInteractiveActivityCompletionKey(schedule.activities[0]!, 0);
    const hostState: GameState = {
      ...state, schedule,
      unsignedYouth: { ...state.unsignedYouth, [youth.id]: youth },
      youthTournaments: { [tournament.id]: tournament },
      scout: {
        ...state.scout, homeCountry: "brazil", primarySpecialization: "regional", specializationLevel: 10,
        countryReputations: { ...state.scout.countryReputations,
          brazil: { ...state.scout.countryReputations.brazil, country: "Brazil", familiarity: 100 } },
      },
    };
    useGameStore.setState({ gameState: hostState });
    useGameStore.getState().startObservationSession("youthFestival", [
      { playerId: youth.player.id, name: youth.player.lastName, position: youth.player.position },
    ], youth.player.id, { activityInstanceId: key });
    expect(useGameStore.getState().activeSession).toMatchObject({ countryId: "brazil", situation: { countryId: "brazil" } });

    const averageError = (familiarity: number, knowledgeLevel: number) => {
      const scout = { ...hostState.scout, countryReputations: {
        ...hostState.scout.countryReputations,
        brazil: { ...hostState.scout.countryReputations.brazil, familiarity },
      } };
      const world = { ...hostState, scout, regionalKnowledge: {
        ...hostState.regionalKnowledge, brazil: { ...hostState.regionalKnowledge.brazil, knowledgeLevel },
      } };
      let totalError = 0;
      let samples = 0;
      for (let seed = 0; seed < 48; seed++) {
        const { observation } = produceWeeklyVenueObservation({
          state: world, rng: createRNG(`host-accuracy-${seed}`), youth, scout,
          context: "youthFestival", activityType: "youthFestival", activityInstanceId: key,
          existingObservations: [],
        });
        expect(observation.situation?.countryId).toBe("brazil");
        for (const reading of observation.attributeReadings) {
          totalError += Math.abs(reading.perceivedValue - youth.player.attributes[reading.attribute]);
          samples++;
        }
      }
      return totalError / samples;
    };
    const unfamiliar = averageError(0, 0);
    const familiar = averageError(100, 0);
    const specialist = averageError(100, 90);
    expect(familiar).toBeLessThan(unfamiliar * 0.85);
    expect(specialist).toBeLessThan(familiar);
  }, 30_000);

  it("records the home ground for an away player watched in an attended match", async () => {
    const state = await createSituationState("away-match-venue");
    const clubs = Object.values(state.clubs);
    const clubIn = (country: string) => clubs.find((club) =>
      state.leagues[club.leagueId]?.country.toLowerCase() === country && club.playerIds.length > 0,
    )!;
    const home = clubIn("brazil");
    const away = clubIn("england");
    const fixture = { id: "away-watch", leagueId: away.leagueId, homeClubId: home.id,
      awayClubId: away.id, week: state.currentWeek, played: false };
    useGameStore.setState({ gameState: { ...state, fixtures: { ...state.fixtures, [fixture.id]: fixture } } });
    const store = useGameStore.getState();
    store.startMatch(fixture.id);
    const active = useGameStore.getState().activeMatch!;
    let viewed = useGameStore.getState().activeMatch!;
    let fact = viewed.fieldwork!.spells.at(-1)!.accounts.find(a => !a.publicSheet && away.playerIds.includes(a.playerId));
    while (!fact && viewed.currentPhase < active.phases.length - 1) {
      store.advancePhase();
      viewed = useGameStore.getState().activeMatch!;
      fact = viewed.fieldwork!.spells.at(-1)!.accounts.find(a => !a.publicSheet && away.playerIds.includes(a.playerId));
    }
    expect(fact).toBeDefined();
    const playerId = fact!.playerId;
    store.markMatchAccount(fact!.id);
    store.endMatch();
    const observation = Object.values(useGameStore.getState().gameState!.observations)
      .find((record) => record.matchId === fixture.id && record.playerId === playerId);
    expect(observation?.regionalContext?.countryId).toBe("brazil");
  }, 30_000);

  it("is stable across save/reload and carries schedule, culture, and travel identity", async () => {
    const state = await createSituationState("background-situation-save");
    const player = firstPlayer(state);
    const input = {
      state,
      activityType: "deepVideoAnalysis" as const,
      observationContext: "deepVideoAnalysis" as const,
      player,
      existingObservations: [] as Observation[],
      countryId: "Brazil",
    };

    const first = createBackgroundObservationSituation(input);
    const reloaded = createBackgroundObservationSituation({
      ...input,
      state: JSON.parse(JSON.stringify(state)) as GameState,
    });

    expect(reloaded).toEqual(first);
    expect(first.activityInstanceId).toBeTruthy();
    expect(first.situation.countryId).toBe("brazil");
    expect(first.situation.travelPosture).toBe("deepDive");
    expect(first.situation.culturalInsightIds).toHaveLength(1);
    expect(first.situation.repetitionKey).toContain("deepVideoAnalysis");
  }, 30_000);

  it("persists the situation before perception and makes posture affect evidence", async () => {
    const deepState = await createSituationState("background-situation-signal");
    const player = firstPlayer(deepState);
    const blitzState: GameState = {
      ...deepState,
      scout: {
        ...deepState.scout,
        travelBooking: deepState.scout.travelBooking
          ? { ...deepState.scout.travelBooking, posture: "opportunityBlitz" }
          : undefined,
      },
    };
    const observe = (state: GameState) => produceWeeklyPlayerObservation({
      state,
      rng: createRNG("identical-background-perception-stream"),
      scout: state.scout,
      player,
      context: "deepVideoAnalysis",
      activityType: "deepVideoAnalysis",
      countryId: "brazil",
      existingObservations: [],
    });
    const deep = observe(deepState);
    const blitz = observe(blitzState);
    const averageConfidence = (observation: Observation) =>
      observation.attributeReadings.reduce((sum, reading) => sum + reading.confidence, 0)
      / observation.attributeReadings.length;

    expect(deep.situation?.travelPosture).toBe("deepDive");
    expect(blitz.situation?.travelPosture).toBe("opportunityBlitz");
    expect(deep.situation?.uncertaintyMultiplier)
      .toBeLessThan(blitz.situation?.uncertaintyMultiplier ?? 0);
    expect(averageConfidence(deep)).toBeGreaterThan(averageConfidence(blitz));
    expect(deep.activityInstanceId).toBeTruthy();
    expect(deep.situation?.repetitionKey).toBeTruthy();
  }, 30_000);

  it("keeps background observation ordinals equivalent when player-local counts are supplied", async () => {
    const state = await createSituationState("background-situation-ordinal");
    const player = firstPlayer(state);
    const otherPlayerId = Object.values(state.players).find((candidate) => candidate.id !== player.id)?.id
      ?? "other-player";
    const history = [
      createObservationStub("target-1", player.id, "academyVisit"),
      createObservationStub("other-1", otherPlayerId, "trainingGround"),
      createObservationStub("target-2", player.id, "videoAnalysis"),
      createObservationStub("other-2", otherPlayerId, "statsBriefing"),
      createObservationStub("target-3", player.id, "followUpSession"),
    ];

    const legacy = createBackgroundObservationSituation({
      state,
      activityType: "deepVideoAnalysis",
      observationContext: "deepVideoAnalysis",
      player,
      existingObservations: history,
      countryId: "brazil",
    });
    const optimized = createBackgroundObservationSituation({
      state,
      activityType: "deepVideoAnalysis",
      observationContext: "deepVideoAnalysis",
      player,
      existingObservations: history,
      playerObservationCount: 3,
      countryId: "brazil",
    });

    expect(optimized).toEqual(legacy);
  }, 30_000);
});
