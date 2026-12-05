import "fake-indexeddb/auto";
import { beforeAll, expect, it } from "vitest";
import type { EyeTestMark, GameState, Observation, ReflectionJournalEntry } from "@/engine/core/types";
import { resolveGoalkeeperMandateChoice } from "@/engine/finance/goalkeeperMandate";
import { activeTrialVacancies, getTrialPreference, saveTrialComparison, validTrialComparisons } from "@/engine/finance/trialComparisons";
import { trialComparisonEvidence } from "@/engine/finance/trialComparisonEvidence";
import { askTrialEnquiry } from "@/engine/finance/trialEnquiries";
import { academyTrialAlternatives } from "@/engine/finance/academyTrialNominations";
import { createTrainingFilm, recordEyeTestFilm, TOUCHLINE_FAMILIES } from "@/engine/observation/eyeTestPossessions";
import { matchQuestionDetail, recordOwnerFollowUps, setFollowUpQuestion } from "@/engine/observation/followUpQuestions";
import { recordedRoleAction } from "@/engine/observation/trialRoleEvidence";
import { coverageObservationFocus } from "@/engine/finance/fixtureObservationFocus";
import { createSession } from "@/engine/observation/session";
import { createRNG } from "@/engine/rng";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";
import { migrateSaveState } from "@/lib/localSaveCodec";
import { useGameStore } from "@/stores/gameStore";

let state: GameState;
const alternative = "previously-watched-keeper";
beforeAll(async () => {
  const store = useGameStore.getState();
  await store.startNewGame({ scoutFirstName: "Sam", scoutLastName: "Walsh", scoutAge: 30,
    specialization: "youth", startingCountry: "england", selectedCountries: ["england"], difficulty: "normal",
    worldSeed: "trial-comparison", openingMode: "desk",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 } });
  const accepted = resolveGoalkeeperMandateChoice(useGameStore.getState().gameState!, { kind: "accept" });
  const nominee = accepted.finances!.goalkeeperMandate!.keeper;
  const original = accepted.unsignedYouth[nominee.youthId];
  const alternativeYouth = { ...original, id: "local-keeper", discoveredBy: [accepted.scout.id],
    player: { ...original.player, id: alternative, firstName: "Evan", lastName: "Ward" } };
  const obs: Observation = { id: "crowded-cross", playerId: alternative, scoutId: accepted.scout.id,
    week: 1, season: 1, context: "schoolMatch", watchSourceId: "school-tournament",
    notes: [], attributeReadings: [], flaggedMoments: [
      { phase: 1, attribute: "firstTouch", positive: false, description: "Lost his first touch under pressure." },
      { phase: 2, attribute: "anticipation", positive: true, description: "Came early to claim a cross through traffic." },
    ] };
  state = { ...accepted, unsignedYouth: { ...accepted.unsignedYouth, [alternativeYouth.id]: alternativeYouth,
    undisclosed: { ...alternativeYouth, id: "undisclosed", discoveredBy: [], player: { ...alternativeYouth.player, id: "unknown-player" } } },
    observations: { [obs.id]: obs, later: { ...obs, id: "later", week: 20 } } };
});

it("compares the same football against the requested role and freezes a dated, private preference", () => {
  const vacancy = activeTrialVacancies(state)[0];
  expect(vacancy.candidates.map(p => p.id)).toContain(alternative);
  expect(vacancy.candidates.map(p => p.id)).not.toContain("unknown-player");
  expect(trialComparisonEvidence(state, alternative, "GK")[0].detail).toContain("cross through traffic");
  expect(trialComparisonEvidence(state, alternative, "CM")[0].detail).toContain("first touch under pressure");
  expect(trialComparisonEvidence(state, alternative, "CM")[0].roleReading).toBe(false);
  expect(trialComparisonEvidence(state, alternative, "GK")[0].roleReading).toBe(true);
  const first = state.finances!.goalkeeperMandate!.keeper.playerId;
  const input = { vacancyId: vacancy.id, candidateIds: [first,alternative] as [string,string],
    preferredId: alternative, reason: "  Claimed the cross through traffic.  " };
  const saved = saveTrialComparison(state, input);
  const record = getTrialPreference(saved, vacancy.id, alternative)!;
  expect(record).toMatchObject({ reason: "Claimed the cross through traffic.", season: 1, week: 1,
    sourceRefs: [{ sourceId: "crowded-cross", playerId: alternative, observer: "Sam Walsh" }] });
  expect(getTrialPreference(saved, vacancy.id, first)).toBeUndefined();
  expect(saved.finances).toBe(state.finances);
  expect(saveTrialComparison(saved, input)).toBe(saved);
  expect(validTrialComparisons(saved.trialComparisons)).toBe(true);
  expect(migrateSaveState(JSON.parse(JSON.stringify(saved))).trialComparisons).toEqual(saved.trialComparisons);
  for (const bad of [{ ...input, candidateIds: [first,first] }, { ...input, reason: " " },
    { ...input, preferredId: "unknown-player" }, { ...input, vacancyId: "expired" },
    { ...input, sourceIds: [undefined,"later"] }, { ...input, sourceIds: ["crowded-cross",undefined] }]) {
    expect(saveTrialComparison(saved, bad as typeof input)).toBe(saved);
  }
  const closed = { ...saved, currentWeek: state.finances!.goalkeeperMandate!.deadlineWeek + 1 };
  expect(saveTrialComparison(closed, { ...input, reason: "Hindsight" })).toBe(closed);
});

it("keeps an untested role visible when the cited watch contains only a goalkeeper’s field estimate", () => {
  const original = state.observations["crowded-cross"];
  const current = { ...state, observations: { ...state.observations, estimate: { ...original, id: "estimate", flaggedMoments: [],
    attributeReadings: [{ attribute: "anticipation" as const, perceivedValue: 12, confidence: 0.8, rangeLow: 9, rangeHigh: 15, observationCount: 1 }] } } };
  const report = { id: "cited", playerId: alternative, scoutId: state.scout.id, evidenceObservationIds: ["estimate"], submittedWeek: 1, submittedSeason: 1 } as import("@/engine/core/types").ScoutReport;
  expect(trialComparisonEvidence(current, alternative, "GK", report)).toMatchObject([{ sourceId: "estimate", roleReading: false }]);
  expect(trialComparisonEvidence(current, alternative, "GK", { ...report, scoutId: "someone else" })).toEqual([]);
});

it("opens the saved, identified mark at its original time; a contextual player cannot acquire that film later", () => {
  const playerId = alternative;
  const visit = createSession({ activityType: "schoolMatch", specialization: "youth", playerPool: [
    { playerId, name: "Evan Ward", position: "GK" },
  ], seed: "comparison-test", week: 1, season: 1 }, createRNG("comparison-test"));
  const clips = recordEyeTestFilm(visit, createTrainingFilm("comparison-ground", 2).ground).recordedFilm!;
  const clip = clips.find(c => c.actors.some(a => a.id === playerId && !a.contextual))!;
  const mark: EyeTestMark = { id: "my-mark", clipId: clip.id, playerId, frameIndex: 1, phaseIndex: 0, atSeconds: 2.35,
    factId: "observed", description: "Took a touch away from pressure.", interpretation: "technicalExecution",
    confidence: "tentative", reaction: "interesting", nextTest: "", supported: ["technicalExecution"] };
  const entry: ReflectionJournalEntry = { id: "original-visit", sessionId: "first-visit", season: 1, week: 1, createdAt: 0,
    activityType: "schoolMatch", playerIds: [playerId], notes: [], hypotheses: [], eyeTestClips: [clip], eyeTestMarks: [
      { ...mark, id: "anonymous", contextual: true }, mark,
    ] };
  const resumed = { ...state, reflectionJournal: { [entry.id]: entry } };
  const footage = trialComparisonEvidence(resumed, playerId, "CM").filter(e => e.kind === "mark");
  expect(footage).toHaveLength(1);
  expect(footage[0]).toMatchObject({ sourceId: mark.id, mark: { atSeconds: 2.35 }, clip: { id: clip.id } });
  expect(trialComparisonEvidence({ ...resumed, reflectionJournal: { [entry.id]: { ...entry, eyeTestClips: [] } } }, playerId, "CM")
    .find(e => e.kind === "mark")?.clip).toBeUndefined();
});

it("lets the owner enquire about a known academy alternative before filing a trial recommendation", () => {
  const m = state.finances!.goalkeeperMandate!;
  const early = { ...state, reports: {} };
  const withReply = askTrialEnquiry(early, m.id, alternative, "director");
  expect(Object.values(withReply.trialEnquiries ?? {})).toEqual([expect.objectContaining({ vacancyId: m.id, playerId: alternative, topic: "director" })]);
  expect(academyTrialAlternatives(withReply, m)).toEqual([]);
  const unknown = { ...early, unsignedYouth: Object.fromEntries(Object.entries(early.unsignedYouth).map(([id,y]) =>
    [id, y.player.id === alternative ? { ...y, discoveredBy: [] } : y])) };
  expect(askTrialEnquiry(unknown, m.id, alternative, "director")).toBe(unknown);
});

it.skipIf(IS_YOUTH_EARLY_ACCESS)("requires a dated watch of an alternative for a senior vacancy", () => {
  const named = Object.values(state.players).find(p => p.clubId && p.age >= 18)!;
  const other = Object.values(state.players).find(p => p.id !== named.id && p.position === named.position && p.age >= 18 && p.clubId)!;
  const club = Object.values(state.clubs).find(c => c.id !== other.clubId && c.id !== named.clubId)!;
  const call = { id: "senior-brief", clubId: club.id, sourceClubId: named.clubId, kind: "openVacancy" as const,
    playerId: named.id, position: named.position, reason: "First-team vacancy", fixtureIds: [], opened: { season: 1, week: 1 },
    expires: { season: 1, week: 4 }, playersAtPosition: [...club.playerIds] };
  const senior: GameState = { ...state, finances: { ...state.finances!, seniorScoutingCall: call },
    scout: { ...state.scout, primarySpecialization: "firstTeam" },
    observations: { witness: { ...state.observations["crowded-cross"], playerId: other.id, context: "liveMatch", matchId: "old-match" } } };
  const pick = { vacancyId: call.id, preferredId: other.id, candidateIds: [other.id,named.id] as [string,string], reason: "Seen under pressure." };
  expect(saveTrialComparison(senior, pick).trialComparisons?.[call.id].preferredId).toBe(other.id);
  const future = { ...senior, observations: { witness: { ...senior.observations.witness, week: 4 } } };
  expect(saveTrialComparison(future, pick)).toBe(future);
  const directed = { ...senior, finances: { ...senior.finances!, seniorScoutingCall: { ...call, kind: "namedOpinion" as const } } };
  expect(saveTrialComparison(directed, pick)).toBe(directed);
});

it("carries the exact cross question into the next visit; routine saves and an anticipation estimate leave it open", () => {
  const before = setFollowUpQuestion(state, alternative, "trial-GK");
  expect(migrateSaveState(JSON.parse(JSON.stringify(before))).followUpQuestions?.[alternative].question).toBe("trial-GK");
  const stats = { saves: 6 } as NonNullable<Parameters<typeof matchQuestionDetail>[1]>;
  expect(matchQuestionDetail("trial-GK", stats)).toBeUndefined();
  expect(matchQuestionDetail("keeperHandling", stats)).toBe("Match record · saves 6.");
  expect(coverageObservationFocus(before, "return", alternative, "GK", "local-scout",
    { requestedRole: "GK", recheck: true, stats }).attribute).toBe("anticipation");
  const own = state.observations["crowded-cross"];
  const field = { ...own, id: "new-visit", activityInstanceId: "new-fixture", watchSourceId: "new-fixture" };
  const unavailable = { ...field, flaggedMoments: [], attributeReadings: [
    { attribute: "anticipation" as const, perceivedValue: 16, confidence: 0.9, observationCount: 1 },
  ] };
  const settle = (observation: Observation) => recordOwnerFollowUps(before, { ...before,
    observations: { ...before.observations, [observation.id]: observation } }).followUpQuestions?.[alternative].latest;
  expect(settle(unavailable)?.evidenceId).toBeUndefined();
  expect(settle(field)).toMatchObject({ evidenceId: field.id, sourceId: "new-fixture", detail: "Came early to claim a cross through traffic." });
});

it("accepts a recorded goalkeeper action on the cross only after it happens", () => {
  const recorded = createTrainingFilm("keeper-enquiry", TOUCHLINE_FAMILIES.indexOf("keeperLowCross"),3);
  const handling = recorded.events.find(e => e.capture === "save" || e.capture === "saveAttempt" || e.kind === "catch")!;
  const keeper = recorded.actors.find(a => a.id === handling.actorId)!;
  const known = { ...recorded, actors: recorded.actors.map(a => a.id === keeper.id ? { ...a, contextual: undefined } : a) };
  const at = known.events.find(e => e.actorId === keeper.id && (e.capture === "save" || e.capture === "saveAttempt" || e.kind === "catch"))!.at;
  expect(recordedRoleAction([known], keeper.id, "trial-GK", .1)).toBeUndefined();
  expect(recordedRoleAction([known], keeper.id, "trial-GK", at)?.clipId).toBe(known.id);
  expect(recordedRoleAction([known], keeper.id, "trial-ST", at)).toBeUndefined();
  expect(recordedRoleAction([recorded], keeper.id, "trial-GK", at)).toBeUndefined();
});

it("keeps the owner's competing preference and files the return source they actually select", () => {
  const vacancy = activeTrialVacancies(state)[0];
  const original = state.finances!.goalkeeperMandate!.keeper.playerId;
  const manual = { vacancyId: vacancy.id, candidateIds: [original,alternative] as [string,string],
    preferredId: original, reason: "Keep the original nominee while we check traffic at the far post." };
  const before = saveTrialComparison(state, manual);
  const source = before.observations["crowded-cross"];
  const second = { ...source, id: "other-day", watchSourceId: "other-ground" };
  const reading = { sourceId: "other-ground", footballSourceId: "other-ground", evidenceId: second.id, observer: "Sam Walsh",
    place: "Petworth", detail: "Stepped across the runner and caught the cross.", direction: "supports" as const,
    season: before.currentSeason, week: before.currentWeek };
  const after = { ...before, observations: { ...before.observations, [second.id]:second }, followUpWatchHistory: {
    [alternative]:{"trial-GK":[reading]} } };
  expect(activeTrialVacancies(after)[0].candidates[0].id).toBe(alternative);
  expect(getTrialPreference(after,vacancy.id,original)).toEqual(before.trialComparisons?.[vacancy.id]);
  const selected = trialComparisonEvidence(after,alternative,"GK").find(s=>s.kind==="return")!;
  const revised = saveTrialComparison(after,{...manual, preferredId:alternative, reason:"A second ground supplied the cross.",
    sourceIds:[undefined,selected.sourceId]});
  const saved = getTrialPreference(revised,vacancy.id,alternative);
  expect(saved?.sourceRefs).toContainEqual(expect.objectContaining({playerId:alternative,sourceId:selected.sourceId,observer:"Sam Walsh",
    detail:"Petworth · Stepped across the runner and caught the cross."}));
  expect(revised.finances).toBe(before.finances);
  expect(migrateSaveState(JSON.parse(JSON.stringify(revised))).trialComparisons?.[vacancy.id]).toEqual(saved);
});
