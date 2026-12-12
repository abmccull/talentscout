import { describe, expect, it } from "vitest";
import { addActivity, createWeekSchedule } from "@/engine/core/calendar";
import type { Activity, GameState } from "@/engine/core/types";
import { suggestYouthWeek } from "@/components/game/calendar/suggestYouthWeek";
import golden from "../fixtures/saves/v5-save-record.json";

const makeState = () => ({
  ...structuredClone(golden.state),
  schedule: createWeekSchedule(7, 2),
}) as unknown as GameState;
const rest: Activity = { type: "rest", slots: 1, description: "Recover" };
const study: Activity = { type: "study", slots: 1, description: "Study" };
const match: Activity = { type: "schoolMatch", slots: 2, description: "School match" };
const followUp: Activity = { type: "followUpSession", slots: 1, description: "Visit",
  targetPool: [{ id: "subject", name: "Alex Vale" }] };
const write: Activity = { ...followUp, type: "writeReport", description: "Prepare report" };
const available = [match, followUp, write, study, rest];

describe("suggest a youth scout's ordinary week", () => {
  it("uses one watch, one study day and recovery while filling all open days", () => {
    const state = makeState();
    state.scout.fatigue = 10;
    const plan = suggestYouthWeek(state, available);
    expect(plan.map(({ activity }) => activity.type)).toEqual(["schoolMatch", "study", "rest", "rest", "rest", "rest"]);
    expect(state.schedule.activities.every(activity => activity === null)).toBe(true);
    for (const { day, activity } of plan) state.schedule = addActivity(state.schedule, activity, day);
    expect(state.schedule.activities.every(Boolean)).toBe(true);
    expect(state.schedule.completed).toBe(false);
    expect(suggestYouthWeek(state, available)).toEqual([]);
  });

  it("fills open slots with video and networking when fresh instead of 4 rest days", () => {
    const state = makeState();
    state.scout.fatigue = 0;
    const watchVideo: Activity = { type: "watchVideo", slots: 1, description: "Watch video" };
    const networkMeeting: Activity = {
      type: "networkMeeting",
      slots: 1,
      description: "Meet contact",
      targetPool: [{ id: "contact-1", name: "Coach Reid", relationship: 60 }],
    };
    const plan = suggestYouthWeek(state, [...available, watchVideo, networkMeeting]);
    expect(plan.map(({ activity }) => activity.type)).toEqual([
      "schoolMatch",
      "study",
      "watchVideo",
      "networkMeeting",
      "rest",
      "rest",
    ]);
    for (const { day, activity } of plan) state.schedule = addActivity(state.schedule, activity, day);
    expect(state.schedule.activities.every(Boolean)).toBe(true);
  });

  it("preserves a chosen return visit and its question without adding another watch", () => {
    const state = makeState();
    state.schedule = addActivity(state.schedule, { ...followUp, targetId: "subject", targetPool: undefined,
      eyeTestFollowUp: { markId: "original", condition: "underPressure" } }, 3);
    const plan = suggestYouthWeek(state, available);
    expect(plan.every(({ day, activity }) => day !== 3 && ["study", "rest"].includes(activity.type))).toBe(true);
  });

  it("prepares an existing client case without sending a dossier or accepting a new job", () => {
    const state = makeState();
    state.finances = { ...state.finances!, clientFieldwork: [{
      id: "brief", kind: "brief", playerId: "subject", clubId: "club", fee: 100,
      opened: { season: 2, week: 6 }, due: { season: 2, week: 8 }, status: "active",
    }] };
    const plan = suggestYouthWeek(state, available);
    expect(plan.slice(0, 2).map(({ activity }) => [activity.type, activity.targetId])).toEqual([
      ["followUpSession", "subject"], ["writeReport", "subject"],
    ]);
    expect(state.finances.clientFieldwork?.[0].status).toBe("active");
  });

  it("can draft a formal report alongside a client question that accepts retained evidence", () => {
    const state = makeState();
    const job = { id: "archival", status: "active", playerId: "subject", opened: { season: 2, week: 6 },
      question: { kind: "trialReadiness", evidenceRule: "retained" } };
    state.finances = { ...state.finances!, clientFieldwork: [job] } as unknown as NonNullable<GameState["finances"]>;
    expect(suggestYouthWeek(state, available).some(({ activity }) =>
      activity.type === "writeReport" && activity.targetId === "subject")).toBe(true);
  });

  it("leaves an open commissioned afternoon available for the owner and avoids overlapping multi-day suggestions", () => {
    const state = makeState();
    const job = { id: "club-visit", status: "active", playerId: "subject", question: { kind: "secondWatch", evidenceRule: "commissionVisit" },
      visit: { status: "open", week: state.currentWeek, season: state.currentSeason, day: 1 } };
    state.finances = { ...state.finances!, clientFieldwork: [job] } as unknown as NonNullable<GameState["finances"]>;
    const plan = suggestYouthWeek(state, available);
    expect(plan.some(({ day, activity }) => day <= 1 && day + activity.slots > 1)).toBe(false);
    expect(plan.some(({ activity }) => activity.type === "writeReport")).toBe(false);
    expect(plan.find(({ activity }) => activity.type === "schoolMatch")?.day).toBe(2);
  });

  it("alternates a shortlisted player's eligible return visit with finding new prospects", () => {
    const state = makeState();
    state.watchlist = ["subject"];
    expect(suggestYouthWeek(state, available)[0].activity.type).toBe("schoolMatch");
    state.currentWeek++;
    state.schedule = createWeekSchedule(state.currentWeek, state.currentSeason);
    expect(suggestYouthWeek(state, available)[0].activity).toMatchObject({ type: "followUpSession", targetId: "subject" });
  });

  it("offers only recovery to an exhausted scout and respects a closed week", () => {
    const state = makeState();
    state.scout.fatigue = 90;
    expect(suggestYouthWeek(state, available).map(({ activity }) => activity.type)).toEqual(Array(7).fill("rest"));
    state.schedule.completed = true;
    expect(suggestYouthWeek(state, available)).toEqual([]);
  });
});
