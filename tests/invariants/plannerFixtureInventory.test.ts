import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { createWeekSchedule, getAvailableActivities } from "@/engine/core/calendar";
import { autoScheduleWeek } from "@/engine/core/quickScout";
import type { Fixture } from "@/engine/core/types";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";
import { useGameStore } from "@/stores/gameStore";

it.skipIf(IS_YOUTH_EARLY_ACCESS)("offers the full current matchday for manual booking and preserves the recommendation shortlist", async () => {
  const store = useGameStore.getState;
  await store().startNewGame({
    scoutFirstName: "Casey", scoutLastName: "West", scoutAge: 34,
    specialization: "firstTeam", difficulty: "normal",
    startingCountry: "england", selectedCountries: ["england"],
    worldSeed: "e2e-seed-42", openingMode: "desk",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  const opening = store().gameState!;
  const week = 5;
  const season = opening.currentSeason;
  const schedule = createWeekSchedule(week, season);
  const realMatches = Object.values(opening.fixtures)
    .filter(fixture => fixture.week === week && fixture.season === season && !fixture.played);
  expect(new Set(realMatches.map(fixture => fixture.leagueId)).size).toBeGreaterThan(1);
  const lateFixture = realMatches.at(-1)!;
  const suggestionIds = realMatches.slice(0, 5).map(fixture => fixture.id);
  expect(suggestionIds).not.toContain(lateFixture.id);

  const exclusions: Fixture[] = [
    { ...lateFixture, id: "other-season", season: season + 1 },
    { ...lateFixture, id: "later-week", week: week + 1 },
    { ...lateFixture, id: "finished", played: true },
    { ...lateFixture, id: "missing-club", awayClubId: "unknown-club" },
  ];
  const state = {
    ...opening, currentWeek: week, schedule,
    fixtures: { ...opening.fixtures, ...Object.fromEntries(exclusions.map(fixture => [fixture.id, fixture])) },
  };
  useGameStore.setState({ gameState: state });
  const planned = store().getAvailableCalendarActivities("planner").filter(activity => activity.type === "attendMatch");
  expect(planned.map(activity => activity.targetId)).toEqual(realMatches.map(fixture => fixture.id));
  expect(store().getAvailableCalendarActivities().filter(activity => activity.type === "attendMatch")
    .map(activity => activity.targetId)).toEqual(suggestionIds);
  expect(getAvailableActivities({ ...state.scout, primarySpecialization: "youth" }, week, realMatches, [])
    .every(activity => activity.type !== "attendMatch")).toBe(true);

  const target = Object.values(state.players).find(player => player.clubId === lateFixture.homeClubId)!;
  const priorities = { targetPlayerIds: [target.id], maintainContacts: false, writeReports: false, trainWeakSkills: false };
  const automatic = autoScheduleWeek(state, priorities);
  const shortlistOnly = { ...state, fixtures: Object.fromEntries(realMatches.slice(0, 5).map(fixture => [fixture.id, fixture])) };
  expect(automatic).toEqual(autoScheduleWeek(shortlistOnly, priorities));
  expect(automatic.activities.some(activity => activity?.type === "attendMatch")).toBe(true);

  const selected = planned.at(-1)!;
  store().scheduleActivity(selected, 2);
  const booked = store().gameState!;
  expect(booked.schedule.activities[2]).toMatchObject({
    type: "attendMatch", targetId: lateFixture.id,
    observationGround: { groundId: expect.any(String) },
  });
  expect(store().getAvailableCalendarActivities("planner").some(activity => activity.targetId === lateFixture.id)).toBe(false);
  store().scheduleActivity(selected, 3);
  expect(store().gameState).toBe(booked);

  // An ordinary Planner card uses the same Wednesday rule as fixture booking.
  useGameStore.setState({ gameState: {
    ...state, fixtures: { ...state.fixtures, [lateFixture.id]: { ...lateFixture, continentalHostCountry: "england" } },
  } });
  store().scheduleActivity(selected, 0);
  expect(store().gameState!.schedule.activities[0]).toBeNull();
  store().scheduleActivity(selected, 2);
  expect(store().gameState!.schedule.activities[2]?.targetId).toBe(lateFixture.id);
});
