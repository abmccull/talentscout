import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Activity, ClientFieldwork, GameState, PlacementReport } from "@/engine/core/types";
import { nextWeekDecision, restoreDecisionDays, weekBookingChanged } from "@/engine/core/weekDecisions";
import { resolveActivityGround } from "@/engine/world/observationBooking";
import { createRNG } from "@/engine/rng";
import { buildCommissionVisit } from "@/engine/finance/clientCoverage";
import { clientAdviceRestriction } from "@/engine/finance/clientAdvice";
import { generatePlayer } from "@/engine/players/generation";
import { loadGame, migrateSaveState, saveGame } from "@/lib/db";
import { useGameStore } from "@/stores/gameStore";
import golden from "../fixtures/saves/v5-save-record.json";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));
const store = useGameStore.getState;
const fastForwardWeek = store().fastForwardWeek;
function seed() {
  const state = migrateSaveState(structuredClone(golden.state));
  state.openingCase = undefined;
  state.activeObservationSession = null;
  state.placementReports = {};
  state.jobOffers = [];
  if (state.consequenceState) state.consequenceState.decisions = {};
  if (state.finances) state.finances.clientFieldwork = [];
  state.scout.careerPath = "independent";
  state.weeklyStrategy!.delegationPolicyId = "protectRelationships";
  useGameStore.setState({ gameState: state, activeSession: null, weekSimulation: null, currentScreen: "calendar",
    isAdvancingWeek: false, weeklyTransactionError: null });
  return state;
}

afterEach(() => { vi.restoreAllMocks(); useGameStore.setState({ weekSimulation: null, gameState: null, activeSession: null, fastForwardWeek }); });

describe("continue to next decision", () => {
  it("settles a quiet week once through the normal transaction on a double click", async () => {
    const state = seed();
    const firstWeek = state.currentWeek;
    const reportIds = Object.keys(state.reports);
    await Promise.all([store().continueToNextDecision(), store().continueToNextDecision()]);
    expect(store().weeklyTransactionError).toBeNull();
    expect(store().gameState!.currentWeek).toBe(firstWeek + 1);
    expect(store().weekSimulation).toBeNull();
    expect(store().gameState!.schedule.decisionProgress).toBeUndefined();
    expect(store().gameState!.privateProspectRatings).toEqual(state.privateProspectRatings);
    expect(Object.keys(store().gameState!.reports)).toEqual(reportIds);
  }, 30_000);

  it("keeps standing calls before a personal visit, survives a save and resumes without replaying earlier days", async () => {
    const state = seed();
    const visit: Activity = { type: "schoolMatch", description: "School match", slots: 1, instanceId: "school-visit" };
    visit.observationGround = resolveActivityGround(state, visit, 3);
    const player = generatePlayer(createRNG("identified"), { position: "CM", nationality: "English", clubId: "", ageRange: [16, 16], abilityRange: [50, 50] });
    state.players[player.id] = player;
    visit.groundRoster = [player.id];
    visit.identifiableYouthIds = [player.id];
    state.schedule.activities[0] = { type: "networkMeeting", description: "Routine contacts", slots: 1 };
    state.schedule.activities[3] = visit;
    store().setPersonalVisit(3, true);
    await store().continueToNextDecision();
    const paused = store().gameState!;
    expect(paused.schedule.decisionProgress).toMatchObject({ day: 3, pauseId: "watch:school-visit:d3" });
    expect(store().weekSimulation?.dayResults[0].interaction).toMatchObject({ resolutionMode: "delegated", selectedOptionId: "network" });
    expect(store().weekSimulation?.dayResults[3].interaction?.selectedOptionId).toBeUndefined();
    const edited = { ...paused, schedule: { ...paused.schedule, activities: [...paused.schedule.activities] } };
    edited.schedule.activities[1] = { type: "study", slots: 1, description: "Added on Tuesday" };
    expect(weekBookingChanged(edited, store().weekSimulation!)).toBe(true);
    expect(restoreDecisionDays(edited, store().weekSimulation!).currentDay).toBe(1);
    expect(paused.privateProspectRatings).toEqual(state.privateProspectRatings);
    expect(paused.reports).toEqual(state.reports);
    expect(paused.schedule.decisionProgress).not.toHaveProperty("youthVenueResults");
    await store().continueToNextDecision();
    expect(store().gameState).toBe(paused);
    await saveGame(4, "Thursday visit", paused);
    store().loadGame((await loadGame(4))!);
    await store().continueToNextDecision();
    expect(store().weekSimulation?.currentDay).toBe(3);
    expect(store().weekSimulation?.dayResults[0].interaction?.selectedOptionId).toBe("network");
    store().deferWeekDecision("another-id");
    expect(store().gameState?.schedule.decisionProgress?.deferred).toEqual([]);
    store().deferWeekDecision("watch:school-visit:d3");
    expect(nextWeekDecision(store().gameState!, 3)).toBeUndefined();
    expect(store().gameState!.completedInteractiveSessions).toEqual(state.completedInteractiveSessions);
    const finish = vi.spyOn(store(), "fastForwardWeek").mockResolvedValue();
    await store().continueToNextDecision();
    expect(finish).toHaveBeenCalledOnce();
    expect(store().weekSimulation?.dayResults[3].interaction).toMatchObject({ resolutionMode: "delegated" });
  }, 30_000);

  it("protects an expiring contract and a family decision before spending the week", async () => {
    const state = seed();
    state.jobOffers = [{ id: "job", clubId: "club", role: "Youth scout", expiresWeek: state.currentWeek } as GameState["jobOffers"][number]];
    const player = generatePlayer(createRNG("family"), { position: "CM", nationality: "English", clubId: "", ageRange: [16, 16], abilityRange: [50, 50] });
    state.unsignedYouth.youth = { id: "youth", player } as GameState["unsignedYouth"][string];
    state.placementReports.pitch = { id: "pitch", scoutId: state.scout.id, unsignedYouthId: "youth", proposalMandate: { path: "independent" },
      targetClubId: "club", clubResponse: "pending", offer: { status: "open", openedSeason: state.currentSeason, openedWeek: state.currentWeek,
        expiresSeason: state.currentSeason, expiresWeek: state.currentWeek + 1 } } as PlacementReport;
    await Promise.all([store().continueToNextDecision(), store().continueToNextDecision()]);
    expect(store().gameState!.jobOffers).toHaveLength(1);
    expect(store().weekSimulation).toBeNull();
    expect(store().gameState!.schedule.decisionProgress?.pauseId).toBe("job:job");
    store().deferWeekDecision("job:job");
    await store().continueToNextDecision();
    expect(store().gameState!.schedule.decisionProgress?.pauseId).toBe("family:pitch");
    expect(store().gameState!.placementReports.pitch.offer?.advice).toBeUndefined();
    expect(store().gameState!.currentWeek).toBe(state.currentWeek);
    const family = store().gameState!;
    const pitch = family.placementReports.pitch;
    pitch.offer!.advice = { kind: "wait", season: state.currentSeason, week: state.currentWeek };
    expect(nextWeekDecision(family, 0)).toBeUndefined();
    delete pitch.offer!.advice;
    pitch.offer!.expiresWeek = state.currentWeek - 1;
    expect(nextWeekDecision(family, 0)).toBeUndefined();
  });

  it("surfaces an actual conflicting commission appointment and leaves its original booking intact", async () => {
    const state = seed();
    const player = generatePlayer(createRNG("appointment"), { position: "CM", nationality: "English", clubId: "", ageRange: [16, 16], abilityRange: [50, 50] });
    state.unsignedYouth.youth = { id: "youth", player, country: "england", regionId: "eng", placed: false, retired: false } as GameState["unsignedYouth"][string];
    const date = { season: state.currentSeason, week: state.currentWeek };
    state.clubs.client = { id: "client", name: "Riverside", playerIds: [] } as unknown as GameState["clubs"][string];
    const job: ClientFieldwork = { id: "commission", kind: "grassroots", clubId: "client", playerId: player.id, opened: date,
      due: { ...date, week: date.week + 1 }, fee: 100, status: "active", question: { kind: "roleFit", scope: "single",
        positions: ["CM"], maxAge: 19, minimumSources: 1, prompt: "Could he play this role?", decisionContext: "An academy place is open.", evidenceRule: "retained" } };
    const visit = buildCommissionVisit(state, job)!;
    const booked: Activity = { type: "study", slots: 1, description: "Review last week's passing notes" };
    state.finances!.clientFieldwork = [{ ...job, visit }];
    state.observations.archive = { ...date, id: "archive", scoutId: state.scout.id, playerId: player.id, context: "schoolMatch",
      flaggedMoments: [], notes: [], attributeReadings: [{ attribute: "passing", perceivedValue: 10, confidence: .6, observationCount: 1 }] };
    expect(clientAdviceRestriction(state, job.id, { playerId: player.id, decision: "watchAgain", observationIds: ["archive"] })).toBeUndefined();
    expect(nextWeekDecision(state, 0)).toBeUndefined();
    state.finances!.clientFieldwork![0].question = { ...job.question!, evidenceRule: "commissionVisit" };
    expect(nextWeekDecision(state, 0)?.kind).toBe("coverage");
    state.finances!.clientFieldwork![0].question = job.question;
    state.schedule.activities[visit.day] = booked;
    await store().continueToNextDecision();
    const current = store().gameState!;
    expect(nextWeekDecision(current, 0)).toMatchObject({ kind: "coverage", target: job.id, detail: expect.stringContaining(booked.description) });
    expect(current.schedule.activities[visit.day]).toBe(booked);
    expect(current.finances!.clientFieldwork![0].visit?.employeeId).toBeUndefined();
    expect(store().weekSimulation).toBeNull();
    store().deferWeekDecision(current.schedule.decisionProgress!.pauseId!);
    expect(nextWeekDecision(store().gameState!, 0)).toBeUndefined();
    const next = { ...store().gameState!, currentWeek: job.due.week };
    expect(nextWeekDecision(next, 0)?.kind).toBe("commission");
    expect(nextWeekDecision({ ...next, finances: { ...next.finances!, blacklistedClubs: ["client"] } }, 0)).toBeUndefined();
  });

  it("names an inbox deadline from the offered decision without exposing its private outcome", () => {
    const state = seed();
    const date = { season: state.currentSeason, week: state.currentWeek };
    state.consequenceState!.decisions.request = {
      id: "request", source: { kind: "professionalCase", id: "case" }, offeredAt: date, deadlineAt: date,
      status: "offered", visibility: "private", stakeholders: [], consequenceIds: [], outcomeRoll: 0.61,
      options: [{ id: "keep", label: "Keep the assignment", immediateEffects: [], scheduledConsequences: [], knownTradeoffs: [] }],
      metadata: { title: "The academy wants a second opinion", premise: "Two scouts disagree on the shortlist.", eventualOutcome: "Private result" },
    };
    const decision = nextWeekDecision(state, 0);
    expect(decision).toMatchObject({ kind: "inbox", title: "The academy wants a second opinion",
      detail: `Answer by the end of season ${date.season}, week ${date.week}. Two scouts disagree on the shortlist.` });
    expect(JSON.stringify(decision)).not.toContain("Private result");
    delete state.consequenceState!.decisions.request.metadata;
    state.inbox.push({ id: "mail", season: date.season, week: date.week, type: "event", relatedId: "case",
      read: true, actionRequired: true, title: "Academy shortlist", body: "Which assignment can you take?" });
    expect(nextWeekDecision(state, 0)?.title).toBe("Academy shortlist");
  });

  it("pays one real client invoice from either the planner or a suspended week and resumes the saved owner calls", async () => {
    await store().startNewGame({ scoutFirstName: "Jay", scoutLastName: "Cole", scoutAge: 32, specialization: "youth",
      difficulty: "normal", worldSeed: "decision-resume", startingCountry: "england", selectedCountries: ["england"],
      openingMode: "desk", skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 } });
    const opening = store().gameState!;
    for (const midweek of [false, true]) {
      const state = structuredClone(opening);
      const youth = Object.values(state.unsignedYouth)[0];
      const date = { season: state.currentSeason, week: state.currentWeek };
      const job: ClientFieldwork = { id: "agency-question", playerId: youth.player.id, clubId: Object.keys(state.clubs)[0],
        opened: date, due: date, fee: 100, kind: "grassroots", status: "active", question: { kind: "roleFit", scope: "single",
          positions: [youth.player.position], maxAge: 19, minimumSources: 1, prompt: "Is he ready for a trial?", decisionContext: "A trial is open.", evidenceRule: "retained" } };
      state.finances!.clientFieldwork = [job];
      state.openingCase = undefined;
      state.scout.careerPath = "independent";
      state.observations.first = { id: "first", context: "schoolMatch", ...date, playerId: youth.player.id,
        scoutId: state.scout.id, notes: [], flaggedMoments: [], attributeReadings: [{ attribute: "passing", perceivedValue: 10, confidence: .6, observationCount: 1 }] };
      state.schedule.activities = [{ type: "networkMeeting", description: "Meet a local contact", slots: 1 }, null, null, null, null, null, null];
      useGameStore.setState({ gameState: state, activeSession: null, weekSimulation: null, currentScreen: "calendar" });
      if (midweek) {
        store().requestWeekAdvance();
        store().chooseSimulationInteraction("scan");
        await store().advanceDay();
        await store().advanceDay();
      }
      await store().continueToNextDecision();
      expect(store().currentScreen).toBe("calendar");
      expect(store().weekSimulation).toBeNull();
      const paused = store().gameState!;
      expect(paused.schedule.decisionProgress).toMatchObject({ day: midweek ? 2 : 0, pauseId: "commission:" + job.id });
      if (midweek) {
        store().scheduleActivity({ type: "study", slots: 1, description: "Too late" }, 1);
        store().unscheduleActivity(0);
        expect(store().gameState).toBe(paused);
        expect(paused.schedule.decisionProgress?.calls[0]).toMatchObject({ selectedOptionId: "scan", resolutionMode: "player" });
      }
      store().openCareerClientWork(job.id);
      expect(store().currentScreen).toBe("career");
      const input = { playerId: job.playerId, decision: "watchAgain" as const, observationIds: ["first"] };
      store().deliverClientAdvice(job.id, input);
      store().deliverClientAdvice(job.id, input);
      const paid = store().gameState!;
      expect(paid.finances!.clientFieldwork![0].advice).toMatchObject({ decision: "watchAgain", observationIds: ["first"], feePaid: 100 });
      expect(paid.finances!.balance).toBe(state.finances!.balance + 100);
      await saveGame(5, "Client paid", paid);
      store().loadGame((await loadGame(5))!);
      store().requestWeekAdvance();
      expect(store().weekSimulation?.currentDay).toBe(midweek ? 2 : 0);
      if (midweek) expect(store().weekSimulation?.dayResults[0].interaction).toMatchObject({ selectedOptionId: "scan", resolutionMode: "player" });
      await store().continueToNextDecision();
      expect(store().weeklyTransactionError).toBeNull();
      expect(store().gameState!.currentWeek).toBe(date.week + 1);
      expect(store().gameState!.finances!.transactions.filter(t => t.referenceId === "fieldwork:" + job.id)).toHaveLength(1);
    }
  }, 30_000);
});
