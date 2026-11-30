import "fake-indexeddb/auto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Activity, GameState } from "@/engine/core/types";
import { canRunEmployerTrial, employerVacancyCandidates, isLiveEmployerVacancy, recordVacancyChoice } from "@/engine/youth/employerVacancy";
import { getYouthVenuePool } from "@/engine/youth/venues";
import { createRNG } from "@/engine/rng";
import { useGameStore } from "@/stores/gameStore";

vi.mock("@/lib/saveProvider", () => ({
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
    expect(useGameStore.getState().gameState!.schedule.activities[0]?.employerTrialBriefId).toBe(brief.id);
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
