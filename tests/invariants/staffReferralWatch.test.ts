import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { createWeekSchedule } from "@/engine/core/calendar";
import type { GameState, StaffScoutingWorkProduct } from "@/engine/core/types";
import { availableStaffReferrals, canAttendBookedStaffReferral } from "@/engine/finance/staffReferralWatch";
import { availableReportEvidence } from "@/engine/reports/bookedFieldEvidence";
import { resolvePendingFeaturedActivity } from "@/components/game/calendar/pendingFocus";
import { useGameStore } from "@/stores/gameStore";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";

it("books a retained local tip on its actual team sheet before any personal evidence exists", async () => {
  const store = useGameStore.getState;
  await store().startNewGame({
    scoutFirstName: "Sam", scoutLastName: "Hayes", scoutAge: 31, specialization: "youth",
    difficulty: "normal", startingCountry: "england", selectedCountries: ["england"],
    worldSeed: "staff-referral-watch", openingMode: "desk",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  const initial = store().gameState!;
  const youth = Object.values(initial.unsignedYouth).find(y => !y.sourceLeagueId && !y.player.injured && !y.placed && !y.retired)!;
  const id = youth.player.id;
  const tip: StaffScoutingWorkProduct = {
    id: "referral", employeeId: "intern", employeeName: "Trainee", fieldworkType: "regionalSearch",
    unsignedYouthId: youth.id, playerId: id, createdWeek: 1, createdSeason: 1, status: "keptPrivate",
    qualityScore: 50, suggestedConviction: "investigate", signals: [], limitation: "Watch them in person.",
  };
  const state: GameState = { ...initial, currentWeek: 2, observations: {}, schedule: createWeekSchedule(2, 1),
    scout: { ...initial.scout, careerPath: "independent", fatigue: 0 },
    finances: { ...initial.finances!, careerPath: "independent", staffWorkProducts: [tip] } };
  useGameStore.setState({ gameState: state });
  const available = store().getAvailableCalendarActivities();
  const watch = resolvePendingFeaturedActivity(available, { label: "Personal watch", type: "followUpSession", targetId: id, staffReferralWatch: true })!;
  expect(watch).toMatchObject({ targetId: id, staffReferralWatch: true });
  expect(availableReportEvidence(state, id)).toEqual([]);
  store().scheduleActivity(watch, 2);
  const booked = store().gameState!.schedule.activities[2]!;
  expect(booked.observationGround?.country).toBe("england");
  expect(booked.groundRoster).toContain(id);
  expect(canAttendBookedStaffReferral(state, booked)).toBe(true);
  expect(availableReportEvidence(store().gameState!, id)).toEqual([]);
  store().startObservationSession("followUpSession", [{ playerId: id, name: youth.player.firstName,
    position: youth.player.position }], id, { activityInstanceId: getInteractiveActivityCompletionKey(booked, 2) });
  expect(store().activeSession).toMatchObject({ mode: "fullObservation", targetPlayerId: id, staffReferralWatch: true });
  const account = store().activeSession!.fieldAccount!;
  const shirt = account.participants.find(p => p.playerId === id);
  expect(shirt?.alias).toBeDefined();
  expect(account.nextFocus).toBe(shirt!.alias);
  expect(account.witnessed).toHaveLength(0);
  store().beginSession();
  expect(store().activeSession!.fieldAccount!.witnessed[0]).toMatchObject({ phaseIndex: 0, focus: shirt!.alias });
  expect(availableReportEvidence(store().gameState!, id)).toEqual([]);
  const injured = { ...state, unsignedYouth: { ...state.unsignedYouth, [youth.id]: { ...youth, player: { ...youth.player, injured: true } } } };
  expect(canAttendBookedStaffReferral(injured, booked)).toBe(false);
  expect(availableStaffReferrals({ ...state, finances: { ...state.finances!, staffWorkProducts: [{ ...tip, status: "passedPrivate" }] } }).size).toBe(0);
});
