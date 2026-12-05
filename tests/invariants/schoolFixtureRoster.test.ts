import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { createWeekSchedule, addActivity } from "@/engine/core/calendar";
import { resolveGroundBooking } from "@/engine/world/observationGrounds";
import { dateScheduleGrounds } from "@/stores/actions/bookObservationSchedule";
import { useGameStore } from "@/stores/gameStore";
import { canBookGroundTarget } from "@/engine/world/observationBooking";

it("books a visiting school that can field eligible players at Pump House Field", async () => {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Casey", scoutLastName: "Hayes", scoutAge: 31, specialization: "youth",
    difficulty: "normal", startingCountry: "england", selectedCountries: ["england"],
    worldSeed: "aaomf6ck", openingMode: "desk",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  const initial = useGameStore.getState().gameState!;
  const youth = Object.values(initial.unsignedYouth).find(y => !y.sourceLeagueId)!;
  const visitor = { ...youth, placed: false, retired: false, country: "england", regionId: "subregion_england_london",
    player: { ...youth.player, age: 15, position: "LW" as const }, visibility: 18 };
  const state = { ...initial, unsignedYouth: { [visitor.id]: visitor }, schedule: createWeekSchedule(1, 1) };
  const ground = resolveGroundBooking({ country: "england", setting: "park",
    groundId: "ground/england/fen/common", pitchId: "ground/england/fen/common/park-meadow",
    season: 1, week: 1, day: 1, seed: state.seed });
  const schedule = dateScheduleGrounds(state, addActivity(state.schedule, {
    type: "schoolMatch", slots: 2, description: "School match", observationGround: ground,
  }, 1));
  const first = schedule.activities[1]!;
  expect(first.groundRoster).toEqual([visitor.player.id]);
  expect(schedule.activities[2]?.groundRoster).toEqual(first.groundRoster);
  const invited = new Set(first.groundRoster);
  for (const player of Object.values(state.unsignedYouth).filter(youth => invited.has(youth.player.id))) {
    expect(player.player.age).toBeLessThanOrEqual(16);
    expect(player.visibility).toBeLessThan(30);
  }
  expect(canBookGroundTarget({ ...state, unsignedYouth: {} }, first)).toBe(false);
  const empty = { ...state, unsignedYouth: {} };
  const unavailable = dateScheduleGrounds(empty, addActivity(empty.schedule, {
    type: "schoolMatch", slots: 2, description: "School match", observationGround: ground,
  }, 1));
  expect(unavailable.activities.slice(1, 3)).toEqual([null, null]);
});
