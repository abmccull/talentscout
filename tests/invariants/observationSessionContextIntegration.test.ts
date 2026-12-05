import { describe, expect, it, vi } from "vitest";
import type { DayResult, Observation, ReflectionJournalEntry, ScoutCueReading } from "@/engine/core/types";
import { buildInteractivePlayerPool, resolveSessionTargetId } from "@/components/game/WeekSimulationScreen";
import { collectIndirectSessionNotes } from "@/engine/observation/sessionDossier";
import { createSession } from "@/engine/observation/session";
import type { PlayerMoment } from "@/engine/observation/types";
import { createRNG } from "@/engine/rng";
import { WORLD_HISTORY_VERSION } from "@/engine/world/worldHistory";
import { collectAnalysisSubjects, generateDataPoints, readAnalysisMetric } from "@/engine/observation/analysis";
import { resolveDataPointSelection } from "@/engine/observation/interactionSelection";
import { populateInvestigationPhases } from "@/engine/observation/investigation";
import { useGameStore } from "@/stores/gameStore";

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

describe("observation session context integration", () => {
  it("files player-specific interview, briefing and analysis notes and uses the simulated season ledger", async () => {
    await useGameStore.getState().startNewGame({
      scoutFirstName: "Ari", scoutLastName: "Nolan", scoutAge: 24, specialization: "youth",
      difficulty: "normal", worldSeed: "session-dossier", selectedCountries: ["england"],
      startingCountry: "england", nationality: "English",
      skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
      originId: "academy-apprentice", flawId: "fragile-network", doctrineIds: ["evidence-first"],
    });
    const state = useGameStore.getState().gameState!;
    const [target, peripheral] = Object.values(state.unsignedYouth);
    const player = target.player;
    const day: DayResult = {
      dayIndex: 0, dayName: "Monday", activity: { type: "statsBriefing", slots: 1, description: "Weekly briefing" },
      observations: [], playersDiscovered: 0, reportsWritten: [], profilesGenerated: 0, anomaliesFound: 0,
      xpGained: {}, fatigueChange: 0, narrative: "", inboxMessages: [],
    };
    const fogState = {
      ...state, observations: {}, reports: {}, discoveryRecords: [], watchlist: [player.id],
      unsignedYouth: { [target.id]: { ...target, discoveredBy: [] }, [peripheral.id]: { ...peripheral, discoveredBy: [] } },
    };
    const knownPool = buildInteractivePlayerPool(day, fogState);
    expect(knownPool.map((entry) => entry.playerId)).toEqual([player.id]);
    expect(resolveSessionTargetId(day, knownPool, fogState)).toBeUndefined();
    const fixture = Object.values(state.fixtures)[0];
    const club = state.clubs[fixture.homeClubId];
    const league = state.leagues[fixture.leagueId];
    const sources = collectAnalysisSubjects({
      currentSeason: state.currentSeason,
      fixtures: { [fixture.id]: { ...fixture, season: state.currentSeason, played: true, homeGoals: 3, awayGoals: 1 } },
      clubs: { [club.id]: club }, leagues: { [league.id]: league },
      playerMovementHistory: [{ id: "transfer", type: "permanentTransfer", playerId: player.id, week: 12,
        season: state.currentSeason - 1, fee: 12000 }],
      worldHistory: { version: WORLD_HISTORY_VERSION, latestRecordedSeason: state.currentSeason - 1, seasons: [{
        season: state.currentSeason - 1, recordedAfterTotalWeeks: 52,
        leagues: [{ leagueId: "prior", country: "England", tier: 3, clubCount: 16, playedFixtures: 30 }],
        clubs: [{ clubId: club.id, leagueId: "prior", reputation: 50, budget: 500, scoutingPhilosophy: club.scoutingPhilosophy }],
        players: [{ playerId: player.id, age: player.age - 1, position: player.position, currentAbility: 40, marketValue: 500,
          registeredClubId: club.id, status: "contracted", movementEventIds: [] }],
      }] },
      matchRatings: { [fixture.id]: { [player.id]: { fixtureId: fixture.id, playerId: player.id, rating: 8.2,
        eventCount: 5, minutesPlayed: 45, stats: { goals: 1, assists: 2, keyPasses: 3, shots: 2 }, source: "simulated" } } },
    }, { [target.id]: { ...player, clubId: club.id } });
    const subject = sources[target.id];
    expect(readAnalysisMetric("goals", subject, createRNG("goals"))).toBe(2);
    expect(readAnalysisMetric("assists", subject, createRNG("assists"))).toBe(4);
    expect(readAnalysisMetric("rating", subject, createRNG("rating"))).toBe(8.2);
    expect(readAnalysisMetric("goals", { ...subject, ratings: [] }, createRNG("empty"))).toBe("No recorded minutes");
    expect(readAnalysisMetric("keyPasses", subject)).toBe(6);
    expect(readAnalysisMetric("shots", subject)).toBe(4);
    expect(readAnalysisMetric("interceptions", subject)).toBe("No event coverage");
    expect(readAnalysisMetric("leagueTrajectory", subject)).toBe(
      `S${state.currentSeason - 1} England tier 3 → S${state.currentSeason} ${league.country} tier ${league.tier}`,
    );
    expect(readAnalysisMetric("minutesByTier", subject)).toBe(`Tier ${league.tier} · 45 min`);
    expect(readAnalysisMetric("clubGoalsFor", subject)).toBe(3);
    expect(readAnalysisMetric("clubGoalsAgainst", subject)).toBe(1);
    expect(readAnalysisMetric("lastFee", subject)).toBe("£12,000");
    expect(readAnalysisMetric("passing", subject, createRNG("open"))).toEqual(readAnalysisMetric("passing", subject, createRNG("reopen")));
    expect(readAnalysisMetric("xG", subject)).toMatch(/unavailable/i);
    expect(readAnalysisMetric("progressivePasses", subject)).toMatch(/unavailable/i);
    const watch = createSession({ activityType: "deepVideoAnalysis", specialization: "data", seed: "records",
      week: 1, season: 1, playerPool: [{ playerId: target.id, name: player.firstName, position: player.position }],
    }, createRNG("records"));
    const cards = Array.from({ length: 24 }, (_, index) => generateDataPoints(createRNG(String(index)), "deepVideoAnalysis", 0, watch.players, sources)).flat();
    const gap = cards.find((point) => point.label === "Expected goals per 90")!;
    expect(gap).toMatchObject({ playerId: target.id, hasEvidence: false, isHighlighted: false });
    expect(cards.find((point) => point.label === "Recorded shots per 90")).toMatchObject({ value: 4, hasEvidence: true, playerName: player.firstName });
    const available = { ...watch, state: "active" as const, phases: [{ ...watch.phases[0], dataPoints: [gap] }] };
    expect(resolveDataPointSelection(available, gap.id).applied).toBe(false);
    available.phases[0].dataPointResolution = { phaseIndex: 0, pointId: gap.id, pointLabel: gap.label, insightPointsAwarded: 1 };
    expect(collectIndirectSessionNotes(available, target.id)).toEqual([]);

    for (const activityType of ["databaseQuery", "parentCoachMeeting", "statsBriefing"] as const) {
      const session = createSession({
        activityType, specialization: "youth", seed: activityType, activityInstanceId: activityType,
        week: state.currentWeek, season: state.currentSeason, sourceContactName: "Rowan Wells", targetPlayerId: player.id,
        playerPool: [target, peripheral].map(({ player: p }) => ({ playerId: p.id, name: p.firstName, position: p.position })),
      }, createRNG(activityType));
      const phase = session.phases[0];
      if (activityType === "parentCoachMeeting") {
        const generated = populateInvestigationPhases(session, createRNG("speakers"));
        expect(generated.phases[0].dialogueNodes![0].speaker).toBe("Rowan Wells");
        phase.dialogueChoiceResolutions = { answer: { phaseIndex: 0, nodeId: "interview", optionId: "answer",
          optionText: "Discuss training", narrativeText: "The coach shared a reference.",
          insightPointsAwarded: 1, relationshipDeltaApplied: 0 } };
      } else if (activityType === "databaseQuery") {
        phase.dataPoints = [{ id: "goals", playerId: player.id, category: "statistical", label: "Goals per 90", value: 2, isHighlighted: false }];
        phase.dataPointResolution = { phaseIndex: 0, pointId: "goals", pointLabel: "Goals per 90", insightPointsAwarded: 1 };
      } else {
        phase.choiceResolution = { phaseIndex: 0, choiceId: "follow", choiceText: "Cross-check the prospect",
          outcomeType: "priority", fatigueDelta: 0, qualityModifier: 0, insightPointsAwarded: 1 };
        expect(collectIndirectSessionNotes({ ...session, targetPlayerId: undefined, phases: [phase] }, player.id)).toEqual([]);
      }
      useGameStore.setState({
        activeSession: { ...session, phases: [phase], state: "reflection" },
        weekSimulation: activityType === "parentCoachMeeting" ? {
          dayResults: [], currentDay: 1, pendingWorldTick: false,
          youthVenueResults: {
            updatedUnsignedYouth: { [target.id]: { ...target, buzzLevel: target.buzzLevel + 10 } },
            newObservations: {}, newDiscoveries: [], totalObservations: 0, totalDiscoveries: 0,
          },
        } : null,
      });
      useGameStore.getState().endObservationSession();
      const next = useGameStore.getState().gameState!;
      const observations = Object.values(next.observations).filter((observation) => observation.sourceSessionId === session.id);
      expect(observations.map((observation) => observation.playerId)).toEqual([player.id]);
      expect(observations[0].attributeReadings).toEqual([]);
      expect(observations[0].notes.length).toBeGreaterThan(0);
      if (activityType === "parentCoachMeeting") {
        expect(next.contactIntel[player.id]?.[0]).toMatchObject({ playerId: player.id, sourceName: "Rowan Wells", recordedSeason: state.currentSeason });
        expect(next.unsignedYouth[target.id].buzzLevel).toBe(target.buzzLevel);
        expect(useGameStore.getState().weekSimulation?.youthVenueResults?.updatedUnsignedYouth[target.id].buzzLevel).toBe(target.buzzLevel + 10);
      }
    }
  });
  it("retains focused glimpses without estimates, excludes missed and peripheral passages, and completes only once", async () => {
    await useGameStore.getState().startNewGame({
      scoutFirstName: "Evidence", scoutLastName: "Scout", scoutAge: 24,
      specialization: "youth", difficulty: "normal", worldSeed: "earned-cue-store",
      selectedCountries: ["england"], startingCountry: "england", nationality: "English",
      skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
      originId: "academy-apprentice", flawId: "fragile-network", doctrineIds: ["evidence-first"],
    });
    const state = useGameStore.getState().gameState!;
    const prospects = Object.values(state.unsignedYouth).slice(0, 4);
    expect(prospects).toHaveLength(4);
    const session = createSession({
      activityType: "schoolMatch", specialization: "youth", seed: "earned-store-session",
      week: state.currentWeek, season: state.currentSeason,
      playerPool: prospects.map(({ player }) => ({ playerId: player.id, name: player.firstName, position: player.position })),
    }, createRNG("earned-store-session"));
    const moments: PlayerMoment[] = prospects.map(({ player }, index) => ({
      id: `moment-${index}`, playerId: player.id, momentType: "technicalAction", quality: 7,
      attributesHinted: ["passing"], description: "A useful pass.", vagueDescription: "Play moves on.",
      pressureContext: false, isStandout: false,
    }));
    useGameStore.setState({
      gameState: state,
      activeSession: {
        ...session, state: "reflection", currentPhaseIndex: 0,
        phases: [{ ...session.phases[0], index: 0, moments }],
        players: session.players.map((player, index) => ({
          ...player, isFocused: index !== 1, focusedPhases: index !== 1 ? [0] : [],
        })),
        flaggedMoments: [{ id: "peripheral-flag", moment: moments[1], phaseIndex: 0, minute: 12, reaction: "interesting" }],
        evidenceDecisions: { "cue-1": { cueId: "cue-1", classification: "noConclusion" } },
        cueReadings: moments.map((moment, index) => ({
          id: `cue-${index}`, sessionId: session.id, momentId: moment.id, playerId: moment.playerId,
          phaseIndex: 0, attributesHinted: ["passing"], confidence: 0.65,
          clarity: index === 3 ? "missed" : index === 2 ? "glimpse" : "strong", direction: "positive",
          detail: "A detailed read of the player's technique.", suggestedClassifications: ["technicalExecution"],
        } as ScoutCueReading)),
      },
    });
    useGameStore.getState().endObservationSession();
    const after = useGameStore.getState().gameState!;
    const filed = Object.values(after.observations).filter((observation) => observation.sourceSessionId === session.id);
    expect(filed).toHaveLength(2);
    expect(filed[0].playerId).toBe(prospects[0].player.id);
    expect(filed[0].attributeReadings.map((reading) => reading.attribute)).toEqual(["passing"]);
    const sparse = filed.find((entry) => entry.playerId === prospects[2].player.id)!;
    expect(sparse.attributeReadings).toEqual([]);
    expect(sparse.abilityReading).toBeUndefined();
    expect(sparse.revealedPersonalityTrait).toBeUndefined();
    expect(sparse.updatedPersonalityProfile).toBeUndefined();
    expect(filed.some((entry) => entry.playerId === prospects[1].player.id)).toBe(false);
    expect(filed.some((entry) => entry.playerId === prospects[3].player.id)).toBe(false);
    const journal = after.reflectionJournal[session.id];
    expect(journal.flaggedMoments?.[0].description).toBe(moments[1].vagueDescription);
    expect(journal.flaggedMoments?.[0].attributesHinted).toEqual([]);
    expect(journal.evidenceCards?.[0]).toMatchObject({ clarity: "glimpse", classification: "noConclusion", attributesHinted: [] });
    useGameStore.getState().endObservationSession();
    expect(useGameStore.getState().gameState).toBe(after);
  }, 30_000);
  it("carries prior evidence across youth aliases and keeps the contextual opening question", async () => {
    await useGameStore.getState().startNewGame({
      scoutFirstName: "Context",
      scoutLastName: "Scout",
      scoutAge: 24,
      specialization: "youth",
      difficulty: "normal",
      worldSeed: "observation-session-context",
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

    const state = useGameStore.getState().gameState!;
    const youth = Object.values(state.unsignedYouth)[0];
    expect(youth).toBeDefined();
    const canonicalPlayerId = youth.player.id;
    const observation = {
      id: "prior-context-observation",
      playerId: canonicalPlayerId,
      scoutId: state.scout.id,
      week: state.currentWeek,
      season: state.currentSeason,
      context: "schoolMatch",
      attributeReadings: [{
        attribute: "firstTouch",
        perceivedValue: 12,
        confidence: 0.65,
        observationCount: 1,
      }],
      notes: [],
      flaggedMoments: [],
    } satisfies Observation;
    const reflection = {
      id: "prior-context-reflection",
      sessionId: "prior-session",
      activityType: "schoolMatch",
      week: state.currentWeek,
      season: state.currentSeason,
      playerIds: [canonicalPlayerId],
      notes: [],
      hypotheses: [],
      scoutingQuestionId: "execution",
      evidenceCards: [],
      createdAt: 1,
    } satisfies ReflectionJournalEntry;

    useGameStore.setState({
      activeSession: null,
      gameState: {
        ...state,
        observations: { ...state.observations, [observation.id]: observation },
        reflectionJournal: {
          ...(state.reflectionJournal ?? {}),
          [reflection.id]: reflection,
        },
      },
    });

    useGameStore.getState().startObservationSession(
      "schoolMatch",
      [{
        playerId: youth.id,
        name: `${youth.player.firstName} ${youth.player.lastName}`,
        position: youth.player.position,
      }],
      youth.id,
    );

    const session = useGameStore.getState().activeSession;
    expect(session?.observerContext).toMatchObject({
      priorObservationCount: 1,
      priorQuestionIds: ["execution"],
      priorEvidenceQuality: 0.65,
    });
    expect(session?.questionOptions?.[0]).toMatchObject({ recommended: true });
    expect(session?.scoutingQuestionId).toBe(session?.questionOptions?.[0]?.id);
  }, 30_000);

  it("propagates case guidance onto scheduled activities and into the session focus", async () => {
    await useGameStore.getState().startNewGame({
      scoutFirstName: "Case",
      scoutLastName: "Planner",
      scoutAge: 24,
      specialization: "youth",
      difficulty: "normal",
      worldSeed: "scheduled-case-focus",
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

    const state = useGameStore.getState().gameState!;
    const youth = Object.values(state.unsignedYouth)[0];
    const playerId = youth.player.id;
    useGameStore.setState({
      activeSession: null,
      gameState: {
        ...state,
        activeObservationSession: null,
        scoutingCases: {
          ...state.scoutingCases,
          "case-focus": {
            id: "case-focus",
            scoutId: state.scout.id,
            playerId,
            openedWeek: state.currentWeek,
            openedSeason: state.currentSeason,
            lastUpdatedWeek: state.currentWeek,
            lastUpdatedSeason: state.currentSeason,
            status: "open",
            reportIds: [],
            listingIds: [],
            deliveryIds: [],
            decisionIds: [],
            placementReportIds: [],
            hypothesisIds: [],
            reviewIds: [],
            professionalContext: {
              modeId: "youth-scout",
              familyId: "opening-discovery",
              title: "Opening discovery",
              premise: "A new case needs a second context before the recommendation can move.",
              centralQuestion: "What travels to the next level?",
              stakeholderRefs: [],
              judgmentDecisionIds: [],
            },
          },
        },
      },
    });

    useGameStore.getState().scheduleActivity({
      type: "followUpSession",
      slots: 1,
      targetId: playerId,
      description: "Case-guided follow-up",
    }, 0);

    const scheduled = useGameStore.getState().gameState?.schedule.activities[0];
    expect(scheduled?.scoutingQuestionId).toBeTruthy();
    expect((scheduled?.scoutingQuestionIds?.length ?? 0)).toBeGreaterThan(0);

    useGameStore.getState().startObservationSession(
      "followUpSession",
      [{
        playerId,
        name: `${youth.player.firstName} ${youth.player.lastName}`,
        position: youth.player.position,
      }],
      playerId,
      { activityInstanceId: scheduled?.instanceId },
    );

    const session = useGameStore.getState().activeSession;
    expect(session?.activityType).toBe("followUpSession");
    expect(session?.scoutingQuestionId).toBe(scheduled?.scoutingQuestionId);
    expect(session?.observerContext?.openQuestionIds).toEqual(scheduled?.scoutingQuestionIds);
  }, 30_000);
});
