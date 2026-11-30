import "fake-indexeddb/auto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { countScheduledStudySessions } from "@/engine/career/courses";
import { createWeekSchedule } from "@/engine/core/calendar";
import type { GameState, Observation, Scout } from "@/engine/core/types";
import { awardDevelopmentLesson, getScoutObservationTools, recordJudgmentPractice } from "@/engine/scout/development";
import { projectAfterHandwrittenWatch } from "@/engine/scout/abilityProjection";
import { getPracticeProspects, planCasePractice, resolveCasePractice } from "@/engine/scout/developmentPractice";
import { nextPracticeExercise } from "@/engine/scout/practiceExercises";
import { useGameStore } from "@/stores/gameStore";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

let career: GameState;
let scout: Scout;
let playerId: string;

beforeAll(async () => {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Ellis", scoutLastName: "Ward", scoutAge: 26, specialization: "youth",
    difficulty: "normal", worldSeed: "practice-week", selectedCountries: ["england"],
    startingCountry: "england", nationality: "English",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  career = useGameStore.getState().gameState!;
  scout = career.scout;
  playerId = Object.values(career.unsignedYouth)[0].player.id;
});

function observation(id: string, session: string, who = scout.id): Observation {
  return { id, sourceSessionId: session, scoutId: who, playerId, week: 2, season: 1,
    context: "schoolMatch", flaggedMoments: [], notes: [],
    attributeReadings: [{ attribute: "passing", perceivedValue: 10, confidence: 0.6, observationCount: 1 }] };
}

function readyToStudy(): GameState {
  return { ...career, currentWeek: 5, openingCase: undefined, activeObservationSession: undefined,
    schedule: createWeekSchedule(5, 1), observations: {
      first: observation("first", "school"),
      second: observation("second", "academy"),
      third: observation("third", "academy"),
      employee: observation("employee", "staff", "assistant"),
    } };
}

describe("learning from a scouting career", () => {
  it("earns bounded judgment practice, with independent tests worth more and no replay credit", () => {
    const mark = { season: 1, week: 3, playerId, skill: "tacticalUnderstanding" as const,
      sessionId: "watch-a", independentTest: false, description: "Marked the runner's movement." };
    const novice = recordJudgmentPractice(scout, mark);
    expect(novice.development?.lessons[0].skillXp).toEqual({ playerJudgment: 1, tacticalUnderstanding: 2 });
    const restraint = recordJudgmentPractice(scout, { ...mark, skill: "playerJudgment", withheld: true });
    expect(restraint.development?.lessons[0].skillXp).toEqual({ playerJudgment: 1 });
    expect(recordJudgmentPractice(novice, { ...mark, sessionId: "reopen" })).toBe(novice);
    expect(recordJudgmentPractice(novice, { ...mark, playerId: "another" })).toBe(novice);
    const tested = recordJudgmentPractice(novice, { ...mark, sessionId: "watch-b", week: 4, independentTest: true });
    expect(tested.development?.lessons[0].skillXp.playerJudgment).toBe(3);
    expect(recordJudgmentPractice(tested, { ...mark, sessionId: "stale", week: 1 })).toBe(tested);
    const full = ["b", "c", "d"].reduce((s, id) => recordJudgmentPractice(s, {
      ...mark, week: 4, sessionId: id, playerId: id,
    }), tested);
    expect(full.development?.watchWeek?.playerIds).toEqual([playerId, "b", "c"]);
  });

  it("uses independently marked football to refine an established forecast without inventing attributes", () => {
    const player = { ...Object.values(career.unsignedYouth)[0].player, age: 16, currentAbility: 62, potentialAbility: 184 };
    const experienced = { ...scout, skills: { ...scout.skills, potentialAssessment: 20 } };
    const novice = { ...scout, skills: { ...scout.skills, potentialAssessment: 2 } };
    const measured = observation("measured", "measured");
    const first: Observation = { ...observation("mark-a", "pitch-a"), attributeReadings: [],
      context: "schoolMatch", firsthandSkills: ["tacticalUnderstanding"] };
    const second: Observation = { ...first, id: "mark-b", sourceSessionId: "pitch-b", context: "youthTournament" };
    expect(projectAfterHandwrittenWatch(player, experienced, [measured], first)).toBeUndefined();
    expect(projectAfterHandwrittenWatch(player, experienced, [first], second)).toBeUndefined();
    expect(projectAfterHandwrittenWatch(player, experienced, [measured, first], { ...second, sourceSessionId:"pitch-a" })).toBeUndefined();
    expect(projectAfterHandwrittenWatch(player, experienced, [measured, { ...first, matchId: "one-fixture" }],
      { ...second, watchSourceId: "fixture:one-fixture" })).toBeUndefined();
    expect(projectAfterHandwrittenWatch(player, experienced, [measured, first], { ...second, firsthandSkills:[] })).toBeUndefined();
    expect(projectAfterHandwrittenWatch(player, experienced, [measured, first], { ...second, context:first.context })).toBeUndefined();
    const learned = projectAfterHandwrittenWatch(player, experienced, [measured, first], second)!;
    const early = projectAfterHandwrittenWatch(player, novice, [measured, first], second)!;
    expect(learned.paConfidence).toBeGreaterThan(early.paConfidence);
    expect(learned.perceivedPAHigh - learned.perceivedPALow).toBeLessThanOrEqual(early.perceivedPAHigh - early.perceivedPALow);
    expect(learned.perceivedCA).toBe(early.perceivedCA);
    const state = readyToStudy();
    state.observations = { first };
    state.scout = { ...scout, development: { focus: "tacticalUnderstanding", lessons: [] } };
    expect(getPracticeProspects(state)).toHaveLength(1);
  });

  it("a trained skill unlocks a practical tool and XP cannot exceed the rating cap", () => {
    const trainee = { ...scout, skills: { ...scout.skills, tacticalUnderstanding: 11, physicalAssessment: 9, technicalEye: 19 },
      skillXp: { tacticalUnderstanding: 109, technicalEye: 189 } };
    expect(getScoutObservationTools(trainee)).toEqual({ compareMovement: false, physicalContext: false });
    const gained = awardDevelopmentLesson(trainee, { id:"case", source:"study", playerId, season:1, week:2,
      description:"Compared changes of direction.", skillXp:{ tacticalUnderstanding: 3, technicalEye: 4 } });
    expect(getScoutObservationTools(gained)).toEqual({ compareMovement: true, physicalContext: false });
    expect(gained.development?.lessons[0].skillXp.technicalEye).toBe(1);
    expect(gained.skills.technicalEye).toBe(20);
  });

  it("a booked study uses an existing day, cannot count toward a course, and settles on the weekly path", async () => {
    useGameStore.setState({ gameState: readyToStudy(), activeSession: null, currentScreen: "training" });
    const store = useGameStore.getState();
    store.setScoutDevelopmentFocus("technicalEye");
    expect(useGameStore.getState().gameState!.scout.skillXp).toEqual(scout.skillXp);
    expect(getPracticeProspects(useGameStore.getState().gameState!).map((p) => p.id)).toEqual([playerId]);
    expect(store.scheduleScoutPractice(playerId, 2)).toBe(true);
    expect(store.scheduleScoutPractice(playerId, 3)).toBe(false);
    const booked = useGameStore.getState().gameState!;
    expect(countScheduledStudySessions(booked.schedule)).toBe(0);
    expect(booked.schedule.activities.filter(Boolean)).toHaveLength(1);
    store.setScoutDevelopmentFocus("physicalAssessment");
    store.startWeekSimulation();
    await useGameStore.getState().fastForwardWeek();
    const end = useGameStore.getState().gameState!;
    expect(end.currentWeek).toBe(6);
    expect(end.scout.development?.lessons[0]).toMatchObject({ playerId, source:"study", skillXp:{ technicalEye:4 } });
    expect(end.observations.second.studiedForDevelopment).toBe(true);
    expect(end.observations.third.studiedForDevelopment).toBe(true);
    expect(end.observations.employee.studiedForDevelopment).toBeUndefined();
    expect(useGameStore.getState().lastWeekSummary?.developmentLessons).toEqual(end.scout.development?.lessons);
    const reread = { ...end, scout: { ...end.scout, development: { ...end.scout.development, lessons: [] } }, schedule: booked.schedule };
    expect(resolveCasePractice(reread)).toBe(reread);
  }, 45000);

  it("books and settles an optional blind exercise once on an existing case study day", async () => {
    useGameStore.setState({ gameState: readyToStudy(), activeSession: null, currentScreen: "training" });
    const store = useGameStore.getState();
    store.setScoutDevelopmentFocus("technicalEye");
    const exercise = nextPracticeExercise(useGameStore.getState().gameState!, "technicalEye")!;
    expect(store.scheduleScoutPractice(playerId, 1, { exerciseId: "unknown", answer: 0 })).toBe(false);
    expect(store.scheduleScoutPractice(playerId, 1, { exerciseId: exercise.id, answer: 2 })).toBe(true);
    const booked = useGameStore.getState().gameState!;
    expect(booked.scout.development?.completedExercises).toBeUndefined();
    expect(booked.schedule.activities[1]?.scoutPractice?.exercise).toEqual({ exerciseId: exercise.id, answer: 2 });
    expect(countScheduledStudySessions(booked.schedule)).toBe(0);
    store.startWeekSimulation();
    await useGameStore.getState().fastForwardWeek();
    const end = useGameStore.getState().gameState!;
    expect(end.scout.development?.completedExercises).toEqual([exercise.id]);
    const lesson = end.scout.development?.lessons.find(l=>l.source==="study");
    expect(lesson?.description).toContain(exercise.feedback);
    expect(lesson?.skillXp).toEqual({ technicalEye: 4 });
    const reopened = { ...end, schedule: booked.schedule };
    expect(resolveCasePractice(reopened)).toBe(reopened);
  }, 45000);

  it("books the suggested subject without mutating the scout's focus on failure or success", () => {
    useGameStore.setState({ gameState: readyToStudy() });
    const store = useGameStore.getState();
    store.setScoutDevelopmentFocus("physicalAssessment");
    const chosen = useGameStore.getState().gameState!;
    expect(store.scheduleScoutPractice("absent-player", 2, undefined, "playerJudgment")).toBe(false);
    expect(useGameStore.getState().gameState).toBe(chosen);
    expect(store.scheduleScoutPractice(playerId, 2, undefined, "playerJudgment")).toBe(true);
    expect(useGameStore.getState().gameState!.scout.development?.focus).toBe("physicalAssessment");
    expect(useGameStore.getState().gameState!.schedule.activities[2]?.scoutPractice?.skill).toBe("playerJudgment");
    const booked = useGameStore.getState().gameState;
    expect(store.scheduleScoutPractice(playerId, 2, undefined, "technicalEye")).toBe(false);
    expect(useGameStore.getState().gameState).toBe(booked);
  });

  it("requires a relevant personal source, and a follow-up actually completed for the target", () => {
    let state = readyToStudy();
    state = { ...state, scout: { ...scout, development: { focus: "physicalAssessment", lessons: [] } } };
    expect(getPracticeProspects(state)).toHaveLength(0);
    state.scout = { ...state.scout, development: { focus: "technicalEye", lessons: [] } };
    const visit = planCasePractice(state, { type: "followUpSession", slots: 1, targetId: playerId, description: "Review" });
    state.schedule.activities[3] = visit;
    expect(resolveCasePractice(state)).toBe(state);
    const next = { ...state, observations: { ...state.observations, fresh: {
      ...observation("fresh", "new"), week:5, context:"followUpSession" as const,
    } } };
    expect(resolveCasePractice(next).scout.development?.lessons[0].skillXp).toEqual({ technicalEye: 4 });
  });
});
