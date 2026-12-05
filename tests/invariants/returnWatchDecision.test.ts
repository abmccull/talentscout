import "fake-indexeddb/auto";
import { beforeAll, expect, it } from "vitest";
import { useGameStore } from "@/stores/gameStore";
import { bookDelegateTeamSheet } from "@/stores/actions/bookObservationSchedule";
import type { GameState, Observation, StaffScoutingWorkProduct } from "@/engine/core/types";
import { allowsReservationFocus, compareReturnReadings, ownerReturnFixtureDay, returnDayAlternative, returnWatchBrief } from "@/engine/observation/returnWatchDecision";
import { questionReadings, recordFollowUpReading, setFollowUpQuestion } from "@/engine/observation/followUpQuestions";
import { ordinaryCoverageEvents, ordinaryFixtureVisit } from "@/engine/finance/ordinaryFixtureCoverage";
import { migrateSaveState } from "@/lib/localSaveCodec";
import { AUTOSAVE_SLOT, loadGame } from "@/lib/db";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";

it("describes an adverse, repeated, conflicting and inconclusive return in the scout's book", () => {
  const evidence = { season: 1, week: 2, place: "County ground", sourceId: "game", observer: "You", detail: "Lost the runner.", evidenceId: "notes", direction: "concerns" as const };
  expect(compareReturnReadings(undefined,evidence)).toContain("raises a concern");
  expect(compareReturnReadings(evidence,evidence)).toContain("same concern");
  expect(compareReturnReadings({...evidence,direction:"supports"},evidence)).toContain("different directions");
  expect(compareReturnReadings(evidence,{...evidence,direction:"mixed"})).toContain("strength and a concern");
  expect(compareReturnReadings(undefined,{...evidence,evidenceId:undefined})).toContain("no answer");
});

const game = useGameStore.getState;
const fresh = (specialization: "youth" | "firstTeam" | "regional" | "data") => game().startNewGame({
  scoutFirstName:"Ray", scoutLastName:"Hall", scoutAge:31, specialization, difficulty:"normal", startingCountry:"england",
  selectedCountries:["england"],worldSeed:"return-football-"+specialization,openingMode:"desk",
  skillAllocations:{technicalEye:2, psychologicalRead:2,playerJudgment:2,potentialAssessment:2},
});
let base: GameState, playerId: string, firstLook: Observation;
beforeAll(async () => {
  await fresh("youth");
  base = game().gameState!;
  playerId = Object.values(base.players).find(p=>p.position==="CM")!.id;
  firstLook = { id:"first-look", watchSourceId:"fixture:match-a",playerId,scoutId:base.scout.id, context:"liveMatch",
    season:base.currentSeason,week:base.currentWeek, attributeReadings:[{attribute:"firstTouch",perceivedValue:10,confidence:.65,
      observationCount:1,rangeLow:8,rangeHigh:12}],notes:[],flaggedMoments:[] };
});

it("can target an open club brief without misrepresenting the original watch as role evidence", () => {
  const state = { ...base, observations: { [firstLook.id]: firstLook } };
  const open = setFollowUpQuestion(state, playerId, "trial-CM");
  expect(open.followUpQuestions?.[playerId]).toMatchObject({ question: "trial-CM", commissionedFrom: firstLook.id });
  expect(open.followUpQuestions?.[playerId].basis).toBeUndefined();
  expect(questionReadings(open, playerId, "trial-CM")).toEqual([]);
});

it("keeps the named subject, deadline and single booking when planning a return at the director's match", () => {
  const call = { id: "vacancy", playerId, position: "CM" as const, clubId: "buyer", sourceClubId: "seller",
    opened: { season:1, week:1 }, expires: { season:1, week:3 }, reason:"Cover in midfield", fixtureIds:["fixture1"], playersAtPosition:[] };
  const state = { ...base, finances:{...base.finances!, seniorScoutingCall:call} };
  const activity = { type:"attendMatch" as const, slots:1, description:"Director's fixture", seniorCallId:call.id, targetId:"fixture1" };
  expect(allowsReservationFocus(state, activity, playerId)).toBe(true);
  expect(allowsReservationFocus(state, activity, "alternative")).toBe(false);
  expect(allowsReservationFocus({ ...state,currentWeek:4 }, activity, playerId)).toBe(false);
  expect(allowsReservationFocus(state, {...activity,targetId:"another-fixture"}, playerId)).toBe(false);
  expect(allowsReservationFocus(state, {...activity,watchQuestionPlayerId:"alternative"}, playerId)).toBe(false);
});

it("keeps three independent dates across closure, reload and a different observer's copy of the original fixture", () => {
  const state = {...base, observations:{[firstLook.id]:firstLook}};
  const suggested = returnWatchBrief(state,playerId)!;
  expect(suggested).toMatchObject({question:"firstTouch",sourceId:firstLook.id});
  expect(suggested.reason).toContain("8–12/20");
  const open = setFollowUpQuestion(state,playerId,suggested.question);
  expect(open.followUpQuestions?.[playerId].basis?.estimate).toEqual({attribute:"firstTouch",low:8,high:12});
  const original = {sourceId:"ordinary-visit/1/1/match-a",observer:"Colleague",place:"Original fixture",season:base.currentSeason,
    week:base.currentWeek,detail:"Touch estimate",evidenceId:"work-a"};
  expect(recordFollowUpReading(open,playerId,suggested.question,original)).toBe(open);
  const b = {...original,sourceId:"match-b",evidenceId:"work-b",estimate:{attribute:"firstTouch" as const,low:8,high:12}};
  const c = {...original,sourceId:"match-c",evidenceId:"work-c",estimate:{attribute:"firstTouch" as const,low:15,high:17}};
  const d = {...original,sourceId:"match-d",evidenceId:undefined,detail:"The player did not play."};
  let stateAfter = recordFollowUpReading(open,playerId,suggested.question,b);
  expect(compareReturnReadings(open.followUpQuestions![playerId].basis,b)).toContain("overlap");
  stateAfter = setFollowUpQuestion(stateAfter,playerId,null);
  expect(stateAfter.followUpQuestions?.[playerId]).toBeUndefined();
  expect(returnWatchBrief(stateAfter,playerId)).toBeUndefined();
  stateAfter = setFollowUpQuestion(migrateSaveState(structuredClone(stateAfter)),playerId,suggested.question);
  expect(stateAfter.followUpQuestions![playerId].previous).toMatchObject({...b,commissionedFrom:firstLook.id});
  stateAfter = recordFollowUpReading(stateAfter,playerId,suggested.question,c);
  expect(compareReturnReadings(b,c)).toContain("disagree");
  stateAfter = setFollowUpQuestion(stateAfter,playerId,suggested.question);
  stateAfter = recordFollowUpReading(stateAfter,playerId,suggested.question,d);
  expect(compareReturnReadings(c,d)).toContain("Still open");
  expect(recordFollowUpReading(stateAfter,playerId,suggested.question,{...b,sourceId:"ordinary-visit/1/1/match-b"})).toBe(stateAfter);
  expect(questionReadings(stateAfter,playerId,suggested.question).map(r=>r.sourceId)).toEqual(["match-b","match-c","match-d"]);
  expect(stateAfter.schedule).toEqual(base.schedule);
  expect(stateAfter.finances!.balance).toBe(base.finances!.balance);
});

it("surfaces the source of a real disagreement before offering to commission a return", () => {
  const report:StaffScoutingWorkProduct = {id:"alice-report",employeeId:"staff-1",employeeName:"Alice",playerId,createdWeek:base.currentWeek,
    createdSeason:base.currentSeason,status:"awaitingReview",qualityScore:50,signals:[],limitation:"Only one visit.",suggestedConviction:"investigate",
    fixtureVisit:{id:"visit",day:3,kind:"associate",fee:100,attribute:"firstTouch",low:15,high:17,groundName:"North Park",
      disagreement:"Your earlier watch estimated 8–12/20."}};
  const state = {...base,observations:{[firstLook.id]:firstLook},finances:{...base.finances!,staffWorkProducts:[report]}};
  const brief=returnWatchBrief(state,playerId)!;
  expect(brief).toMatchObject({sourceId:report.id,source:"Alice · North Park",question:"firstTouch"});
  expect(brief.reason).toContain("15–17/20");
  expect(brief.reason).toContain("8–12/20");
  const splitPassing = {...state, finances:{...state.finances,staffWorkProducts:[{...report,fixtureVisit:{...report.fixtureVisit!,attribute:"passing" as const}}]}};
  expect(returnWatchBrief(splitPassing,playerId)?.question).toBe("range-passing");
  const commissioned = setFollowUpQuestion(splitPassing,playerId,"range-passing");
  expect(commissioned.followUpQuestions?.[playerId].commissionedFrom).toBe(report.id);
  expect(setFollowUpQuestion(state,playerId,"range-passing")).toBe(state);
  expect(returnWatchBrief({...base,watchlist:[playerId]},playerId)).toBeUndefined();
});

it.skipIf(IS_YOUTH_EARLY_ACCESS).each(["regional","data","firstTeam"] as const)("books, reloads and attends a selective %s return through the career store", async specialty => {
  await fresh(specialty);
  const opening = game().gameState!;
  const event = ordinaryCoverageEvents(opening).find(e => e.type === "attendMatch" && ownerReturnFixtureDay(opening,e.id) !== undefined)!;
  const visit = ordinaryFixtureVisit(opening,event,5,bookDelegateTeamSheet)!.visit;
  const id = visit.roster!.find(p=>opening.players[p]?.position !== "GK")!;
  const prior = {...firstLook,playerId:id,scoutId:opening.scout.id,season:opening.currentSeason,week:opening.currentWeek};
  const lead = specialty === "data" ? {...opening,anomalyFlags:[{id:"league-screen",playerId:id,stat:"goals",direction:"positive" as const,
    severity:2.4,description:"Unusually high goal output in the league.",investigated:false,season:prior.season,week:prior.week}]} :
    {...opening,observations:{...opening.observations,[prior.id]:prior}};
  useGameStore.setState({gameState:lead,activeMatch:null,activeSession:null,weekSimulation:null});
  const brief = returnWatchBrief(lead,id)!;
  expect(brief.sourceId).toBe(specialty === "data" ? "league-screen" : prior.id);
  game().setFollowUpQuestion(id,brief.question);
  const prepared = game().gameState!;
  const day = ownerReturnFixtureDay(prepared,event.id)!;
  const other = returnDayAlternative(prepared,game().getAvailableCalendarActivities(),id,day,event.id)!;
  expect(other).toBeDefined();
  expect(game().scheduleMatch(event.id,undefined,id)).toBe(true);
  await game().flushGameplaySave();
  const saved = (await loadGame(AUTOSAVE_SLOT))!;
  expect(saved.schedule.activities[day]).toMatchObject({watchQuestionPlayerId:id,returnAlternative:{description:other.description}});
  expect(saved.schedule.activities.filter(Boolean).length).toBeGreaterThan(prepared.schedule.activities.filter(Boolean).length);
  useGameStore.setState({gameState:saved});
  game().startMatch(event.id);
  const active = game().activeMatch!;
  expect(active.focusSelections.some(s=>s.playerId===id)).toBe(true);
  for (let phase=1;phase<active.phases.length;phase++) game().advancePhase();
  game().endMatch();
  const done=game().gameState!;
  expect(done.fixtures[event.id].played).toBe(true);
  expect(questionReadings(done,id,brief.question)).toEqual([expect.objectContaining({observer:"You",sourceId:event.id,otherWork:other.description})]);
  await game().flushGameplaySave();
  expect((await loadGame(AUTOSAVE_SLOT))?.followUpWatchHistory).toEqual(done.followUpWatchHistory);
  // Leave the fixture without a witnessed action. Match minutes alone cannot answer a football question.
  useGameStore.setState({gameState:saved, activeMatch:null});
  game().startMatch(event.id);
  const unattendedSubject = game().activeMatch!;
  useGameStore.setState({activeMatch:{...unattendedSubject, focusSelections:[]}});
  game().endMatch();
  const quiet = questionReadings(game().gameState!,id,brief.question);
  expect(quiet).toHaveLength(1);
  expect(quiet[0]).toMatchObject({sourceId:event.id,otherWork:other.description,detail:expect.stringContaining("player appeared")});
  expect(quiet[0].evidenceId).toBeUndefined();
  useGameStore.setState({gameState:prepared,activeMatch:null});
  expect(game().scheduleMatch(event.id)).toBe(true);
  const occupied = game().gameState!.schedule.activities.filter(Boolean).length;
  expect(game().scheduleMatch(event.id,undefined,id)).toBe(true);
  expect(game().gameState!.schedule.activities.filter(Boolean)).toHaveLength(occupied);
  expect(game().gameState!.schedule.activities.find(a=>a?.targetId===event.id)?.returnAlternative).toBeUndefined();
  await game().flushGameplaySave();
},30000);
