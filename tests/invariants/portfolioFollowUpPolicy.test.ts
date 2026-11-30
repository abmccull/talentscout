import { describe, expect, it } from "vitest";
import type { Activity, GameState, Observation } from "@/engine/core/types";
import { addActivity, createWeekSchedule, getAvailableActivities, processCompletedWeek } from "@/engine/core/calendar";
import { generatePlayer } from "@/engine/players/generation";
import { RNG } from "@/engine/rng";
import { getFreshReportObservationIds } from "@/engine/reports/reportAccountability";
import { processWeeklyObservationActivities } from "@/stores/actions/weeklyObservationActivities";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { migrateSaveState } from "@/lib/db";
import golden from "../fixtures/saves/v5-save-record.json";
import { planEmploymentPortfolioFollowUp } from "../release/autonomousYouthCareerDriver";

function makeState(): GameState {
  const state = migrateSaveState(structuredClone(golden.state));
  state.scout = { ...state.scout, careerTier: 1, careerPath: "independent", careerPathChosen: false,
    reportsSubmitted: 4, fatigue: 0, reputation: 12 };
  state.schedule = createWeekSchedule(state.currentWeek, state.currentSeason);
  state.observations = {};
  state.unsignedYouth = {};
  state.reports = {};
  return state;
}

function addYouth(state: GameState, id: string, matches: string[], scoutId = state.scout.id) {
  const player = generatePlayer(new RNG(id), { ageRange: [16, 16], abilityRange: [55, 55],
    position: "CM", nationality: "English", clubId: "", firstName: "Lee", lastName: id });
  player.id = id;
  state.unsignedYouth[id] = { id, player, country: "england", regionId: "local", visibility: 10, buzzLevel: 0,
    venueAppearances: ["schoolMatch"], discoveredBy: [scoutId], generatedSeason: 1, placed: false, retired: false };
  matches.forEach((matchId, index) => {
    const observation: Observation = { id: `${id}-look-${index}`, scoutId, playerId: id, week: 1, season: 1,
      context: "liveMatch", matchId, sourceSessionId: `session-${id}-${index}`, attributeReadings: [], notes: [], flaggedMoments: [] };
    state.observations[observation.id] = observation;
  });
}

function report(state: GameState, playerId: string) {
  const id = `report-${playerId}`;
  state.reports[id] = { id, playerId, scoutId: state.scout.id, submittedWeek: 2, submittedSeason: 1,
    conviction: "note", attributeAssessments: [], strengths: [], weaknesses: [], summary: "Evidence on file.", qualityScore: 63, estimatedValue: 1000 };
}

function planner(state: GameState) {
  return getAvailableActivities(state.scout, state.currentWeek, [], [], {}, state.observations, state.unsignedYouth, state.players);
}

const paidReport: Activity = { type: "writeReport", slots: 1, description: "Paid commission" };
const genericReturn: Activity = { type: "followUpSession", slots: 1, description: "Ordinary return", targetId: "filed" };

function portfolio() {
  const state = makeState();
  addYouth(state, "filed", ["one", "two"]);
  report(state, "filed");
  addYouth(state, "three-replays", ["same", "same", "same"]);
  addYouth(state, "next", ["home", "away"]);
  return state;
}

describe("cautious freelancer's first employment portfolio", () => {
  it("retargets one generic return before using an empty day and preserves the immutable schedule and reports", () => {
    const state = portfolio();
    state.schedule.activities[0] = paidReport;
    state.schedule.activities[4] = genericReturn;
    const before = structuredClone({ schedule: state.schedule, reports: state.reports, observations: state.observations });
    const plan = planEmploymentPortfolioFollowUp(state, "cautious", planner(state));
    expect(plan).toMatchObject({ dayIndex: 4, activity: { targetId: "next", type: "followUpSession", slots: 1 } });
    expect(plan?.activity.description).toContain("Lee next");
    expect({ schedule: state.schedule, reports: state.reports, observations: state.observations }).toEqual(before);
    state.schedule.activities[4] = plan!.activity;
    expect(planEmploymentPortfolioFollowUp(state, "cautious", planner(state))).toBeUndefined();
  });

  it("chooses the actual Planner pool and requires own independent sources on a current unreported youth", () => {
    const state = portfolio();
    addYouth(state, "inaccessible", ["foreign-home", "foreign-away"]);
    addYouth(state, "other-scout", ["other-home", "other-away"], "other-scout-id");
    addYouth(state, "retired", ["old-home", "old-away"]);
    state.unsignedYouth.retired.retired = true;
    addYouth(state, "placed", ["trial", "showcase"]);
    state.unsignedYouth.placed.placed = true;
    addYouth(state, "ready-to-file", ["one", "two", "three"]);
    addYouth(state, "never-watched", []);
    const calendar = planner(state);
    const followUp = calendar.find(activity => activity.type === "followUpSession")!;
    // The public picker for this itinerary offers no visit to the unavailable prospect.
    const offered = [{ ...followUp, targetPool: followUp.targetPool!.filter(target => !["inaccessible", "next"].includes(target.id)) }];
    expect(planEmploymentPortfolioFollowUp(state, "cautious", offered)).toMatchObject({
      dayIndex: 0, activity: { targetId: "three-replays" },
    });
    const ineligible = ["filed", "never-watched", "retired", "placed", "other-scout", "ready-to-file"];
    expect(planEmploymentPortfolioFollowUp(state, "cautious", [{
      ...followUp, targetPool: ineligible.map(id => ({ id, name: id })),
    }])).toBeUndefined();
    expect(planEmploymentPortfolioFollowUp(state, "cautious", [])).toBeUndefined();
  });

  it("traces the chosen appointment to exactly one fresh observation after a normal week", () => {
    const state = portfolio();
    const visit = planEmploymentPortfolioFollowUp(state, "cautious", planner(state))!;
    state.schedule = addActivity(state.schedule, visit.activity, visit.dayIndex);
    const appointment = state.schedule.activities[visit.dayIndex]!;
    const weekResult = processCompletedWeek(state.schedule, state.scout, new RNG("targeted-return"));
    expect(weekResult.followUpSessionsExecuted).toBe(1);
    const result = processWeeklyObservationActivities({ gameState: state, state, weekResult, weekSimulation: null,
      qualityByType: new Map(), completedInteractiveIds: new Set(), completedLiveActivityTypes: new Set(),
      discoveryModifiers: new Map(), profileModifiers: new Map(), anomalyModifiers: new Map(),
      relationshipModifiers: new Map(), reportQualityModifiers: new Map(), focusDepthByType: new Map(), focusedPlayersByType: new Map() });
    const observations = Object.values(result.state.observations).filter(row => row.playerId === appointment.targetId);
    const generated = observations.filter(row => !state.observations[row.id]);
    expect(generated).toHaveLength(1);
    expect(generated[0]).toMatchObject({ scoutId: state.scout.id, context: "followUpSession",
      activityInstanceId: getInteractiveActivityCompletionKey(appointment, visit.dayIndex) });
    expect(getFreshReportObservationIds(observations)).toHaveLength(3);
    expect(result.state.reports).toEqual(state.reports);
  });

  const protectedVisits: Activity[] = [
    paidReport,
    { type: "rest", slots: 1, description: "Recovery" },
    { type: "study", slots: 1, description: "Course day" },
    { type: "attendMatch", slots: 1, description: "Live fixture", targetId: "wednesday-match" },
    { ...genericReturn, description: "Multi-day visit", slots: 2 },
    { ...genericReturn, description: "Marked question", eyeTestFollowUp: { condition: "underPressure", markId: "mark" } },
    { ...genericReturn, description: "Case question", scoutingQuestionId: "decisions" },
    { ...genericReturn, description: "Case questions", scoutingQuestionIds: ["pressure", "execution"] },
    { ...genericReturn, description: "Targeted practice", scoutPractice: { skill: "technicalEye", observationId: "original" } },
    { ...genericReturn, description: "Family promise", caseObligationId: "family-promise" },
    { ...genericReturn, description: "Client brief", briefId: "client-brief" },
  ];
  it.each(protectedVisits)("keeps the existing purpose of $description ($type) on a booked week", activity => {
    const state = portfolio();
    state.schedule.activities.fill(paidReport);
    state.schedule.activities[3] = activity;
    expect(planEmploymentPortfolioFollowUp(state, "cautious", planner(state))).toBeUndefined();
    state.schedule.activities[5] = null;
    expect(planEmploymentPortfolioFollowUp(state, "cautious", planner(state))?.dayIndex).toBe(5);
  });

  it("stops at the first fork's report gate and leaves other career policies alone", () => {
    const state = portfolio();
    const activities = planner(state);
    for (const profile of ["aggressive", "commercial"] as const) expect(planEmploymentPortfolioFollowUp(state, profile, activities)).toBeUndefined();
    for (const reportsSubmitted of [0, 5, 6]) {
      expect(planEmploymentPortfolioFollowUp({ ...state, scout: { ...state.scout, reportsSubmitted } }, "cautious", activities)).toBeUndefined();
    }
    expect(planEmploymentPortfolioFollowUp({ ...state, scout: { ...state.scout, careerPathChosen: true } }, "cautious", activities)).toBeUndefined();
  });
});
