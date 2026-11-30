import "fake-indexeddb/auto";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { eyeTestPractice } from "@/engine/observation/eyeTestNotebook";
import { fileFrameComparison, reportCardsForPlayer } from "@/engine/observation/frameComparison";
import { reviewEyeTestFollowUp } from "@/engine/observation/eyeTestRetest";
import { isHalfTimePhase } from "@/engine/observation/session";
import { findTouchlineEncounter } from "@/engine/rivals/touchlineEncounter";
import { loadGame, saveGame } from "@/lib/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import { executeInsightAction } from "@/engine/insight/actions";
import { createRNG } from "@/engine/rng";
import type { EyeTestMarkInput } from "@/engine/core/types";
import { getEyeTestPossession, playEyeTestClip, resolveEyeTestFact } from "@/engine/observation/eyeTestPossessions";
import { buildInitialAssessment, buildSessionEvidenceCards, getEvidenceClaimOptions,
  getEvidenceNextTestOptions, getEvidenceUnknownOptions } from "@/engine/scout/evidenceModel";
import { useGameStore } from "@/stores/gameStore";
import { resetGameplayAutosaveWatermark } from "@/stores/actions/persistGameplayAutosave";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

const store = useGameStore.getState;
async function open(mode: "tutorial" | "dynamic" = "tutorial", worldSeed = "field-notebook-six") {
  await store().startNewGame({
    scoutFirstName: "Remy", scoutLastName: "Holt", scoutAge: 27, specialization: "youth",
    worldSeed, selectedCountries: ["england"], startingCountry: "england",
    nationality: "English", difficulty: "normal", originId: "academy-apprentice",
    flawId: "fragile-network", doctrineIds: ["evidence-first"], skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
    openingMode: mode, guideFirstHour: mode === "tutorial",
  });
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

  it("spends a real Planner day testing the original question, and preserves the untested outcome", async () => {
    const opening = await open();
    const target = opening.players[1];
    const first = markFor(target.playerId);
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
    store().startObservationSession("followUpSession", [target], target.playerId, { activityInstanceId, returnScreen: "weekSimulation" });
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
    await saveGame(4, "Tested from the planner", store().gameState!);
    const restored = (await loadGame(4))!;
    expect(restored.reflectionJournal[session.id].eyeTestFollowUp).toEqual(review);
    expect(restored.reports[filed.id].evidenceAssessment?.frameComparison).toEqual(filed.evidenceAssessment?.frameComparison);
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
