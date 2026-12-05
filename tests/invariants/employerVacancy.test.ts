import { fileRoleReturn } from "./returnReceiptHarness";
import { migrateSaveState } from "@/lib/localSaveCodec";
import "fake-indexeddb/auto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Activity, EyeTestMark, GameState, Observation } from "@/engine/core/types";
import { assessDirectorChallenge, canRunEmployerTrial, employerVacancyCandidates, getDirectorPreference, isLiveEmployerVacancy, recordVacancyChoice } from "@/engine/youth/employerVacancy";
import { getYouthVenuePool } from "@/engine/youth/venues";
import { createRNG } from "@/engine/rng";
import { settleEmployerTrialFootball } from "@/engine/youth/employerTrialFootball";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { useGameStore } from "@/stores/gameStore";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

let career: GameState;
beforeAll(async () => {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Sam", scoutLastName: "Lane", scoutAge: 27, specialization: "youth",
    difficulty: "normal", worldSeed: "academy-vacancy", selectedCountries: ["england"],
    startingCountry: "england", nationality: "English",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  career = useGameStore.getState().gameState!;
});

function fixture() {
  const club = Object.values(career.clubs)[0];
  const youth = Object.values(career.unsignedYouth)[0];
  const peer = Object.values(career.unsignedYouth)[1];
  const template = Object.values(career.youthRecruitmentBriefs)[0];
  const brief = { ...template, clubId: club.id, reason: "vacancy", maxAge: 19, ageRange: [14, 19],
    expiresSeason: career.currentSeason, expiresWeek: career.currentWeek + 3,
    targetPosition: youth.player.position, requiredPositions: [youth.player.position] };
  const state: GameState = { ...career, scout: { ...career.scout, careerPath: "club", currentClubId: club.id },
    clubs: { ...career.clubs, [club.id]: { ...club, playerIds: [], academyPlayerIds: [] } },
    youthRecruitmentBriefs: { [brief.id]: brief },
    observations: {}, unsignedYouth: {
      [youth.id]: { ...youth, discoveredBy: [career.scout.id] },
      [peer.id]: { ...peer, player: { ...peer.player, position: youth.player.position }, discoveredBy: [] },
    },
  };
  const trial: Activity = { type: "academyTrialDay", slots: 2, description: "Invited prospect trial", targetId: youth.player.id, employerTrialBriefId: brief.id };
  return { youth, peer, club, brief, state, trial };
}

describe("employer's academy vacancy", () => {
  it("lets a scout challenge a public age preference with a dated personal watch, preserved through reload", () => {
    const { state, youth, peer, brief } = fixture();
    const vacancy = { ...brief, developmentPriority: "earlyReadiness" as const };
    const watched = { id: "first-look", week: 1, season: 1, watchSourceId: "youth-match", context: "schoolMatch",
      scoutId: state.scout.id, playerId: youth.player.id, flaggedMoments: [{ description: "Recovered the loose ball", attribute: "tackling", phase: 1, positive: true }],
      attributeReadings: [], notes: [] } satisfies Observation;
    const contest: GameState = { ...state, currentWeek: 2, youthRecruitmentBriefs: { [brief.id]: vacancy },
      unsignedYouth: { [youth.id]: { ...youth, player: { ...youth.player, age: 15 }, discoveredBy: [state.scout.id] },
        [peer.id]: { ...peer, player: { ...peer.player, position: youth.player.position, age: 17 }, discoveredBy: [state.scout.id] } },
      observations: { [watched.id]: watched, guest: { ...watched, id: "guest", scoutId: "guest-scout" } } };
    expect(getDirectorPreference(vacancy, employerVacancyCandidates(contest, vacancy))?.player.id).toBe(peer.player.id);
    expect(recordVacancyChoice(contest, brief.id, "recommend", youth.player.id, "guest")).toBe(contest);
    useGameStore.setState({ gameState: contest });
    useGameStore.getState().chooseAcademyCandidate(brief.id, "recommend", youth.player.id, watched.id);
    const saved = structuredClone(useGameStore.getState().gameState!);
    const decision = (s: GameState) => assessDirectorChallenge(s, s.youthRecruitmentBriefs[brief.id], youth.player.id);
    expect(saved.youthRecruitmentBriefs[brief.id].employerChoice).toMatchObject({ directorAlternativeId: peer.player.id, citedObservationId: watched.id });
    expect(decision(saved)).toMatchObject({ adjustment: 1, reason: expect.stringContaining("S1 W1") });
    expect(recordVacancyChoice(saved, brief.id, "recommend", youth.player.id, watched.id)).toBe(saved);
    expect(decision({ ...saved, observations: { ...saved.observations, repeat: { ...watched, id: "repeat", week: 2 } } })?.adjustment).toBe(1);
    expect(decision({ ...saved, observations: { ...saved.observations, second: { ...watched, id: "second", watchSourceId: "second-game", week: 2 } } })?.adjustment).toBe(3);
    expect(decision({ ...saved, currentWeek: 3, observations: { ...saved.observations, later: { ...watched, id: "later", watchSourceId: "later-game", week: 3 } } })?.adjustment).toBe(1);
    const assessMarks = (firstSupported: boolean, secondSupported: boolean) => {
      const rows = [watched, { ...watched, id: "second", week: 2, watchSourceId: "second-game" }];
      const marked = { ...saved, observations: { ...saved.observations }, reflectionJournal: { ...saved.reflectionJournal } };
      for (const [index, row] of rows.entries()) {
        const mark: EyeTestMark = { id: "mark-" + row.id, playerId: youth.player.id, clipId: "clip", phaseIndex: 0, frameIndex: 1,
          factId: "recovery", description: "Recovered a loose ball", nextTest: "Stronger opposition", interpretation: "pressureResponse",
          reaction: "promising", confidence: "working", supported: (index === 0 ? firstSupported : secondSupported) ? ["pressureResponse"] : ["technicalExecution"] };
        marked.observations[row.id] = { ...row, flaggedMoments: [], eyeTestMarkIds: [mark.id] };
        marked.reflectionJournal[row.id] = { id: row.id, sessionId: row.id, activityType: "schoolMatch", week: row.week,
          season: row.season, playerIds: [youth.player.id], notes: [], hypotheses: [], createdAt: row.week, eyeTestMarks: [mark] };
      }
      return decision(marked)?.adjustment;
    };
    expect(assessMarks(true, true)).toBe(3);
    expect(assessMarks(true, false)).toBe(1);
    expect(assessMarks(false, true)).toBe(1);
    expect(assessMarks(false, false)).toBe(1);
    expect(decision({ ...saved, observations: { ...saved.observations, second: { ...watched, id: "second", watchSourceId: "second-game", week: 2,
      flaggedMoments: [{ ...watched.flaggedMoments[0], positive: false }] } } })).toMatchObject({ adjustment: 0, reason: expect.stringContaining("conflicting") });
    expect(decision(recordVacancyChoice(saved, brief.id, "leaveOpen"))).toBeUndefined();
    expect(decision({ ...saved, scout: { ...saved.scout, careerPath: "independent" } })).toBeUndefined();
  });

  it("requires a current vacancy and an identified, eligible prospect", () => {
    const { youth, peer, club, brief, state } = fixture();
    expect(isLiveEmployerVacancy(state, brief)).toBe(true);
    expect(employerVacancyCandidates(state, brief).map(y => y.id)).toEqual([youth.id]);
    expect(recordVacancyChoice(state, brief.id, "recommend", peer.player.id)).toBe(state);
    for (const careerPath of ["independent", "club"] as const) {
      const changed = { ...state, scout: { ...state.scout, currentClubId: "other", careerPath } };
      expect(isLiveEmployerVacancy(changed, brief)).toBe(false);
      expect(recordVacancyChoice(changed, brief.id, "leaveOpen")).toBe(changed);
    }
    expect(isLiveEmployerVacancy({ ...state, currentWeek: brief.expiresWeek }, brief)).toBe(false);
    const covered = { ...state, clubs: { ...state.clubs, [club.id]: { ...club, playerIds: [], academyPlayerIds: [youth.player.id] } },
      players: { ...state.players, [youth.player.id]: { ...youth.player, clubId: club.id } } };
    expect(isLiveEmployerVacancy(covered, brief)).toBe(false);
  });

  it("books a real targeted calendar activity, then rechecks authority at execution", () => {
    const { youth, brief, state, trial } = fixture();
    expect(canRunEmployerTrial(state, trial)).toBe(false);
    useGameStore.setState({ gameState: state, currentScreen: "youthScouting" });
    useGameStore.getState().chooseAcademyCandidate(brief.id, "trial", youth.player.id);
    const chosen = useGameStore.getState().gameState!;
    expect(canRunEmployerTrial(chosen, trial)).toBe(true);
    const bookable = useGameStore.getState().getAvailableCalendarActivities().find(item => item.employerTrialBriefId === brief.id)!;
    expect(bookable.targetId).toBe(youth.player.id);
    useGameStore.getState().scheduleActivity(bookable, 0);
    const booked = useGameStore.getState().gameState!;
    const appointment = booked.schedule.activities[0]!;
    expect(appointment.employerTrialBriefId).toBe(brief.id);
    const after = { ...booked, currentWeek: booked.currentWeek + 1 };
    expect(settleEmployerTrialFootball(booked, after)).toBe(after);
    const watch: Observation = { id: "session", playerId: youth.player.id, context: "academyTrialDay", scoutId: booked.scout.id,
      season: booked.currentSeason, week: booked.currentWeek, activityInstanceId: getInteractiveActivityCompletionKey(appointment, 0),
      attributeReadings: [], flaggedMoments: [], notes: [] };
    const attended = settleEmployerTrialFootball(booked, { ...after, observations: { session: watch } });
    expect(attended.youthRecruitmentBriefs[brief.id].employerTrials?.[youth.player.id]).toMatchObject({
      observationId: "session", detail: expect.stringContaining("coaching exercise"),
    });
    expect(settleEmployerTrialFootball(booked, attended)).toBe(attended);
    expect(attended.finances).toBe(after.finances);
    expect(getYouthVenuePool(createRNG("invitation"), "academyTrialDay", chosen.unsignedYouth, chosen.scout, undefined, youth.player.id).map(y => y.id)).toEqual([youth.id]);
    const released = recordVacancyChoice(chosen, brief.id, "leaveOpen");
    expect(canRunEmployerTrial(released, bookable)).toBe(false);
    expect(canRunEmployerTrial({ ...chosen, scout: { ...chosen.scout, currentClubId: "different" } }, bookable)).toBe(false);
  });

  it("refuses to book a dossier follow-up against an unknown mark", () => {
    const { state, youth } = fixture();
    useGameStore.setState({ gameState: state, currentScreen: "calendar" });
    useGameStore.getState().scheduleActivity({
      type: "followUpSession", slots: 1, description: "Return to a marked frame", targetId: youth.player.id,
      eyeTestFollowUp: { markId: "missing", condition: "underPressure" },
    }, 0);
    expect(useGameStore.getState().gameState!.schedule).toBe(state.schedule);
  });
});

it("keeps the second reading with its player when an employee holds, recommends, or invites the other candidate", () => {
  const { state, brief, youth, peer } = fixture();
  const watched = fileRoleReturn({ ...state, unsignedYouth: {
    ...state.unsignedYouth, [peer.id]: { ...state.unsignedYouth[peer.id], discoveredBy: [state.scout.id] },
  } }, peer.player.id, youth.player.position, "employer-return");
  const held = recordVacancyChoice(watched, brief.id, "leaveOpen");
  expect(held.youthRecruitmentBriefs[brief.id].employerChoice?.returnEvidence).toBeUndefined();
  for (const kind of ["recommend", "trial"] as const) {
    const chosen = recordVacancyChoice(held, brief.id, kind, youth.player.id);
    const pick = chosen.youthRecruitmentBriefs[brief.id].employerChoice!;
    expect(pick).toMatchObject({ kind, playerId: youth.player.id, returnEvidence: {
      nominee: { id: youth.player.id }, after: { id: peer.player.id },
      evidence: [{ playerId: peer.player.id, sourceId: "employer-return" }] } });
    const reloaded = migrateSaveState(JSON.parse(JSON.stringify(chosen)));
    expect(reloaded.youthRecruitmentBriefs[brief.id].employerChoice).toEqual(pick);
    for (const incorrect of [{ playerId: "outsider" }, { playerName: "Different Person" }]) {
      const corrupted = structuredClone(chosen);
      const evidence = corrupted.youthRecruitmentBriefs[brief.id].employerChoice!.returnEvidence!.evidence;
      Object.assign(evidence[0], incorrect);
      expect(() => migrateSaveState(corrupted)).toThrow();
    }
    expect(recordVacancyChoice(reloaded, brief.id, kind, youth.player.id)).toBe(reloaded);
    const unrelated = recordVacancyChoice(held, "different-brief", kind, youth.player.id);
    expect(unrelated).toBe(held);
    expect(chosen.finances).toEqual(watched.finances);
  }
});

it("retains both second readings when neither candidate has a unique lead", () => {
  const { state, brief, youth, peer } = fixture();
  const known = { ...state, unsignedYouth: { ...state.unsignedYouth,
    [peer.id]: { ...state.unsignedYouth[peer.id], discoveredBy: [state.scout.id] } } };
  const first = fileRoleReturn(known, youth.player.id, youth.player.position, "first-return");
  const both = fileRoleReturn(first, peer.player.id, youth.player.position, "other-return");
  const chosen = recordVacancyChoice(both, brief.id, "trial", youth.player.id);
  const receipt = chosen.youthRecruitmentBriefs[brief.id].employerChoice!.returnEvidence!;
  expect(receipt.nominee.id).toBe(youth.player.id);
  expect(receipt.before).toBeUndefined();
  expect(receipt.after).toBeUndefined();
  expect(receipt.evidence.map(row => [row.playerId, row.sourceId]).sort()).toEqual([
    [peer.player.id, "other-return"], [youth.player.id, "first-return"],
  ].sort());
  expect(migrateSaveState(JSON.parse(JSON.stringify(chosen))).youthRecruitmentBriefs[brief.id].employerChoice?.returnEvidence).toEqual(receipt);
});
