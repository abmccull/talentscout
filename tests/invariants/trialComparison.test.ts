import "fake-indexeddb/auto";
import { beforeAll, expect, it } from "vitest";
import type { EyeTestMark, GameState, Observation, ReflectionJournalEntry } from "@/engine/core/types";
import { resolveGoalkeeperMandateChoice } from "@/engine/finance/goalkeeperMandate";
import { activeTrialVacancies, getTrialPreference, saveTrialComparison, validTrialComparisons } from "@/engine/finance/trialComparisons";
import { trialComparisonEvidence } from "@/engine/finance/trialComparisonEvidence";
import { askTrialEnquiry } from "@/engine/finance/trialEnquiries";
import { academyTrialAlternatives } from "@/engine/finance/academyTrialNominations";
import { createTrainingFilm, recordEyeTestFilm } from "@/engine/observation/eyeTestPossessions";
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
