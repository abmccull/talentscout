import { describe, expect, it, vi } from "vitest";
import type { GameState, ReflectionJournalEntry, ScoutSkill } from "@/engine/core/types";
import { getCheckedSources, getCoachingPatterns, getPreReceptionSheet, getReviewedCalls } from "@/engine/scout/careerCoaching";
import { exerciseAtSettlement, nextPracticeExercise, validPracticeAnswer } from "@/engine/scout/practiceExercises";
import { createTrainingFilm, eyeTestFrameAt, playEyeTestClip, type EyeTestClip } from "@/engine/observation/eyeTestPossessions";

function history() {
  return {
    seed: "coach", scout: { id: "scout", skills: { tacticalUnderstanding: 15, psychologicalRead: 12 } },
    observations: {}, reflectionJournal: {}, clubs: { a: { name: "River" } },
    alumniRecords: ["one", "two", "three", "injury", "no-opportunity", "foreign"].map(id => ({
      id, playerId:id, caseId:id, placedSeason:1, placedWeek:3, placedClubId:"a", milestones:[],
      placementReportId:id, originatingReportId:id, seasonStats:[1,2].map(season => ({
        season, clubId:"a", source:"canonicalCompetition", postPlacementMinutes:id === "no-opportunity" ? 0 : id === "two" ? 600 : 110,
      })),
    })),
    reports:{}, placementReports:{}, recommendationReviews:{},
  } as unknown as GameState;
}

function reviewedCareer() {
  const state=history();
  for (const {id} of state.alumniRecords) {
    Object.assign(state.reports,{[id]:{ id, playerId:id, caseId:id, scoutId:id === "foreign" ? "someone" : "scout",
      submittedSeason:1, submittedWeek:2, seniorMinutesForecast:"sustainedMinutes" }});
    Object.assign(state.placementReports,{[id]:{id, caseId:id, scoutId:"scout", targetClubId:"a", clubResponse:"accepted", reportId:id, offer:{terms:{position:"CB"}}}});
    Object.assign(state.recommendationReviews,{[id]:{ id, caseId:id, reportId:id, playerId:id, placementReportId:id,
      placementMovementId:"move", clubId:"a", completedSeason:3, completedWeek:1, status:"complete", checkpoint:"twoSeasons", evidenceLevel:"full",
      outcomeEvidence:{ clubIdAtReview:"a", pathwayStatus:"firstTeam", appearances:8, weeksMissed:id === "injury" ? 12 : 0 } }});
  }
  return state;
}

describe("scout coaching", () => {
  it("uses dated forecasts, separate players and attributable opportunities for a personal coaching pattern",() => {
    const state=reviewedCareer();
    const calls=getReviewedCalls(state);
    expect(calls).toHaveLength(5);
    expect(calls.find(c=>c.playerId === "one")).toMatchObject({ season:1, week:2, reviewedSeason:3, reviewedWeek:1, verdict:"challenged" });
    expect(calls.find(c=>c.playerId === "injury")).toMatchObject({ verdict:"open", explanation:expect.stringContaining("12 weeks") });
    expect(calls.find(c=>c.playerId === "no-opportunity")?.verdict).toEqual("open");
    const patterns=getCoachingPatterns([...calls,...calls]);
    expect(patterns).toHaveLength(1);
    expect(patterns[0]).toMatchObject({group:"Regular senior minutes · defenders", assessment:"Practice opportunity",supported:1});
    expect(patterns[0].peers).toHaveLength(3);
    state.alumniRecords[1].seasonStats.forEach(s => s.clubId="another");
    expect(getCoachingPatterns(getReviewedCalls(state))).toEqual([]);
  });

  it("attributes a late debut at its recorded week even before a fresh season total exists", () => {
    const state = reviewedCareer();
    const player = state.alumniRecords[0];
    state.reports.one.seniorMinutesForecast = "debut";
    Object.assign(player, { placedWeek: 20, currentClubId: "other", seasonStats: [],
      milestones: [{ type:"firstTeamDebut", season:3, week:10, notified:true, description:"First competitive appearance" }] });
    state.recommendationReviews.one.completedWeek = 20;
    state.playerMovementHistory = [{ id:"transfer-after", playerId:"one", type:"permanentTransfer", season:3, week:14, fromClubId:"a", toClubId:"other" }];
    const verdict = () => getReviewedCalls(state).find(c=>c.playerId === "one")?.verdict;
    expect(verdict()).toBe("supported");
    state.playerMovementHistory[0].week = 9;
    expect(verdict()).toBe("open");
    state.playerMovementHistory[0].week = 10;
    expect(verdict()).toBe("open");
  });

  it("keeps a mid-season loan and return unresolved when aggregate minutes cannot identify the club", () => {
    const state = reviewedCareer();
    state.playerMovementHistory = [
      { id:"loan", playerId:"two", type:"loanStart", season:2, week:5, fromClubId:"a", toClubId:"b" },
      { id:"back", playerId:"two", type:"loanReturn", season:2, week:20, fromClubId:"b", toClubId:"a" },
    ];
    state.alumniRecords[1].seasonStats[0].postPlacementMinutes = 40;
    expect(getReviewedCalls(state).find(c=>c.playerId==="two")?.verdict).toBe("open");
    state.playerMovementHistory[0].playerId = "someone-else";
    state.playerMovementHistory[1].playerId = "someone-else";
    expect(getReviewedCalls(state).find(c=>c.playerId==="two")?.verdict).toBe("supported");
  });

  it("presents a finite, reproducible held-out curriculum with no future film frame in the preview",() => {
    const state=history();
    for (const skill of ["tacticalUnderstanding","potentialAssessment","psychologicalRead"] as ScoutSkill[]) {
      const used:string[]=[];
      state.scout.development={lessons:[]};
      let exercise=nextPracticeExercise(state,skill);
      while(exercise) {
        expect(used).not.toContain(exercise.id);
        expect(nextPracticeExercise(state,skill)).toEqual(exercise);
        expect(validPracticeAnswer(exercise,{exerciseId:exercise.id, answer:50})).toBe(false);
        if(exercise.preview) {
          const { clip, actorId, seconds } = exercise.resolution!;
          expect(clip).toMatchObject({ v: 2, sourceId: expect.stringMatching(/^practice:/) });
          expect(exercise.preview.frames.at(-1)!.seconds).toBeLessThan(seconds);
          expect(exercise.feedback).toContain(`At ${seconds}s`);
          const outcome = eyeTestFrameAt(playEyeTestClip(clip), seconds);
          expect(outcome.facts[actorId]).toBeDefined();
          expect(clip.actors.every(actor => actor.contextual)).toBe(true);
        }
        used.push(exercise.id);
        state.scout.development.completedExercises=[...used];
        exercise=nextPracticeExercise(state,skill);
      }
      expect(used.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("uses the career recorder for all twelve film studies, retaining booked answers on rollback", () => {
    const state = history();
    state.scout.development = { lessons: [], completedExercises: [] };
    state.observationRecordingVersion = 3;
    try {
      for (let i = 0; i < 12; i++) {
        vi.stubEnv("NEXT_PUBLIC_OBSERVATION_RECORDING_VERSION", "3");
        const lesson = nextPracticeExercise(state, "technicalEye")!;
        expect(lesson.id).toMatch(/^film:v3:/);
        expect(lesson.resolution!.clip.v).toBe(3);
        expect(lesson.preview!.frames.at(-1)!.seconds).toBeLessThan(lesson.resolution!.seconds);
        vi.stubEnv("NEXT_PUBLIC_OBSERVATION_RECORDING_VERSION", "2");
        expect(exerciseAtSettlement(state, "technicalEye", lesson.id)).toEqual(lesson);
        const rolledBack = nextPracticeExercise(state, "technicalEye")!;
        expect(rolledBack.id).toBe(lesson.id.replace("v3", "v2"));
        vi.stubEnv("NEXT_PUBLIC_OBSERVATION_RECORDING_VERSION", "3");
        expect(exerciseAtSettlement(state, "technicalEye", rolledBack.id)).toEqual(rolledBack);
        state.scout.development.completedExercises!.push(i % 2 ? lesson.id : rolledBack.id);
      }
      expect(nextPracticeExercise(state, "technicalEye")).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("allows a trained scout to compare three actual marked receivers and excludes borrowed or unmarked accounts",() => {
    const state=history();
    // These notebook pages were saved before v2. They retain the original five-stop film geometry.
    const base=exerciseAtSettlement(state, "tacticalUnderstanding", "film:0")!.preview!.clip;
    expect(base.v).toBe(1);
    const receivers = ["a","b","c","uncited"];
    for(const playerId of receivers) {
      const clip={...base, id:playerId, pattern:"supportAngle" as const, actors:base.actors.map(a=>a.role === "runner" ? {...a,id:playerId} : a)} as EyeTestClip;
      state.reflectionJournal[playerId]={ id:playerId, week:2, season:1, eyeTestClips:[clip],
        eyeTestMarks:playerId === "uncited" ? [] : [{playerId,clipId:clip.id}] } as ReflectionJournalEntry;
    }
    expect(getPreReceptionSheet(state).map(row=>row.playerId)).toEqual(["a","b","c"]);
    const matched = getPreReceptionSheet(state, "marked");
    const space = getPreReceptionSheet(state, "space");
    expect(matched.length + space.length).toBe(3);
    state.scout.skills.tacticalUnderstanding=14;
    expect(getPreReceptionSheet(state)).toEqual([]);
    expect(getCheckedSources(state)).toEqual([]);
    Object.assign(state, { finances: { clientFieldwork: [
      { id: "checked", playerId: "a", verifiedObservationId: "checked", staffNote: { employeeName: "Lee", readings: ["Watched the run."] } },
      { id: "borrowed", playerId: "a", verifiedObservationId: "borrowed", staffNote: { employeeName: "Dana", readings: ["Another account."] } },
      { id: "parent", playerId: "a", verifiedObservationId: "hearsay", staffNote: { employeeName: "Dana", readings: ["Another account."] } },
      { id: "empty", playerId: "a", verifiedObservationId: "empty", staffNote: { employeeName: "Dana", readings: ["Another account."] } },
    ] }, observations: {
      checked: { playerId: "a", scoutId: "scout", week: 4, season: 1, context:"liveMatch", notes: ["Closed the lane."], eyeTestMarkIds:["own-mark"], flaggedMoments:[], attributeReadings: [] },
      empty: { playerId:"a", scoutId:"scout", context:"liveMatch", notes:[], flaggedMoments:[], attributeReadings:[] },
      hearsay: { playerId:"a", scoutId:"scout", context:"parentCoachMeeting", notes:["A parent praised his movement."], flaggedMoments:[], attributeReadings:[] },
      borrowed: { playerId: "a", scoutId: "staff", notes: ["Independent?"] },
    } });
    expect(getCheckedSources(state)).toEqual([expect.objectContaining({ id:"checked", author:"Lee", checked:"Closed the lane." })]);
    state.scout.skills.psychologicalRead=11;
    expect(getCheckedSources(state)).toEqual([]);
  });

  it("reopens an archived first-hand reception between stops at the dated contact", () => {
    const state = history();
    const clip = createTrainingFilm("archived-receiver", 0);
    // Use a recorded passage with an identified, personally marked receiver as a compacted game fixture.
    clip.sourceId = "fixture:past-match";
    clip.id = clip.sourceId + "/film/2/0";
    const transfer = clip.ballTravel.find(journey => journey.toId && journey.toId !== journey.fromId)!;
    const actor = clip.actors.find(actor => actor.id === transfer.toId)!;
    delete actor.contextual;
    state.reports = { filed: { id: "filed", playerId: actor.id, scoutId: "scout", evidenceAssessment: {
      filedFilm: [clip], witnessedMarks: [{ id: "mark", playerId: actor.id, clipId: clip.id }],
    } } } as unknown as GameState["reports"];
    const [row] = getPreReceptionSheet(state);
    expect(row.playerId).toBe(actor.id);
    expect(row.atSeconds).toBe(Math.ceil(transfer.end * 20) / 20);
    const film = playEyeTestClip(clip);
    expect(row.frame).toBe(eyeTestFrameAt(film, row.atSeconds - 0.5).facts[actor.id].description);
    expect(row.received).toBe(eyeTestFrameAt(film, row.atSeconds).facts[actor.id].description);
  });
});
