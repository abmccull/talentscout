import "fake-indexeddb/auto";
import { beforeAll, expect, it } from "vitest";
import { useGameStore } from "@/stores/gameStore";
import type { EyeTestMark, GameState, Observation, ReflectionJournalEntry } from "@/engine/core/types";
import { bookDelegateTeamSheet } from "@/stores/actions/bookObservationSchedule";
import { ordinaryCoverageEvents, ordinaryFixtureObservers, ordinaryFixtureVisit, settleOrdinaryFixtureWeek } from "@/engine/finance/ordinaryFixtureCoverage";
import { recordFollowUpReading, recordOwnerFollowUps, setFollowUpQuestion } from "@/engine/observation/followUpQuestions";
import { migrateSaveState } from "@/lib/localSaveCodec";
import { createTrainingFilm, eyeTestFrameAt, playEyeTestClip } from "@/engine/observation/eyeTestPossessions";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";
import { trialRoleQuestion, vacancyBrief } from "@/engine/observation/trialRoleQuestions";

const game = useGameStore.getState;
let opening: GameState;
beforeAll(async () => {
  await game().startNewGame({ scoutFirstName: "Jess", scoutLastName: "Bell", scoutAge: 32, specialization: "youth",
    difficulty: "normal", startingCountry: "england", selectedCountries: ["england"], worldSeed: "ordinary-week-coverage", openingMode: "desk",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 } });
  opening = game().gameState!;
});

function restore(state: GameState) {
  useGameStore.setState({ gameState: state, weekSimulation: null, activeSession: null, activeMatch: null });
}

it("hands a named youth follow-up to a real observer, frees the school visit and files only their dated estimate", async () => {
  restore(opening);
  game().scheduleActivity(game().getAvailableCalendarActivities().find(a => a.type === "schoolMatch")!, 2);
  const scheduled = game().gameState!;
  const event = ordinaryCoverageEvents(scheduled).find(e => e.handoff?.activity.type === "schoolMatch")!;
  const { visit } = ordinaryFixtureVisit(scheduled, event, 2, bookDelegateTeamSheet)!;
  const id = event.handoff!.publicFocus[0];
  expect(id).toBeTruthy();
  const observer = ordinaryFixtureObservers(scheduled,visit)[0];
  if (!scheduled.watchlist.includes(id)) game().toggleWatchlist(id);
  game().setFollowUpQuestion(id, "firstTouch");
  game().bookOrdinaryFixture(event.id, 2, observer.id, id);
  const booked = game().gameState!;
  expect(booked.finances!.ordinaryFixtureBookings?.[0].question).toBe("firstTouch");
  expect(event.handoff!.source.occupiedDays.every(d => !booked.schedule.activities[d])).toBe(true);
  restore(migrateSaveState(JSON.parse(JSON.stringify(booked))));
  game().startWeekSimulation();
  for (let d = 0; d < 8 && game().weekSimulation; d++) await game().advanceDay();
  const after = game().gameState!;
  const latest = after.followUpQuestions?.[id].latest;
  expect(latest).toMatchObject({ observer: observer.name, week: scheduled.currentWeek, season: scheduled.currentSeason });
  const product = after.finances!.staffWorkProducts.find(w => w.id === latest?.evidenceId)!;
  expect(product.fixtureVisit?.attribute).toBe("firstTouch");
  expect(latest?.detail).toContain(product.fixtureVisit!.low + "–" + product.fixtureVisit!.high);
  expect(Object.values(after.observations).some(o => o.id === product.id)).toBe(false);
  expect(migrateSaveState(JSON.parse(JSON.stringify(after))).followUpQuestions).toEqual(after.followUpQuestions);
  const repeat = setFollowUpQuestion(after, id, "firstTouch");
  expect(repeat.followUpQuestions?.[id]).toMatchObject({ previous:latest });
  expect(repeat.followUpQuestions?.[id].latest).toBeUndefined();
  expect(recordFollowUpReading(repeat, id, "firstTouch", latest!)).toBe(repeat);
}, 60000);

it("binds the delegate's answer to the selected question and actual player's matchday actions", () => {
  const event = ordinaryCoverageEvents(opening).find(e => e.type === "attendMatch")!;
  const { visit } = ordinaryFixtureVisit(opening,event,5,bookDelegateTeamSheet)!;
  const id = visit.roster![0];
  const observer = ordinaryFixtureObservers(opening,visit)[0];
  const base = { ...opening, watchlist: [id] };
  const position = opening.players[id].position;
  const brief = trialRoleQuestion(position);
  for (const question of ["receivingPressure", "chanceCreation", brief] as const) {
    restore(base);
    game().setFollowUpQuestion(id, question);
    game().bookOrdinaryFixture(event.id, 5, observer.id, id);
    const booked = game().gameState!;
    expect(booked.finances!.ordinaryFixtureBookings?.[0].question).toBe(question);
    const outcome = settleOrdinaryFixtureWeek(booked, booked, [{ id: event.id, playerRatings: { [id]: {stats:{ keyPasses: 2 }} } }]);
    const latest = outcome.followUpQuestions![id].latest!;
    expect(Boolean(latest.evidenceId)).toBe(question === "chanceCreation");
    expect(latest.detail).toContain(question === "chanceCreation" ? "key passes 2" : "no recorded action");
    if (question === brief) {
      expect(latest.detail).toContain("Field estimate");
      expect(outcome.finances!.staffWorkProducts.at(-1)?.fixtureVisit?.attribute).toBe(vacancyBrief[position].skill);
    }
    const absent = settleOrdinaryFixtureWeek(booked, booked, [{ id:event.id, playerRatings: { [visit.roster![1]]: {stats:{ keyPasses: 2 }} } }]);
    expect(absent.followUpQuestions![id].latest).toMatchObject({ detail:"The player did not play." });
    expect(absent.followUpQuestions![id].latest?.evidenceId).toBeUndefined();
    expect(settleOrdinaryFixtureWeek(booked, outcome, [])).toBe(outcome);
  }
});

it("credits only a fresh field source from the owner, retains uncertainty, and ignores an unrelated simulated scoreline", () => {
  const event = ordinaryCoverageEvents(opening).find(e => e.type === "attendMatch")!;
  const { visit } = ordinaryFixtureVisit(opening,event,5,bookDelegateTeamSheet)!;
  const id = visit.roster![0];
  const obs: Observation = { id:"personal", scoutId:opening.scout.id, playerId:id, week:opening.currentWeek, season:opening.currentSeason,
    matchId:event.id, context:"liveMatch", attributeReadings:[], flaggedMoments:[], notes:[] };
  const earlier: Observation = { ...obs, context:"academyVisit", matchId:undefined, watchSourceId:"earlier-academy-visit" };
  const old = { ...opening, observations:{[obs.id]:earlier}, watchlist:[id] };
  const opened = setFollowUpQuestion(old, id, "chanceCreation");
  expect(recordOwnerFollowUps(opened, opened)).toBe(opened);
  const attended = { ...opened, observations:{...opened.observations, next:{...obs, id:"next"}},
    matchRatings:{[event.id]:{[id]:{source:"attended" as const, fixtureId:event.id, playerId:id, stats:{keyPasses:1}, rating:7, eventCount:1}}} };
  expect(recordOwnerFollowUps(opened, attended).followUpQuestions![id].latest).toMatchObject({ evidenceId:"next", observer:"You", detail:"Match record · key passes 1." });
  const background = { ...attended, matchRatings:{[event.id]:{[id]:{...attended.matchRatings[event.id][id], source:"simulated" as const}}} };
  expect(recordOwnerFollowUps(opened, background).followUpQuestions![id].latest?.evidenceId).toBeUndefined();
  expect(setFollowUpQuestion(opened, "nonexistent", "firstTouch")).toBe(opened);
});

it("carries a new unsigned player's exact role flag from a field visit and respects explicit notebook uncertainty", () => {
  const youth = Object.values(opening.unsignedYouth).find(y => y.player.position === "GK")!;
  const id = youth.player.id;
  const old: Observation = { id:"earlier-field", playerId:id, scoutId:opening.scout.id, week:opening.currentWeek, season:opening.currentSeason,
    context:"schoolMatch", watchSourceId:"earlier-game", activityInstanceId:"school/1", attributeReadings:[], notes:[], flaggedMoments:[] };
  const before = setFollowUpQuestion({ ...opening, watchlist:[id], observations:{ [old.id]:old } }, id, "trial-GK");
  const fresh = { ...old, id:"second-field", watchSourceId:"second-game", activityInstanceId:"school/2" };
  const gathered = { phase:2, attribute:"anticipation" as const, positive:true, description:"Gathered the cross in front of the runner." };
  const dropped = { phase:3, attribute:"anticipation" as const, positive:false, description:"Spilled the high cross at the near post." };
  const result = (flags:Observation["flaggedMoments"], source=fresh.watchSourceId) => {
    const observed = { ...fresh, watchSourceId:source, flaggedMoments:flags };
    return recordOwnerFollowUps(before, { ...before, observations:{ ...before.observations, [fresh.id]:observed } }).followUpQuestions![id].latest;
  };
  expect(result([gathered])).toMatchObject({ evidenceId:fresh.id, direction:"supports" });
  expect(result([dropped])).toMatchObject({ evidenceId:fresh.id, direction:"concerns" });
  expect(result([gathered,gathered])?.direction).toBe("supports");
  expect(result([gathered,dropped])?.direction).toBe("mixed");
  expect(result([gathered], old.watchSourceId)).toBeUndefined();
  expect(result([{...gathered, description:"A clever pass found space for a teammate."}])?.evidenceId).toBeUndefined();
  const journal: ReflectionJournalEntry = { id:"owner-session",sessionId:"owner-session",activityType:"schoolMatch",
    week:old.week,season:old.season,playerIds:[id],observationIds:[fresh.id],notes:[],hypotheses:[],createdAt:1,
    flaggedMoments:[{ id:"flag",playerId:id,phaseIndex:2,minute:12,description:gathered.description,reaction:"needs_more_data",
      momentType:"technicalAction",attributesHinted:["anticipation"],pressureContext:true }] };
  const observation = { ...fresh, sourceSessionId:journal.id, flaggedMoments:[gathered] };
  const read = (entry:ReflectionJournalEntry) => recordOwnerFollowUps(before, { ...before, observations:{...before.observations,[fresh.id]:observation},
    reflectionJournal:{[journal.id]:entry} }).followUpQuestions![id].latest;
  expect(read(journal)?.evidenceId).toBeUndefined();
  expect(read({...journal,flaggedMoments:[{...journal.flaggedMoments![0],reaction:"concerning"}]})?.direction).toBe("concerns");
});

it("preserves a withheld judgment on an actual first touch and does not trade it for an attribute estimate", () => {
  const training = createTrainingFilm("working-scout",0,3);
  const touch = training.events.find(e => e.kind === "receive")!;
  const id = touch.actorId;
  const clip = { ...training, actors: training.actors.map(a => a.id === id ? { ...a, contextual: undefined } : a) };
  const t = Math.ceil(touch.at * 20) / 20;
  const fact = eyeTestFrameAt(playEyeTestClip(clip), t).facts[id];
  const question = { question:"firstTouch" as const, opened:{week:opening.currentWeek, season:opening.currentSeason} };
  const before = {...opening, followUpQuestions:{[id]:question}};
  const observation: Observation = { id:"watch-receive", sourceSessionId:"visit", watchSourceId:clip.sourceId, playerId:id, scoutId:before.scout.id,
    week:before.currentWeek, season:before.currentSeason, context:"followUpSession", attributeReadings:[{attribute:"firstTouch",rangeLow:11,rangeHigh:15,
      perceivedValue:13, confidence:.6, observationCount:1}], flaggedMoments:[], notes:[] };
  const mark: EyeTestMark = {id:"marked-reception",clipId:clip.id, phaseIndex:0, frameIndex:Math.floor(t / 2), atSeconds:t, playerId:id,
    factId:fact.id, description:fact.description,supported:fact.classifications,interpretation:"noConclusion", confidence:"tentative",
    reaction:"needs_more_data",nextTest:"See a second reception."};
  const entry: ReflectionJournalEntry = { id:"visit", sessionId:"visit", ...question.opened, activityType:"followUpSession",
    playerIds:[id], notes:[], hypotheses:[], eyeTestMarks:[mark], eyeTestClips:[clip], createdAt:0 };
  const after = {...before, observations:{...before.observations, [observation.id]:observation}, reflectionJournal:{visit:entry}};
  const result = recordOwnerFollowUps(before, after);
  expect(result.followUpQuestions?.[id].latest?.detail).toContain("left this question open");
  expect(result.followUpQuestions?.[id].latest?.evidenceId).toBeUndefined();
  expect(recordOwnerFollowUps(result, result)).toBe(result);
  const read = fact.classifications.find(c => c !== "noConclusion")!;
  const supported = {...after, reflectionJournal:{visit:{...entry, eyeTestMarks:[{...mark, interpretation:read, reaction:"promising" as const}]}}};
  expect(recordOwnerFollowUps(before,supported).followUpQuestions?.[id].latest).toMatchObject({evidenceId:mark.id,direction:"supports"});
  const first = supported.reflectionJournal.visit.eyeTestMarks[0];
  const second = { ...first, id:"second-receive", reaction:"concerning" as const };
  const revised = { ...supported, reflectionJournal:{visit:{...entry,eyeTestMarks:[first,second]}} };
  expect(recordOwnerFollowUps(before,revised).followUpQuestions?.[id].latest?.direction).toBe("concerns");
  const retracted = {...supported, reflectionJournal:{visit:{...entry,eyeTestMarks:[first,mark]}}};
  expect(recordOwnerFollowUps(before,retracted).followUpQuestions?.[id].latest?.evidenceId).toBeUndefined();
  // Two separate passages from one visit may disagree, while an edited reaction at a single contact is still one reading.
  const replay = { ...clip, id:clip.id + "/next-passage" };
  const contrasting = { ...supported, reflectionJournal:{visit:{...entry,eyeTestClips:[clip,replay],
    eyeTestMarks:[first,{...second,clipId:replay.id}]}} };
  const mixed = recordOwnerFollowUps(before,contrasting);
  expect(mixed.followUpQuestions?.[id].latest?.direction).toBe("mixed");
  expect(mixed.followUpWatchHistory?.[id].firstTouch).toHaveLength(1);
});

it.skipIf(IS_YOUTH_EARLY_ACCESS)("can hand off a personally booked first-team question and still requires the actual team sheet", async () => {
  await game().startNewGame({ scoutFirstName:"Jules",scoutLastName:"Bell",scoutAge:32,specialization:"firstTeam",
    difficulty:"normal", startingCountry:"england",selectedCountries:["england"],worldSeed:"personal-question-handoff",openingMode:"desk",
    skillAllocations:{technicalEye:2,psychologicalRead:2,playerJudgment:2,potentialAssessment:2} });
  const state = game().gameState!;
  const event = ordinaryCoverageEvents(state).find(e => e.type === "attendMatch" && e.country.toLowerCase() === "england")!;
  const details = ordinaryFixtureVisit(state,event,5,bookDelegateTeamSheet)!;
  const id = details.visit.roster![0];
  game().toggleWatchlist(id);
  game().setFollowUpQuestion(id,"defensiveIntervention");
  expect(game().scheduleMatch(event.id,undefined,id)).toBe(true);
  const booked = game().gameState!;
  const handoff = ordinaryCoverageEvents(booked).find(e => e.id === event.id)!;
  const day = handoff.fixedDay!;
  expect(handoff.handoff?.publicFocus).toContain(id);
  const visit = ordinaryFixtureVisit(booked,handoff,day,bookDelegateTeamSheet)!.visit;
  const associate = ordinaryFixtureObservers(booked,visit)[0];
  game().bookOrdinaryFixture(event.id, day, associate.id, id);
  const delegated = game().gameState!;
  expect(handoff.handoff!.source.occupiedDays.every(d => !delegated.schedule.activities[d])).toBe(true);
  game().startMatch(event.id);
  expect(game().activeMatch).toBeNull();
  const result = settleOrdinaryFixtureWeek(delegated,delegated,[{id:event.id,playerRatings:{[details.visit.roster![1]]:{stats:{tackles:5}}}}]);
  expect(result.followUpQuestions![id].latest?.detail).toBe("The player did not play.");
  expect(result.followUpQuestions![id].latest?.evidenceId).toBeUndefined();
});
