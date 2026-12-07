import { archivedCameraTarget } from "@/engine/observation/frameComparison";
import "fake-indexeddb/auto";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { eyeTestPractice } from "@/engine/observation/eyeTestNotebook";
import { earlierNamedPassage, fileFrameComparison, illustrateFrame, playerFilmNotebook, recordedFilmForSource, reportCardsForPlayer } from "@/engine/observation/frameComparison";
import { plannedEyeTest, reviewEyeTestFollowUp } from "@/engine/observation/eyeTestRetest";
import { sawWatchQuestion } from "@/engine/observation/footballCase";
import { filmHairPalette, filmPortraitAppearance, filmSkinPalette } from "@/engine/observation/filmPortraitAppearance";
import type { EyeTestClipV3 } from "@/engine/observation/touchlineFilmTypes";
import { getReturnMatchOpponents, getReturnWatchAlternative } from "@/engine/observation/eyeTestFollowUp";
import { isHalfTimePhase } from "@/engine/observation/session";
import { fieldworkDays } from "@/engine/observation/fieldworkPlanning";
import { practiceConditions, questionPracticeFormat } from "@/engine/observation/watchQuestionDefinitions";
import { findTouchlineEncounter } from "@/engine/rivals/touchlineEncounter";
import { db, loadGame, saveGame } from "@/lib/db";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { afterEach, describe, expect, it, vi } from "vitest";
import { executeInsightAction } from "@/engine/insight/actions";
import { createRNG } from "@/engine/rng";
import type { Activity, EyeTestMarkInput } from "@/engine/core/types";
import { eyeTestFrameAt, getEyeTestPossession, sampleTouchlineFilm, playEyeTestClip, projectEyeTestPoint, recordEyeTestFilm, resolveEyeTestFact } from "@/engine/observation/eyeTestPossessions";
import { buildInitialAssessment, buildSessionEvidenceCards, getEvidenceClaimOptions,
  getEvidenceNextTestOptions, getEvidenceUnknownOptions } from "@/engine/scout/evidenceModel";
import { useGameStore } from "@/stores/gameStore";
import { resetGameplayAutosaveWatermark } from "@/stores/actions/persistGameplayAutosave";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { ObservationSession } from "@/engine/observation/types";
import { revealGamePortraits } from "@/engine/players/portraits/gameIntegration";
import type { PlayerPortraitState } from "@/engine/players/portraits/types";

const store = useGameStore.getState;
// Actual v5 session records captured by running this journey on 880b188, before the fieldwork cutover.
// New visits exercise the stock field reader in visitAccount.test.ts. This suite exercises retained archives.
const frozen = JSON.parse(gunzipSync(readFileSync("tests/fixtures/fieldwork-v5/sessions-880b188.json.gz")).toString("utf8")) as Record<string,ObservationSession>;
// These portrait bindings were captured from the same 880b188 Irwell opening as the v3 footage.
const irwellPortraits = JSON.parse(readFileSync("tests/fixtures/fieldwork-v5/irwell-portrait-ledger-880b188.json", "utf8")) as PlayerPortraitState;
function restoreHistoricalWatch(capturedPortraits?: PlayerPortraitState) {
  const currentGame = store().gameState!;
  const game = capturedPortraits ? { ...currentGame, playerPortraits: capturedPortraits } : currentGame;
  const current = store().activeSession!;
  if(current.mode!=="fullObservation") return;
  const oldVersion=process.env.NEXT_PUBLIC_OBSERVATION_RECORDING_VERSION==="3" ? 3 : 2;
  const key=JSON.stringify([game.seed,current.id,oldVersion]);
  if(!frozen[key]) throw new Error("Missing historical session: "+key);
  const activeSession=structuredClone(frozen[key]);
  // The same physical recording is deliberately reused by two different booking questions.
  if(current.eyeTestFollowUp) activeSession.eyeTestFollowUp=current.eyeTestFollowUp;
  const state=revealGamePortraits(game,activeSession.players.map(p=>p.playerId),"observed");
  useGameStore.setState({activeSession,gameState:{...state,...(oldVersion===3 ? {observationRecordingVersion:3 as const} : {}),activeObservationSession:activeSession}});
}
function restoreReturningWatch(...args: Parameters<ReturnType<typeof useGameStore.getState>["startObservationSession"]>) {
  store().startObservationSession(...args);
  restoreHistoricalWatch();
}
async function open(mode: "tutorial" | "dynamic" = "tutorial", worldSeed = "field-notebook-six", capturedPortraits?: PlayerPortraitState) {
  await store().startNewGame({
    scoutFirstName: "Remy", scoutLastName: "Holt", scoutAge: 27, specialization: "youth",
    worldSeed, selectedCountries: ["england"], startingCountry: "england",
    nationality: "English", difficulty: "normal", originId: "academy-apprentice",
    flawId: "fragile-network", doctrineIds: ["evidence-first"], skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
    openingMode: mode, guideFirstHour: mode === "tutorial",
  });
  restoreHistoricalWatch(capturedPortraits);
  store().beginSession();
  return store().activeSession!;
}
function markFor(playerId: string, frameIndex = 2): EyeTestMarkInput {
  const s = store().activeSession!;
  const fact = resolveEyeTestFact(s, s.currentPhaseIndex, frameIndex, playerId)!;
  return { playerId, phaseIndex: s.currentPhaseIndex, frameIndex, factId: fact.id,
    reaction: "promising", interpretation: fact.classifications.find(c => c !== "noConclusion") ?? "noConclusion",
    confidence: "working", note: "PRIVATE: interview question", nextTest: "Check the return run against another press." };
}
function advanceWatchPassage() {
  const active = store().activeSession!;
  if (findTouchlineEncounter(store().gameState!, active)) store().chooseTouchlineAction("stay");
  if (isHalfTimePhase(active, active.currentPhaseIndex)) store().setSessionHalftimeApproach("challenge");
  store().advanceSessionPhase();
}
function finishWatch() {
  const count = store().activeSession!.phases.length;
  for (let index = 0; index < count && store().activeSession!.state === "active"; index++) {
    advanceWatchPassage();
  }
  expect(store().activeSession!.state).toBe("reflection");
}

afterEach(() => {
  resetGameplayAutosaveWatermark();
  useGameStore.setState({ gameState: null, activeSession: null, lastReflectionResult: null });
});

describe("field notebook", () => {
  it("books pressure work on the small-sided pitch and preserves the ground and opponents across reload", async () => {
    for (const q of ["receivingPressure","firstTouch","trial-CM","trial-LW","trial-RW"] as const)
      expect(questionPracticeFormat(q)).toBe("smallSided");
    for (const q of ["trial-GK","keeperHandling","trial-CB","chanceCreation"] as const)
      expect(questionPracticeFormat(q)).toBe("fullPitch");
    expect(practiceConditions("smallSided")).toContain("whether a defender closes");
    const opened = await open();
    const actors = opened.recordedFilm![0].actors.filter(actor => !actor.contextual);
    const player = actors.find(a => a.position === "LW" || a.position === "RW" || a.position === "CM") ?? actors[0];
    store().selectFieldworkSubject(player.id);
    expect(store().markEyeTestObservation(markFor(player.id,2))).toBe(true);
    store().completeFieldworkPassage(opened.id,0);
    expect(store().finishFieldwork(player.id)).toBe(true);
    const position = resolvePlayerEntity(store().gameState!,player.id)!.player.position;
    const question = position === "LW" ? "trial-LW" : position === "RW" ? "trial-RW" : position === "CM" ? "trial-CM" : "receivingPressure";
    store().setFollowUpQuestion(player.id,question);
    const state = store().gameState!;
    expect(state.followUpQuestions?.[player.id]?.question).toBe(question);
    const match = questionPracticeFormat(question);
    const opponent = getReturnMatchOpponents(state,player.id)[match]!;
    const request:Activity = {type:"followUpSession",targetId:player.id,slots:1,description:"Return against "+opponent.name,
      scoutingQuestionId:"pressure",fieldVisitReturn:{sourceSessionId:opened.id,match},attendPersonally:true};
    const day = fieldworkDays(state,request,state.reflectionJournal[opened.id])[0];
    store().scheduleActivity(request,day);
    await saveGame(2,"Pressure return",store().gameState!);
    const restored = (await loadGame(2))!;
    const booking = restored.schedule.activities[day]!;
    expect(booking.fieldVisitReturn).toEqual({sourceSessionId:opened.id,match:"smallSided"});
    expect(booking.returnOpponent?.clubId).toBe(opponent.clubId);
    expect(booking.observationGround!.playersPerSide).toBeLessThan(11);
    expect(booking.groundRoster).toContain(player.id);
    expect(restored.followUpQuestions![player.id].latest).toBeUndefined();
  },30000);

  it("settles one field passage with zero claims and books a named ordinary return exactly once after reload", async () => {
    const opened = await open();
    const subject = opened.recordedFilm![0].actors.find(actor => !actor.contextual)!;
    expect(opened.fieldwork?.subjectId).toBeUndefined();
    expect(store().finishFieldwork(null)).toBe(false);
    store().selectFieldworkSubject(subject.id);
    store().completeFieldworkPassage("another session", 0);
    expect(store().finishFieldwork(null)).toBe(false);
    store().completeFieldworkPassage(opened.id, 0);
    expect(store().gameState!.activeObservationSession?.fieldwork).toMatchObject({ subjectId: subject.id, completedPassages: [0] });
    expect(store().finishFieldwork(null)).toBe(true);
    const state = store().gameState!;
    const entry = state.reflectionJournal[opened.id];
    expect(entry.fieldworkRoster).toContain(subject.id);
    expect(entry.eyeTestMarks).toEqual([]);
    expect(entry.eyeTestClips).toEqual([]);
    expect(entry.evidenceCards).toEqual([]);
    expect(entry.observationIds).toEqual([]);
    const activity = { type: "followUpSession" as const, targetId: subject.id, slots: 1, description: "Watch the player again",
      fieldVisitReturn: { sourceSessionId: opened.id, match: "fullPitch" as const } };
    store().keepFieldworkPlan(opened.id, activity);
    store().keepFieldworkPlan(opened.id, activity);
    expect(store().gameState!.fieldworkPlans).toHaveLength(1);
    await saveGame(2, "Fieldwork appointment", store().gameState!);
    const restored = (await loadGame(2))!;
    useGameStore.setState({ gameState: restored });
    expect(restored.fieldworkPlans).toEqual([{ sessionId: opened.id, activity }]);
    const [day, spare] = fieldworkDays(restored, activity, entry);
    const request = { ...activity, fieldworkPlanId: opened.id };
    store().scheduleActivity({ ...request, targetId: "unidentified" }, day);
    expect(store().gameState!.schedule.activities[day]).toBeNull();
    store().scheduleActivity(request, day);
    store().scheduleActivity(request, spare);
    const booking = store().gameState!.schedule.activities[day]!;
    expect(booking.fieldVisitReturn).toEqual(activity.fieldVisitReturn);
    expect(booking.groundRoster).toContain(subject.id);
    expect(store().gameState!.schedule.activities[spare]).toBeNull();
    expect(store().gameState!.fieldworkPlans).toEqual([]);
    restoreReturningWatch("followUpSession", [{ playerId: subject.id, name: subject.name, position: subject.position }],
      subject.id, { activityInstanceId: getInteractiveActivityCompletionKey(booking, day) });
    const next = store().activeSession!;
    expect(next.mode).toBe("fullObservation");
    expect(next.phases).toHaveLength(2);
    expect(next.fieldwork?.subjectId).toBe(subject.id);
    expect(next.watchSourceId).not.toBe(opened.watchSourceId);
    expect(next.eyeTestFollowUp).toBeUndefined();
  }, 60_000);

  it("defers a Friday fieldwork choice past a full weekend and can book the following Monday", async () => {
    const opened = await open();
    useGameStore.setState({ activeSession: { ...opened, watchedDayIndex: 4 } });
    store().completeFieldworkPassage(opened.id, 0);
    expect(store().finishFieldwork(null)).toBe(true);
    const state = store().gameState!;
    const visit = state.reflectionJournal[opened.id];
    expect(visit).toMatchObject({ season: state.currentSeason, week: state.currentWeek, watchedDayIndex: 4 });
    const weekend = state.schedule.activities.map((_, index) => index < 4 ? null : {
      type: "study" as const, slots: 1, description: "Already booked",
    });
    useGameStore.setState({ gameState: { ...state, schedule: { ...state.schedule, activities: weekend } } });
    const activity = { type: "study" as const, slots: 1, description: "Study" };
    store().keepFieldworkPlan(opened.id, activity);
    const plan = { ...activity, fieldworkPlanId: opened.id };
    expect(fieldworkDays(store().gameState!, activity, visit)).toEqual([]);
    store().scheduleActivity(plan, 0);
    const deferred = store().gameState!;
    expect(deferred.schedule.activities[0]).toBeNull();
    expect(deferred.fieldworkPlans?.map(item => item.sessionId)).toEqual([opened.id]);
    useGameStore.setState({ gameState: { ...deferred, currentWeek: deferred.currentWeek + 1,
      schedule: { ...deferred.schedule, activities: weekend.map(() => null) } } });
    expect(fieldworkDays(store().gameState!, activity, visit)[0]).toBe(0);
    store().scheduleActivity(plan, 0);
    expect(store().gameState!.schedule.activities[0]).toMatchObject(plan);
    expect(store().gameState!.fieldworkPlans).toEqual([]);
  }, 30_000);

  it("finishes a marked passage without requiring an interpretation or revealing unwatched phases", async () => {
    const opened = await open();
    const subject = opened.recordedFilm![0].actors.find(actor => !actor.contextual)!;
    const fact = resolveEyeTestFact(opened, 0, 0, subject.id)!;
    expect(store().markEyeTestObservation({ playerId: subject.id, phaseIndex: 0, frameIndex: 0, factId: fact.id,
      confidence: "tentative", reaction: "needs_more_data", interpretation: "noConclusion", nextTest: "" })).toBe(true);
    store().completeFieldworkPassage(opened.id, 0);
    expect(store().finishFieldwork(null)).toBe(true);
    const entry = store().gameState!.reflectionJournal[opened.id];
    expect(entry.eyeTestMarks).toHaveLength(1);
    expect(entry.eyeTestClips?.map(clip => clip.id)).toEqual([opened.recordedFilm![0].id]);
    expect(reviewEyeTestFollowUp(opened)).toBeUndefined();
  }, 30_000);

  it.each([0, 1])("records only attended passage %i when the other passage was skipped or just opened", async watched => {
    const opened = await open();
    const movies = opened.recordedFilm!;
    const hidden = movies[1 - watched].actors.find(actor => !actor.contextual)!;
    const recordedFilm = movies.map((clip, index) => index !== watched ? clip : { ...clip,
      actors: clip.actors.map(actor => actor.id === hidden.id ? { ...actor, contextual: true as const } : actor) });
    useGameStore.setState({ activeSession: { ...opened, recordedFilm } });
    if (watched === 0) store().completeFieldworkPassage(opened.id, 0);
    store().advanceSessionPhase();
    expect(store().activeSession?.currentPhaseIndex).toBe(1);
    if (watched === 1) store().completeFieldworkPassage(opened.id, 1);
    expect(store().finishFieldwork(null)).toBe(true);
    const state = store().gameState!;
    const entry = state.reflectionJournal[opened.id];
    expect(entry.attendedPassages).toEqual([watched]);
    expect(entry.fieldworkRoster).not.toContain(hidden.id);
    expect(entry.eyeTestClips).toEqual([]);
    expect(entry.observationIds).toEqual([]);
    expect(state.completedInteractiveSessions).toContain(opened.activityInstanceId ?? opened.id);
  }, 30_000);
  it("retains the original five-stop film and mark when loading a career that predates physical recordings", async () => {
    const opened = await open();
    const oldSession = { ...opened };
    delete oldSession.recordedFilm;
    useGameStore.setState({ activeSession: oldSession, gameState: { ...store().gameState!, activeObservationSession: oldSession } });
    const original = getEyeTestPossession(oldSession, 0)!;
    expect(original.clip.v).toBe(1);
    const player = oldSession.players[0].playerId;
    const input = markFor(player, 2);
    expect(store().markEyeTestObservation(input)).toBe(true);
    await saveGame(2, "Original observation", store().gameState!);
    const stored = await loadGame(2);
    useGameStore.setState({ gameState: null, activeSession: null });
    store().loadGame(stored!);
    const restored = store().activeSession!;
    expect(restored.eyeTestMarks![0]).toMatchObject({ factId: input.factId, frameIndex: 2, clipId: original.clip.id });
    const archived = getEyeTestPossession(restored, 0)!;
    expect(archived.frames).toEqual(original.frames);
    expect(eyeTestFrameAt(archived, 7.9)).toEqual(original.frames[3]);
    expect(eyeTestFrameAt(archived, 2.8)).toEqual(original.frames[1]);
  }, 30_000);

  it("retired recorder settings cannot enroll new careers under an old environment flag", () => {
    vi.stubEnv("NEXT_PUBLIC_OBSERVATION_RECORDING_VERSION", "3");
    try {
      expect("setContactRecordingEnabled" in store()).toBe(false);
    } finally { vi.unstubAllEnvs(); }
  });

  it("reopens an internal career under rollback, preserving its exact mark and backward seek", async () => {
    vi.stubEnv("NEXT_PUBLIC_OBSERVATION_RECORDING_VERSION", "3");
    try {
      const session = await open("tutorial", "contact-recording-reload");
      const film = getEyeTestPossession(session, 0)!;
      expect(film.clip.v).toBe(3);
      expect(store().gameState!.observationRecordingVersion).toBe(3);
      const actor = film.clip.actors.find(shirt => !shirt.contextual)!;
      const before = eyeTestFrameAt(film, 3.199);
      const fact = before.facts[actor.id];
      const input: EyeTestMarkInput = { ...markFor(actor.id, 1), atSeconds: before.seconds, factId: fact.id,
        interpretation: "noConclusion", cameraAngle: "wide", cameraTargetId: null };
      expect(store().markEyeTestObservation({ ...input, cameraTargetId: "unknown-shirt" })).toBe(false);
      expect(store().markEyeTestObservation(input)).toBe(true);
      await saveGame(2, "Internal watch", store().gameState!);
      const stored = await loadGame(2);
      vi.stubEnv("NEXT_PUBLIC_OBSERVATION_RECORDING_VERSION", "2");
      useGameStore.setState({ gameState: null, activeSession: null });
      store().loadGame(stored!);
      const restored = store().activeSession!;
      const archive = getEyeTestPossession(restored, 0)!;
      expect(archive.clip).toEqual(film.clip);
      expect(restored.eyeTestMarks![0]).toMatchObject({ atSeconds: 3.15, cameraAngle: "wide", cameraTargetId: null, factId: fact.id });
      expect(archivedCameraTarget(restored.eyeTestMarks![0])).toBeNull();
      expect(archivedCameraTarget({ playerId: actor.id })).toBe(actor.id);
      expect(archivedCameraTarget()).toBeNull();
      expect(archive.frames).toEqual(film.frames);
      expect(sampleTouchlineFilm(archive, 7.9)).toEqual(sampleTouchlineFilm(film, 7.9));
      expect(eyeTestFrameAt(archive, 3.199)).toEqual(before);
      finishWatch();
      store().endObservationSession(actor.id);
      const entry = store().gameState!.reflectionJournal[session.id];
      expect(entry.eyeTestClips![0].v).toBe(3);
      expect(entry.eyeTestMarks![0].factId).toBe(fact.id);
    } finally {
      vi.unstubAllEnvs();
    }
  }, 30_000);

  it("restores marks and their actual frames, lets the scout pick a lead and quotes only the cited mark", async () => {
    const s = await open();
    const originalLead = store().gameState!.openingCase!.playerId;
    const alternate = s.players.find(p => p.playerId !== originalLead)!.playerId;
    const input = markFor(alternate);
    expect(buildSessionEvidenceCards(s)).toEqual([]);
    // The Insight dispatcher must not search future scripted moments for unmarked prospects.
    const world = store().gameState!;
    const players = Object.fromEntries(Object.values(world.unsignedYouth).map(y => [y.player.id, y.player]));
    const insightContext = { session: s, scout: world.scout, players, week: world.currentWeek, season: world.currentSeason };
    expect(executeInsightAction("diamondInTheRough", insightContext, createRNG("scope"), false))
      .toMatchObject({ success: false, narrative: "Save a mark on the player you want to review." });
    expect(store().markEyeTestObservation({ ...input, factId: "another passage" })).toBe(false);
    expect(store().markEyeTestObservation({ ...input, phaseIndex: 1 })).toBe(false);
    expect(store().markEyeTestObservation({ ...input, playerId: "unknown-shirt" })).toBe(false);
    const originalFilm = getEyeTestPossession(s, 0);
    expect(store().markEyeTestObservation(input)).toBe(true);
    const markedContext = { ...insightContext, session: store().activeSession! };
    const gated = executeInsightAction("secondLook", markedContext, createRNG("scope"), false);
    expect(gated.success).toBe(false);
    expect(gated.discoveredPlayerId).toBeUndefined();
    expect(executeInsightAction("theVerdict", markedContext, createRNG("scope"), false).reportQualityBonus).toBeGreaterThan(0);
    const first = buildSessionEvidenceCards(store().activeSession!)[0];
    const earned = store().activeSession!.insightPointsEarned;
    expect(store().markEyeTestObservation({ ...input, confidence: "robust" })).toBe(true);
    const changed = buildSessionEvidenceCards(store().activeSession!);
    expect(changed).toHaveLength(1);
    expect(changed[0].confidence).toBe(first.confidence);
    expect(changed[0].eyeTestMark?.confidence).toBe("robust");
    expect(store().markEyeTestObservation(markFor(originalLead))).toBe(true);
    expect(store().activeSession!.insightPointsEarned).toBe(earned);
    await saveGame(2, "Halfway through the watch", store().gameState!);
    const saved = await loadGame(2);
    expect(saved?.activeObservationSession?.eyeTestMarks).toHaveLength(2);
    store().loadGame(saved!);
    expect(buildSessionEvidenceCards(store().activeSession!)).toHaveLength(2);
    finishWatch();
    store().endObservationSession(alternate);
    const state = store().gameState!;
    expect(state.openingCase?.playerId).toBe(alternate);
    const repeatedFixture = { ...saved!.activeObservationSession!, id: "another-booking", startedAtWeek: state.currentWeek + 2 };
    expect(eyeTestPractice(repeatedFixture, state.reflectionJournal)).toBeUndefined();
    const entry = state.reflectionJournal[s.id];
    expect(entry.eyeTestClips).toHaveLength(1);
    expect(playEyeTestClip(entry.eyeTestClips![0])).toEqual(originalFilm);
    const card = entry.evidenceCards!.find(c => c.playerId === alternate)!;
    const observation = state.observations[entry.observationIds!.find(id => state.observations[id].playerId === alternate)!];
    expect(observation.eyeTestMarkIds).toEqual([card.id]);
    expect(observation.abilityReading).toBeUndefined();
    expect(observation.attributeReadings).toEqual([]);
    expect(entry.eyeTestMarks?.find(m => m.id === card.id)?.note).toBe(input.note);
    const unknown = getEvidenceUnknownOptions(card)[0];
    const result = buildInitialAssessment({
      evidenceCardId: card.id, claimOptionId: getEvidenceClaimOptions(card)[0].id,
      unknownOptionId: unknown.id, nextTestId: getEvidenceNextTestOptions(unknown)[0].id,
      confidence: "tentative", recommendation: "monitor",
    }, entry.evidenceCards!);
    expect(result.valid).toBe(true);
    expect(result.assessment!.witnessedMarks).toHaveLength(1);
    expect(result.assessment!.witnessedMarks![0]).toMatchObject({
      factId: input.factId, playerId: alternate, confidence: "robust", nextTest: input.nextTest,
    });
    expect(JSON.stringify(result.assessment)).not.toContain("PRIVATE");
  }, 30_000);

  it("retains an unidentified shirt on film without making a discovery or paying practice", async () => {
    const session = await open();
    const original = store().gameState!;
    const anonymous = getEyeTestPossession(session, 0)!.clip.actors.find((shirt) => shirt.contextual)!;
    const input = markFor(anonymous.id);
    expect(store().markEyeTestObservation(input)).toBe(true);
    expect(buildSessionEvidenceCards(store().activeSession!)).toEqual([]);
    expect(store().activeSession!.insightPointsEarned).toBe(0);
    finishWatch();
    store().endObservationSession();
    const state = store().gameState!;
    const journal = state.reflectionJournal[session.id];
    expect(journal.eyeTestMarks?.[0]).toMatchObject({ contextual: true, factId: input.factId });
    expect(journal.eyeTestClips).toHaveLength(1);
    expect(journal.playerIds).toEqual([]);
    expect(journal.evidenceCards).toEqual([]);
    expect(state.scout.skillXp).toEqual(original.scout.skillXp);
    expect(state.openingCase).toBeUndefined();
    expect(state.discoveryRecords).toEqual(original.discoveryRecords);
  }, 30_000);

  it("rebooks the Irwell prospect against a fresh club at Wharf Bank for one planner day", async () => {
    vi.stubEnv("NEXT_PUBLIC_OBSERVATION_RECORDING_VERSION", "3");
    try {
      const original = await open("tutorial", "irwell-fixture-605");
      const film = getEyeTestPossession(original, 0)!.clip;
      if (film.v !== 3 || !film.pressureReception) throw Error("Expected the ordinary opening reception");
      expect(film.ground.groundName).toBe("Wharf Bank");
      const subject = original.players.find(player => player.playerId === film.pressureReception!.receiverId)!;
      const first = markFor(subject.playerId, 2);
      expect(store().markEyeTestObservation(first)).toBe(true);
      finishWatch();
      store().endObservationSession(null);
      const state = store().gameState!;
      const firstMark = state.reflectionJournal[original.id].eyeTestMarks![0];
      const invitation = { markId: firstMark.id, match: "smallSided", condition: "underPressure" } as const;
      const day = state.schedule.activities.findIndex(activity => !activity);
      const request = { type: "followUpSession", slots: 1, targetId: subject.playerId, description: "Return to Irwell", eyeTestFollowUp: invitation } as const;
      const alternative = getReturnWatchAlternative(store().getAvailableCalendarActivities(), subject.playerId)!;
      store().scheduleActivity(alternative, day);
      expect(store().gameState!.schedule.activities[day]).toMatchObject(alternative);
      store().scheduleActivity(request, day);
      expect(store().gameState!.schedule.activities[day]).toMatchObject(alternative);
      store().unscheduleActivity(day);
      store().scheduleActivity({ ...request, slots: 2 }, day);
      expect(store().gameState!.schedule.activities).toEqual(state.schedule.activities);
      store().scheduleActivity(request, day);
      const booked = store().gameState!.schedule.activities[day]!;
      const opponent = getReturnMatchOpponents(state, subject.playerId, firstMark.id).smallSided!;
      expect(booked.returnOpponent).toEqual(opponent);
      expect(booked.returnAlternative).toMatchObject(alternative);
      expect(booked.observationGround?.groundId).toBe(film.ground.groundId);
      expect(booked.observationGround?.playersPerSide).toBeLessThan(11);
      expect(booked.groundRoster).toContain(subject.playerId);
      expect(store().gameState!.schedule.activities.filter(Boolean)).toHaveLength(state.schedule.activities.filter(Boolean).length + 1);
      await saveGame(5, "Booked return to Irwell", store().gameState!);
      store().loadGame((await loadGame(5))!);
      expect(store().gameState!.schedule.activities[day]).toEqual(booked);
      store().startWeekSimulation();
      restoreReturningWatch("followUpSession", [subject], subject.playerId, {
        activityInstanceId: getInteractiveActivityCompletionKey(booked, day), returnScreen: "weekSimulation",
      });
      const visit = store().activeSession!;
      expect(visit.eyeTestFollowUp).toMatchObject({
        originalNote: first.note, originalConfidence: first.confidence, question: first.nextTest, opponent,
      });
      expect(visit.eyeTestFollowUp?.tradeoff).toContain("one planner day");
      expect(visit.eyeTestFollowUp?.tradeoff).toContain(alternative.description);
      expect(visit.recordedFilm).toHaveLength(2);
      const second = visit.recordedFilm![0];
      if (second.v !== 3 || !second.pressureReception) throw Error("Expected a new recorded return reception");
      expect(second.sourceId).not.toBe(film.sourceId);
      expect(second.pressureReception.receiverId).toBe(subject.playerId);
      const defender = second.actors.find(player => player.id === second.pressureReception!.markerId)!;
      expect(defender.id).not.toBe(film.pressureReception.markerId);
      expect(state.players[defender.id]?.clubId).toBe(opponent.clubId);
      expect(defender.contextual).toBe(true);
      expect(defender.side).not.toBe(second.actors.find(player => player.id === subject.playerId)!.side);
      expect(reviewEyeTestFollowUp(visit)?.outcome).toBe("untested");
      store().beginSession();
      const deliberate = { ...markFor(subject.playerId, 2), nextTest: "Watch him again at a slower press." };
      expect(store().markEyeTestObservation(deliberate)).toBe(true);
      const beforeBookmark = reviewEyeTestFollowUp(store().activeSession!);
      const bookmark = { ...markFor(subject.playerId, 3), interpretation: "noConclusion" as const,
        reaction: "needs_more_data" as const, confidence: "tentative" as const, nextTest: "", note: "" };
      expect(store().markEyeTestObservation(bookmark)).toBe(true);
      expect(reviewEyeTestFollowUp(store().activeSession!)).toEqual(beforeBookmark);
    } finally { vi.unstubAllEnvs(); }
  }, 30_000);

  it.each([
    { seed: "irwell-fixture-605", question: "receivingSpace", openingPhase: 0, returnPhase: 0, match: "smallSided", comparison: "uncertain", outcome: "withheld" },
    { seed: "local-scout-9", question: "defensiveLane", openingPhase: 1, returnPhase: 0, match: "fullPitch", comparison: "changed", outcome: "revised" },
    { seed: "local-scout-64", question: "looseTouch", openingPhase: 0, returnPhase: 0, match: "fullPitch", comparison: "held", outcome: "retained" },
    { seed: "local-scout-42", question: "looseTouch", openingPhase: 0, returnPhase: 1, match: "fullPitch", comparison: "uncertain", outcome: "untested" },
  ] as const)("grounds the $question prediction in two actual career sources", async (item) => {
    vi.stubEnv("NEXT_PUBLIC_OBSERVATION_RECORDING_VERSION", "3");
    try {
      const opened = await open("tutorial", item.seed);
      const subject = opened.players.find(player => player.playerId === opened.targetPlayerId)!;
      const hypothesis = { question: item.question, prediction: "Private alternative explanation." };
      for (let index = 0; index < item.openingPhase; index++) advanceWatchPassage();
      const first = { ...markFor(subject.playerId), hypothesis };
      expect(store().markEyeTestObservation({ ...first, comparedPrediction: "changed" })).toBe(false);
      expect(store().markEyeTestObservation(first)).toBe(true);
      const original = store().activeSession!;
      const sourceMark = original.eyeTestMarks![0];
      expect(sawWatchQuestion(item.question, original.recordedFilm![item.openingPhase], sourceMark)).toBe(true);
      expect(sawWatchQuestion(item.question, original.recordedFilm![item.openingPhase], { ...sourceMark, atSeconds: 0 })).toBe(false);
      const privateOnly = { ...sourceMark, interpretation: "noConclusion" as const, reaction: "needs_more_data" as const,
        confidence: "tentative" as const, note: undefined, nextTest: "" };
      expect(eyeTestPractice({ ...original, eyeTestMarks: [privateOnly] }, {})).toBeUndefined();
      finishWatch();
      store().endObservationSession(null);
      const day = store().gameState!.schedule.activities.findIndex(activity => !activity);
      store().scheduleActivity({ type: "followUpSession", targetId: subject.playerId, slots: 1, description: "Return watch",
        eyeTestFollowUp: { markId: sourceMark.id, condition: "open", match: item.match } }, day);
      const booked = store().gameState!.schedule.activities[day]!;
      expect(booked).toMatchObject({ slots: 1, type: "followUpSession", targetId: subject.playerId });
      store().startWeekSimulation();
      restoreReturningWatch("followUpSession", [subject], subject.playerId, {
        activityInstanceId: getInteractiveActivityCompletionKey(booked, day), returnScreen: "weekSimulation",
      });
      store().beginSession();
      for (let index = 0; index < item.returnPhase; index++) advanceWatchPassage();
      const visit = store().activeSession!;
      expect(visit.eyeTestFollowUp?.hypothesis).toEqual(hypothesis);
      expect(visit.watchSourceId).not.toBe(original.watchSourceId);
      const fixture = { ...visit, recordedFilm: undefined, eyeTestFollowUp: { ...visit.eyeTestFollowUp!, hypothesis: undefined } };
      const differentPrediction = { ...fixture, eyeTestFollowUp: { ...fixture.eyeTestFollowUp, viewpoint: "goalEnd" as const,
        hypothesis: { question: "receivingSpace" as const, prediction: "Opposite expectation" } } };
      expect(recordEyeTestFilm(fixture, booked.observationGround!, undefined, [], undefined, 3).recordedFilm).toEqual(
        recordEyeTestFilm(differentPrediction, booked.observationGround!, undefined, [], undefined, 3).recordedFilm);
      expect(store().markEyeTestObservation({ ...markFor(subject.playerId, 0), comparedPrediction: item.comparison })).toBe(true);
      expect(reviewEyeTestFollowUp(store().activeSession!)?.outcome).toBe("untested");
      expect(store().markEyeTestObservation({ ...markFor(subject.playerId), comparedPrediction: item.comparison })).toBe(true);
      const observed = store().activeSession!;
      const review = reviewEyeTestFollowUp(observed);
      const expectedMarks = item.outcome === "untested" ? [] : [observed.eyeTestMarks!.at(-1)!.id];
      expect(review).toMatchObject({ outcome: item.outcome, hypothesis, markIds: expectedMarks });
      expect(reviewEyeTestFollowUp({ ...observed, watchSourceId: original.watchSourceId })?.outcome).toBe("untested");
      expect(reviewEyeTestFollowUp({ ...observed, eyeTestFollowUp: { ...observed.eyeTestFollowUp!, condition: "repeatEffort" } })?.outcome).toBe("untested");
      const card = buildSessionEvidenceCards(observed).at(-1)!;
      const unknown = getEvidenceUnknownOptions(card)[0];
      const assessment = buildInitialAssessment({ evidenceCardId: card.id, claimOptionId: getEvidenceClaimOptions(card)[0].id,
        unknownOptionId: unknown.id, nextTestId: getEvidenceNextTestOptions(unknown)[0].id,
        confidence: "tentative", recommendation: "monitor" }, [card]);
      expect(assessment.assessment!.witnessedMarks![0]).not.toHaveProperty("comparedPrediction");
      finishWatch();
      store().endObservationSession(null);
      await saveGame(5, "Two visits", store().gameState!);
      const saved = (await loadGame(5))!;
      expect(saved.reflectionJournal[opened.id].eyeTestMarks![0].hypothesis).toEqual(hypothesis);
      expect(saved.reflectionJournal[visit.id].eyeTestFollowUp).toMatchObject(review!);
      const nextBooking = plannedEyeTest(saved, booked, subject.playerId)!;
      expect(visit.eyeTestFollowUp?.repeatVisit).toBeUndefined();
      expect(nextBooking.repeatVisit).toBe(true);
      const later = { ...fixture, eyeTestFollowUp: nextBooking };
      const companionFamilies = new Set<string>();
      for (let week = 2; week <= 10; week++) {
        const newFixture = { ...later, startedAtWeek: week, watchSourceId: visit.watchSourceId + "/week/" + week };
        const recording = recordEyeTestFilm(newFixture, booked.observationGround!, undefined, [], undefined, 3).recordedFilm![1];
        if (recording.v !== 3) throw Error("Expected a physical return watch");
        companionFamilies.add(recording.family);
      }
      expect(companionFamilies.size).toBeGreaterThan(1);
    } finally { vi.unstubAllEnvs(); }
  }, 30_000);

  it("spends a real Planner day testing the original question, and preserves the untested outcome", async () => {
    const opening = await open();
    const target = opening.players[1];
    const originalFilm = getEyeTestPossession(opening, 0)!;
    expect(originalFilm.clip.v).toBe(2);
    const atSeconds = 3.35;
    const recorded = eyeTestFrameAt(originalFilm, atSeconds);
    const fact = recorded.facts[target.playerId];
    const first = { ...markFor(target.playerId, 1), atSeconds, factId: fact.id, cameraAngle: "goalEnd" as const, cameraTargetId: target.playerId,
      interpretation: fact.classifications.find(c => c !== "noConclusion") ?? "noConclusion" as const };
    expect(store().markEyeTestObservation({ ...first, atSeconds: 3.7 })).toBe(false);
    expect(store().markEyeTestObservation({ ...first, frameIndex: 2 })).toBe(false);
    store().markEyeTestObservation(first);
    finishWatch();
    store().endObservationSession(null);
    const state = store().gameState!;
    const mark = state.reflectionJournal[opening.id].eyeTestMarks![0];
    const followUp = { markId: mark.id, condition: "open" as const };
    const day = state.schedule.activities.findIndex((activity) => !activity);
    store().scheduleActivity({ type: "followUpSession", slots: 1, targetId: target.playerId,
      description: "Retest the movement in another passage", eyeTestFollowUp: followUp }, day);
    const booking = store().gameState!.schedule.activities[day]!;
    expect(booking.eyeTestFollowUp).toEqual(followUp);
    expect(store().gameState!.schedule.activities.filter(Boolean).length).toBe(state.schedule.activities.filter(Boolean).length + 1);
    store().startWeekSimulation();
    const activityInstanceId = getInteractiveActivityCompletionKey(booking, day);
    restoreReturningWatch("followUpSession", [target], target.playerId, { activityInstanceId, returnScreen: "weekSimulation" });
    const session = store().activeSession!;
    expect(session.mode).toBe("fullObservation");
    expect(session.eyeTestFollowUp?.question).toBe(mark.nextTest);
    expect(session.watchedDayIndex).toBe(day);
    const returnPlan = session.eyeTestFollowUp!;
    expect(returnPlan.opponent?.name).toBe(state.clubs[returnPlan.opponent!.clubId].name);
    expect(session.watchSourceId).toContain([returnPlan.match, returnPlan.opponent!.clubId].join(":"));
    store().beginSession();
    expect(reviewEyeTestFollowUp(store().activeSession!)).toMatchObject({ outcome: "untested", markIds: [] });
    const input = markFor(target.playerId);
    store().markEyeTestObservation(input);
    const observed = store().activeSession!;
    expect(reviewEyeTestFollowUp({ ...observed, watchSourceId: session.eyeTestFollowUp!.originalSource })?.outcome).toBe("untested");
    expect(reviewEyeTestFollowUp({ ...observed, eyeTestFollowUp: { ...session.eyeTestFollowUp!, condition: "repeatEffort" } })?.outcome).toBe("untested");
    advanceWatchPassage();
    expect(store().markEyeTestObservation(markFor(target.playerId, 3))).toBe(true);
    finishWatch();
    store().endObservationSession();
    const completed = store().gameState!;
    const review = completed.reflectionJournal[session.id].eyeTestFollowUp!;
    expect(review.outcome).not.toBe("untested");
    expect(review.markIds).toHaveLength(2);
    expect(review.markId).toBe(mark.id);
    expect(completed.completedInteractiveSessions).toContain(activityInstanceId);
    const cards = reportCardsForPlayer(completed.reflectionJournal, target.playerId);
    const [supportId, challengeId] = review.markIds;
    const comparison = { originalId: mark.id, supportId, challengeId, verdict: "revised", revisedRead: "pressureResponse" } as const;
    const base = completed.reflectionJournal[opening.id].evidenceCards!.find(card => card.id === mark.id)!;
    const unknown = getEvidenceUnknownOptions(base)[0];
    const assessment = {
      evidenceCardId: base.id, claimOptionId: getEvidenceClaimOptions(base)[0].id,
      unknownOptionId: unknown.id, nextTestId: getEvidenceNextTestOptions(unknown)[0].id,
      recommendation: "monitor", confidence: "tentative",
    } as const;
    const alone = buildInitialAssessment(assessment, cards).assessment!;
    const paired = buildInitialAssessment({ ...assessment, frameComparison: comparison }, cards).assessment!;
    expect(paired.score).toEqual(alone.score);
    expect(paired.evidenceIds).toEqual(alone.evidenceIds);
    expect(fileFrameComparison({ ...comparison, challengeId: supportId }, cards, target.playerId)).toBeUndefined();
    expect(fileFrameComparison({ ...comparison, originalId: supportId, supportId: challengeId, challengeId: undefined },
      cards, target.playerId)).toBeUndefined();
    expect(fileFrameComparison(comparison, cards, "some-other-player")).toBeUndefined();
    expect(buildInitialAssessment({ ...assessment, frameComparison: { ...comparison, challengeId: "unseen" } }, cards).valid).toBe(false);
    expect(fileFrameComparison({ originalId: mark.id, challengeId, verdict: "open" }, cards, target.playerId)).toMatchObject({ verdict: "open" });
    store().selectPlayer(target.playerId);
    store().submitReport("note", alone.generatedSummary, [], [], undefined, { ...assessment, frameComparison: comparison });
    const filed = Object.values(store().gameState!.reports).find(report => report.playerId === target.playerId)!;
    expect(filed.evidenceAssessment!.frameComparison).toMatchObject({
      original: { id: mark.id }, support: { id: supportId }, challenge: { id: challengeId }, revisedRead: "pressureResponse",
    });
    const still = filed.evidenceAssessment!.frameComparison!.challenge!.still!;
    expect(filed.evidenceAssessment!.frameComparison!.challenge!.observedAt?.dayIndex).toBe(day);
    expect(still.attackingSide).toBe("light");
    expect(still.shirts.some(shirt => shirt.selected)).toBe(true);
    expect(JSON.stringify(filed.evidenceAssessment)).not.toContain("PRIVATE");
    const filedFilm = filed.evidenceAssessment!.filedFilm!;
    const original = filed.evidenceAssessment!.frameComparison!.original;
    expect(original).toMatchObject({ atSeconds, cameraAngle: "goalEnd", cameraTargetId: target.playerId, still: { viewpoint: "goalEnd" }, description: fact.description });
    expect(original.still?.ball).toEqual(projectEyeTestPoint(recorded.ball, "goalEnd"));
    expect(illustrateFrame(original, completed.reflectionJournal)).toEqual(original);
    expect(filedFilm.filter(clip => clip.id === original.clipId)).toHaveLength(1);
    expect(filedFilm.find(clip => clip.id === original.clipId)).toEqual(originalFilm.clip);
    const game = store().gameState!;
    // A filed passage must survive loss of even the complete original notebook entry.
    const compacted = { ...game, reflectionJournal: { ...game.reflectionJournal } };
    delete compacted.reflectionJournal[opening.id];
    await saveGame(4, "Tested from the planner", compacted);
    const restored = (await loadGame(4))!;
    expect(restored.reflectionJournal[session.id].eyeTestFollowUp).toEqual(review);
    expect(restored.reports[filed.id].evidenceAssessment?.frameComparison).toEqual(filed.evidenceAssessment?.frameComparison);
    const retained = playerFilmNotebook(restored.reflectionJournal, Object.values(restored.reports), new Set([target.playerId]), restored.scout.id);
    const row = retained.find(row => row.mark.id === original.id)!;
    expect(row.inNotebook).toBe(false);
    expect(eyeTestFrameAt(playEyeTestClip(row.clip!), atSeconds)).toEqual(recorded);
    expect(recordedFilmForSource(restored, opening.watchSourceId!)).toContainEqual(originalFilm.clip);
    expect(earlierNamedPassage(target.playerId, session.id, session.watchSourceId!, restored.scout.id, {}, restored.reports)?.clip).toEqual(originalFilm.clip);
    expect(earlierNamedPassage(target.playerId, session.id, session.watchSourceId!, "different-scout", {}, restored.reports)).toBeUndefined();
    const damaged = { ...restored.reports[filed.id], evidenceAssessment: {
      ...restored.reports[filed.id].evidenceAssessment!,
      filedFilm: [null, { v: 99, id: original.clipId }],
    } } as unknown as typeof filed;
    const textOnly = playerFilmNotebook({}, [damaged], new Set([target.playerId]), restored.scout.id);
    expect(textOnly.find(entry => entry.mark.id === original.id)).toMatchObject({ mark: { description: fact.description }, clip: undefined });
    expect(recordedFilmForSource({ reports: { damaged }, reflectionJournal: {} }, opening.watchSourceId!)).toEqual([]);
    expect(playerFilmNotebook({}, [{ ...filed, scoutId: "another-scout" }], new Set([target.playerId]), restored.scout.id)).toEqual([]);
    // Opening an alias for the very same source after compaction cannot make a fresh visit.
    const repeat = { ...opening, id: "other-camera-session", state: "reflection" as const,
      eyeTestMarks: [row.mark], evidenceDecisions: { [row.mark.id]: { cueId: row.mark.id, classification: row.mark.interpretation } } };
    useGameStore.setState({ gameState: restored, activeSession: repeat, sessionReturnScreen: "calendar", lastReflectionResult: null });
    store().endObservationSession();
    const screened = store().gameState!;
    expect(screened.observations).toEqual(restored.observations);
    expect(screened.scout.skillXp).toEqual(restored.scout.skillXp);
    expect(screened.scout.insightState).toEqual(restored.scout.insightState);
    expect(screened.reflectionJournal[repeat.id]).toBeUndefined();
  }, 30_000);

  it("lets a returning scout recommend someone other than the contact's named lead", async () => {
    const s = await open("dynamic", "field-notebook-veteran");
    expect(s.mode).toBe("fullObservation");
    const state = store().gameState!;
    const original = state.openingCase!.playerId;
    expect(state.veteranPrologue).toBeDefined();
    const alternate = s.players.find((player) => player.playerId !== original)!.playerId;
    expect(store().markEyeTestObservation(markFor(alternate))).toBe(true);
    finishWatch();
    store().endObservationSession(alternate);
    const finished = store().gameState!;
    expect(finished.openingCase?.playerId).toBe(alternate);
    expect(finished.veteranPrologue).toBeUndefined();
    expect(finished.reflectionJournal[s.id].evidenceCards?.map(c => c.playerId)).toEqual([alternate]);
  }, 30_000);

  it("finishes an unmarked watch without adding a player, evidence, skill XP or insight", async () => {
    const s = await open();
    const before = store().gameState!;
    finishWatch();
    expect(store().lastReflectionResult?.gutFeelingCandidate).toBeNull();
    store().endObservationSession();
    const after = store().gameState!;
    expect(after.openingCase).toBeUndefined();
    expect(store().currentScreen).toBe("calendar");
    expect(after.observations).toEqual(before.observations);
    expect(after.discoveryRecords).toEqual(before.discoveryRecords);
    expect(after.scout.skillXp).toEqual(before.scout.skillXp);
    expect(after.scout.insightState?.points ?? 0).toBe(before.scout.insightState?.points ?? 0);
    expect(after.reflectionJournal[s.id].eyeTestClips).toEqual([]);
    expect(after.reflectionJournal[s.id].playerIds).toEqual([]);
  }, 30_000);

  it("keeps a two-visit Irwell report replayable after the source decision comes due across three live career weeks", async () => {
    vi.stubEnv("NEXT_PUBLIC_OBSERVATION_RECORDING_VERSION", "3");
    try {
      const opening = await open("tutorial", "irwell-fixture-605", irwellPortraits);
      const film = getEyeTestPossession(opening, 0)!.clip;
      if (film.v !== 3 || !film.pressureReception) throw Error("Expected the opening Irwell visit");
      const player = opening.players.find(subject => subject.playerId === film.pressureReception!.receiverId)!;
      const ledger = store().gameState!.playerPortraits;
      const identityId = "person:v1:" + player.playerId;
      const reservation = irwellPortraits.reservations[identityId];
      const binding = reservation?.binding;
      if (!binding) throw Error("Expected the dated Irwell portrait binding");
      expect(ledger?.reservations[identityId]).toEqual(reservation);
      const appearance = filmPortraitAppearance(ledger, player.playerId, player.age);
      if (!appearance) throw Error("Expected the named prospect's bound portrait to have a film sample");
      expect(Object.keys(appearance).sort()).toEqual(["cut", "hair", "skin"]);
      expect(filmSkinPalette[appearance.skin]).toBeDefined();
      expect(filmHairPalette[appearance.hair]).toBeDefined();
      expect([0, 1, 2]).toContain(appearance.cut);
      const checkIdentity = (clip: EyeTestClipV3) => {
        expect(clip.actors.find(actor => actor.id === player.playerId)).toMatchObject({ appearance });
        const contextual = clip.actors.filter(actor => actor.contextual);
        expect(contextual.length).toBeGreaterThan(0);
        expect(contextual.every(actor => !Object.hasOwn(actor, "appearance"))).toBe(true);
      };
      checkIdentity(film);
      expect(store().markEyeTestObservation(markFor(player.playerId, 2))).toBe(true);
      finishWatch();
      store().endObservationSession(player.playerId);
      const beforeChoice = store().gameState!;
      const contactId = beforeChoice.openingCase!.sourceContactId!;
      const rapport = beforeChoice.contacts[contactId].relationship;
      store().resolveOpeningDiscoveryChoice("protect");
      const initial = store().gameState!;
      const decisionId = initial.openingCase!.decisionId!;
      expect(initial.contacts[contactId].relationship).toBe(Math.min(100, rapport + 3));
      const original = initial.reflectionJournal[opening.id].evidenceCards![0];
      const unknown = getEvidenceUnknownOptions(original)[0];
      const firstRead = {
        evidenceCardId: original.id, claimOptionId: getEvidenceClaimOptions(original)[0].id,
        unknownOptionId: unknown.id, nextTestId: getEvidenceNextTestOptions(unknown)[0].id,
        confidence: "tentative" as const,
      };
      store().selectPlayer(player.playerId);
      store().submitReport("note", "", [], [], undefined, { ...firstRead, recommendation: "pass" });
      const privatePass = Object.values(store().gameState!.reports).find(row => row.playerId === player.playerId)!;
      expect(privatePass).toMatchObject({ revision: 1, recommendedAction: "pass" });
      expect(privatePass.briefId).toBeUndefined();
      const day = initial.schedule.activities.findIndex(item => !item);
      store().scheduleActivity({ type: "followUpSession", slots: 1, targetId: player.playerId, description: "Return to Irwell",
        eyeTestFollowUp: { markId: original.id, condition: "underPressure", match: "smallSided" } }, day);
      const booked = store().gameState!.schedule.activities[day]!;
      store().startWeekSimulation();
      restoreReturningWatch("followUpSession", [player], player.playerId, {
        activityInstanceId: getInteractiveActivityCompletionKey(booked, day), returnScreen: "weekSimulation",
      });
      const returned = store().activeSession!;
      const returnFilm = returned.recordedFilm?.[0];
      if (returnFilm?.v !== 3) throw Error("Expected an independent recorded return");
      checkIdentity(returnFilm);
      expect(returnFilm.actors.find(actor => actor.id === returnFilm.pressureReception?.markerId)).toMatchObject({ contextual: true });
      store().beginSession();
      expect(store().markEyeTestObservation(markFor(player.playerId, 2))).toBe(true);
      finishWatch();
      store().endObservationSession();
      const second = store().gameState!.reflectionJournal[returned.id].evidenceCards![0];
      store().selectPlayer(player.playerId);
      store().submitReport("note", "", [], [], undefined, { ...firstRead, secondEvidenceCardId: second.id, recommendation: "monitor" });
      const filed = Object.values(store().gameState!.reports).filter(report => report.playerId === player.playerId);
      expect(filed).toHaveLength(2);
      const report = filed.find(row => row.supersedesReportId === privatePass.id)!;
      expect(report).toMatchObject({ revision: 2, caseId: privatePass.caseId, recommendedAction: "monitor" });
      expect([report.briefId, report.intendedClubId, report.creditedClientClubId]).toEqual([undefined, undefined, undefined]);
      expect(filed.find(row => row.id === privatePass.id)).toEqual(privatePass);
      const assessment = report.evidenceAssessment!;
      expect(assessment.witnessedMarks?.map(item => item.id)).toEqual([original.id, second.id]);
      expect(assessment.filedFilm).toHaveLength(2);
      const scheduledIds = Object.values(store().gameState!.consequenceState.consequences)
        .filter(row => row.decisionId === decisionId && row.status === "pending").map(row => row.id);
      expect(scheduledIds.length).toBeGreaterThan(0);
      for (let week = 0; week < 3; week++) {
        const previous = store().gameState!.currentWeek;
        if (!store().weekSimulation) store().startWeekSimulation();
        await store().fastForwardWeek();
        expect(store().gameState!.currentWeek).toBe(previous + 1);
      }
      const later = store().gameState!;
      expect(scheduledIds.some(id => later.consequenceState.consequences[id]?.status === "applied")).toBe(true);
      const saved = await saveGame(4, "Irwell after three weeks", later);
      expect(await db.saves.get(4)).toMatchObject({ schemaVersion: saved.schemaVersion, compressedState: expect.any(Uint8Array) });
      const restored = (await loadGame(4))!;
      expect(restored.playerPortraits?.reservations[identityId]).toEqual(reservation);
      expect(restored.playerPortraits?.faceOwners[binding.canonicalFaceSha256]).toBe(identityId);
      expect(restored.reports[privatePass.id]).toEqual(privatePass);
      const firstFiled = restored.reports[privatePass.id].evidenceAssessment!.filedFilm!;
      expect(firstFiled.map(clip => clip.id)).toEqual([film.id]);
      if (firstFiled[0].v !== 3) throw Error("Expected the original internal film");
      checkIdentity(firstFiled[0]);
      const archive = restored.reports[report.id].evidenceAssessment!;
      expect(archive).toEqual(assessment);
      expect(archive.filedFilm!.map(clip => clip.id)).toEqual([film.id, returnFilm.id]);
      for (const clip of archive.filedFilm!) {
        if (clip.v !== 3) throw Error("Expected both original internal recordings");
        checkIdentity(clip);
      }
      const retained = playerFilmNotebook({}, [restored.reports[report.id]], new Set([player.playerId]), restored.scout.id);
      expect(retained.map(item => item.mark.id)).toEqual([original.id, second.id]);
      for (const item of retained) {
        const frame = eyeTestFrameAt(playEyeTestClip(item.clip!), item.mark.atSeconds ?? item.mark.frameIndex * 2);
        expect(frame.facts[player.playerId].id).toBe(item.mark.factId);
      }
    } finally { vi.unstubAllEnvs(); }
  }, 90_000);

  it("archives an unsupported interpretation as an open question and honors declining a lead", async () => {
    const s = await open();
    const input = markFor(s.players[0].playerId);
    const fact = resolveEyeTestFact(s, 0, input.frameIndex, input.playerId)!;
    const unsupported = (["physicalRepeatability", "technicalExecution", "preReceiveDecision"] as const)
      .find(value => !fact.classifications.includes(value))!;
    expect(store().markEyeTestObservation({ ...input, interpretation: unsupported, confidence: "robust" })).toBe(true);
    const before = store().gameState!;
    finishWatch();
    store().endObservationSession(null);
    const after = store().gameState!;
    const card = after.reflectionJournal[s.id].evidenceCards![0];
    expect(card.classification).toBe("noConclusion");
    expect(card.eyeTestMark?.interpretation).toBe(unsupported);
    expect(after.scout.skillXp).toEqual(before.scout.skillXp);
    expect(after.openingCase).toBeUndefined();
    expect(after.discoveryRecords).toEqual(before.discoveryRecords);
  }, 30_000);
});
