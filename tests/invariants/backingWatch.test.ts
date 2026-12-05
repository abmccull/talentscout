import "fake-indexeddb/auto";
import { beforeAll, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BackingMatchBrief } from "@/components/game/calendar/BackingWatchMatchBrief";
import { useGameStore } from "@/stores/gameStore";
import type { EyeTestMark, GameState, Observation, ReflectionJournalEntry, ScoutReport } from "@/engine/core/types";
import type { SeniorIntroduction } from "@/engine/core/types/seniorIntroduction";
import { applyProspectBackingDecision } from "@/engine/reports/prospectBacking";
import { quoteAgencyPlacement } from "@/engine/finance/agencyPlacementAgreements";
import { ensureClientRelationship } from "@/engine/finance/clientRelationships";
import { backingReportEvidenceAllowed } from "@/engine/finance/backingEvidenceRights";
import { migrateSaveState } from "@/lib/localSaveCodec";
import { AUTOSAVE_SLOT, loadGame } from "@/lib/db";
import { bookDelegateTeamSheet, dateScheduleGrounds } from "@/stores/actions/bookObservationSchedule";
import { backingRoleQuestion, backingWatchEvidence } from "@/engine/finance/backingWatch";
import { backingWatchFixtures, bookBackingVisit } from "@/engine/finance/backingWatchFixtures";
import { cancelOrdinaryFixture, ordinaryCoverageEvents, ordinaryFixtureVisit, settleOrdinaryFixtureWeek } from "@/engine/finance/ordinaryFixtureCoverage";
import { createTrainingFilm, eyeTestFrameAt, playEyeTestClip } from "@/engine/observation/eyeTestPossessions";

const hooks = { teamSheet:bookDelegateTeamSheet,dateGrounds:dateScheduleGrounds };
let state:GameState, caseId:string, clubId:string, playerId:string, fixtureId:string;
beforeAll(async () => {
  await useGameStore.getState().startNewGame({scoutFirstName:"Lee",scoutLastName:"North",scoutAge:35,specialization:"youth",difficulty:"normal",
    startingCountry:"england",selectedCountries:["england"],worldSeed:"backing-watch",openingMode:"desk",
    skillAllocations:{technicalEye:2, psychologicalRead:2, playerJudgment:2, potentialAssessment:2}});
  const opening = useGameStore.getState().gameState!;
  const event = ordinaryCoverageEvents(opening).find(e => e.type === "attendMatch" && e.country.toLowerCase() === "england")!;
  fixtureId = event.id;
  const {visit} = ordinaryFixtureVisit(opening,event,5,bookDelegateTeamSheet)!;
  playerId = visit.roster!.find(id => opening.players[id].position !== "GK")!;
  clubId = Object.keys(opening.clubs).find(id => id !== opening.players[playerId].clubId)!;
  const player = opening.players[playerId], owner = player.contractClubId ?? player.clubId;
  const orig = Object.values(opening.clubs).find(c => c.id !== owner && c.id !== clubId)!;
  const club = opening.clubs[clubId], date = {week:1,season:1};
  caseId = "original-trial";
  const intro:SeniorIntroduction = {id:caseId,playerId,clubId:orig.id,ownerClubId:owner,scoutId:opening.scout.id,source:{kind:"report",id:"report"},
    pathway:"transfer",priorMovementIds:[],sent:date,resolved:date,expires:date,status:"declined",
    quoted:quoteAgencyPlacement(opening,{sourceId:caseId,playerId,clubId:orig.id,pathway:"firstTeam"})[0],
    vacancyTrial:{callId:"first-call",position:player.position,incumbentIds:[],date,status:"passed",
      reason:"The coaches backed the trial. The director could not fit the proposed fee and wages into the club's recruitment budget."}};
  state = {...opening, scout:{...opening.scout,primarySpecialization:"firstTeam"}, watchlist:[playerId],
    finances:ensureClientRelationship(opening.finances!,clubId,1,1),
    clubs:{...opening.clubs,[clubId]:{...club,tacticalStyle:{...club.tacticalStyle!,tacticalIdentity:"highPress"},
      playerIds:club.playerIds.filter(id=>opening.players[id]?.position !== player.position)}},
    seniorIntroductions:{[caseId]:intro},reportDeliveries:{[caseId]:{id:caseId,caseId:"case",reportId:"report",clubId:orig.id,
      status:"resolved",channel:"seniorIntroduction",deliveredSeason:1,deliveredWeek:1}}};
  state = applyProspectBackingDecision(state,caseId,{kind:"chooseClub",clubId});
  expect(state.prospectBacking?.[caseId]).toMatchObject({status:"investigating",destination:{clubId,question:"defensiveIntervention"},
    history:[{kind:"approach",clubId,date,cost:0}]});
});

it("reuses a dated shareable field note without booking a second visit, preserving private, simulated and unresolved evidence", () => {
  const fixture = { ...state.fixtures[fixtureId], played: true, season: 1, week: 1 };
  const watch: Observation = { id: "filed", playerId, scoutId: state.scout.id, week: 1, season: 1, context: "liveMatch",
    matchId: fixtureId, flaggedMoments: [], notes: [], attributeReadings: [] };
  const rating = { fixtureId, playerId, source: "attended" as const, rating: 6.8, eventCount: 2, stats: { tackles: 2 }, minutesPlayed: 90 };
  const s = { ...state, currentWeek: 4, fixtures: { [fixture.id]: fixture }, observations: { filed: watch },
    matchRatings: { [fixtureId]: { [playerId]: rating } } };
  const answer = (s: GameState) => backingWatchEvidence(s, playerId, clubId, "defensiveIntervention", { season: 1, week: 3 });
  expect(answer(s)).toMatchObject({ kind: "ownerWatch", evidenceId: "filed", sourceId: fixtureId, week: 1, detail: "Match record · tackles 2." });
  expect(answer({ ...s, followUpQuestions: { [playerId]: { question: "defensiveIntervention", opened: { season: 1, week: 1 },
    latest: { season: 1, week: 2, sourceId: "early", observer: "You", place: "training", detail: "No action recorded." } } } }))
    .toMatchObject({ evidenceId: "filed", week: 1 });
  expect(answer({ ...s, matchRatings: { [fixtureId]: { [playerId]: { ...rating, source: "simulated" } } } })).toBeUndefined();
  expect(answer({ ...s, observations: { filed: { ...watch, week: 5 } } })).toBeUndefined();
  expect(answer({ ...s, followUpQuestions: { [playerId]: { question: "defensiveIntervention", opened: { season: 1, week: 3 },
    latest: { season: 1, week: 4, sourceId: "return", observer: "You", place: "return", detail: "No evidence." } } } })).toBeUndefined();
  const privateReport = { id: "private", playerId, scoutId: state.scout.id, evidenceObservationIds: [watch.id], intendedClubId: "private-client" } as ScoutReport;
  expect(answer({ ...s, reports: { private: privateReport } })).toBeUndefined();
  expect(backingWatchEvidence(s, playerId, clubId, "receivingPressure")).toBeUndefined();
});

it("ties different questions for the same winger to actual receiving tactics",() => {
  const club = state.clubs[clubId];
  const forStyle = (tacticalIdentity:"highPress"|"wingPlay"|"counterAttacking",position:"RW"|"LB"|"RB"="RW") => backingRoleQuestion({...state,clubs:{
    ...state.clubs, [clubId]:{...club,tacticalStyle:{defensiveLine:10,pressingIntensity:10,tempo:10,width:10,directness:10,tacticalIdentity}}}},clubId,position);
  expect(forStyle("highPress")).toMatchObject({question:"defensiveIntervention",context:expect.stringContaining(club.name)});
  expect(forStyle("wingPlay")).toMatchObject({question:"chanceCreation",context:expect.stringContaining("wings")});
  for (const foot of ["LB","RB"] as const) {
    expect(forStyle("wingPlay",foot).question).toBe("trial-" + foot);
    expect(forStyle("counterAttacking",foot)).toMatchObject({question:"defensiveIntervention",context:expect.stringContaining("win the ball back")});
  }
});

it("retains only a matching, already visible, attributable, shareable marked passage",() => {
  const film = createTrainingFilm("working-scout",0,3);
  const touch = film.events.find(e => e.kind === "receive")!;
  const id = touch.actorId, t = Math.ceil(touch.at*20)/20;
  const clip = {...film,actors:film.actors.map(a=>a.id===id ? {...a,contextual:undefined} : a)};
  const fact = eyeTestFrameAt(playEyeTestClip(clip),t).facts[id];
  const mark:EyeTestMark = {id:"touch",clipId:clip.id,phaseIndex:0,frameIndex:1,atSeconds:t,playerId:id,factId:fact.id,
    description:fact.description,supported:fact.classifications,interpretation:fact.classifications.find(c => c !== "noConclusion")!,
    confidence:"tentative",reaction:"interesting",nextTest:""};
  const entry:ReflectionJournalEntry = { id:"visit",sessionId:"visit",...{week:1,season:1},createdAt:0,
    playerIds:[id],activityType:"schoolMatch",notes:[],hypotheses:[],eyeTestMarks:[mark],eyeTestClips:[clip]};
  const original = {...state,currentWeek:3,reflectionJournal:{visit:entry}};
  const get = (s:GameState) => backingWatchEvidence(s,id,clubId,"firstTouch",{week:3,season:1});
  expect(get(original)).toMatchObject({evidenceId:mark.id,atSeconds:t,kind:"mark",observer:"Lee North"});
  expect(backingWatchEvidence(original,id,clubId,"chanceCreation")).toBeUndefined();
  for (const change of [{atSeconds:0},{contextual:true as const},{reaction:"needs_more_data" as const}]) {
    expect(get({...original,reflectionJournal:{visit:{...entry,eyeTestMarks:[{...mark,...change}]}}})).toBeUndefined();
  }
  const privateReport = {id:"exclusive",playerId:id,scoutId:state.scout.id,intendedClubId:"other-client",evidenceAssessment:{witnessedMarks:[mark]}} as ScoutReport;
  expect(get({...original,reports:{private:privateReport}})).toBeUndefined();
});

it("commits Saturday and Sunday to one owner appointment, without moving an occupied Saturday to Monday",() => {
  const owner = bookBackingVisit(state,caseId,fixtureId,"owner",hooks);
  expect(owner.schedule.activities[5]).toMatchObject({type:"attendMatch",targetId:fixtureId,watchQuestionPlayerId:playerId,backingWatch:{caseId,clubId,question:"defensiveIntervention"}});
  expect(owner.schedule.activities[6]?.instanceId).toBe(owner.schedule.activities[5]?.instanceId);
  expect(owner.followUpQuestions?.[playerId].question).toBe("defensiveIntervention");
  expect(bookBackingVisit(owner,caseId,fixtureId,"owner",hooks)).toBe(owner);
  const occupied = {...state,schedule:{...state.schedule,activities:[...state.schedule.activities]}};
  occupied.schedule.activities[5] = {type:"rest",slots:1,description:"Appointment with a club director"};
  expect(bookBackingVisit(occupied,caseId,fixtureId,"owner",hooks)).toBe(occupied);
  expect(backingWatchFixtures(occupied,playerId,hooks.teamSheet).find(f=>f.fixtureId===fixtureId)?.ownerReason).toContain("club director");
  for (const stale of [{...state,currentWeek:16}, {...state,seniorIntroductions:{}}, {...state,scout:{...state.scout,currentClubId:clubId}},
    {...state,clubs:{...state.clubs,[clubId]:{...state.clubs[clubId],playerIds:[...state.clubs[clubId].playerIds,playerId]}}}]) {
    expect(bookBackingVisit(stale,caseId,fixtureId,"owner",hooks)).toBe(stale);
  }
  const brief = (s:GameState, onPitch:string[]) => renderToStaticMarkup(createElement(BackingMatchBrief,{
    state:s,fixtureId,onPitch:new Set(onPitch),focused:new Set<string>(),declaredLineups:true,focus:()=>{}}));
  expect(brief(state,[])).toBe("");
  expect(brief(owner,[])).toContain("Off the pitch at the start of this passage");
  expect(brief(owner,[playerId])).toContain("Focus on " + state.players[playerId].firstName);
});

it("charges actual named cover and cites their report only when the player provides an answer",() => {
  const option = backingWatchFixtures(state,playerId,hooks.teamSheet).find(f=>f.fixtureId===fixtureId)!;
  const observer = option.observers.find(o=>o.kind==="associate")!;
  const booked = bookBackingVisit(state,caseId,fixtureId,observer.id,hooks);
  const row = booked.finances!.ordinaryFixtureBookings![0];
  expect(row).toMatchObject({eventId:fixtureId,observerId:observer.id,backingCaseId:caseId,day:5,fee:observer.fee,question:"defensiveIntervention",specificPlayer:true});
  const restored = migrateSaveState(JSON.parse(JSON.stringify(booked)));
  expect(restored.finances!.ordinaryFixtureBookings![0].backingCaseId).toBe(caseId);
  expect(restored.prospectBacking![caseId].history).toEqual(state.prospectBacking![caseId].history);
  const cancelled = cancelOrdinaryFixture(restored,row.id);
  expect(cancelled.finances!.balance).toBe(state.finances!.balance);
  expect(cancelled.prospectBacking![caseId].history).toEqual(state.prospectBacking![caseId].history);
  expect(bookBackingVisit(booked,caseId,fixtureId,observer.id,hooks)).toBe(booked);
  const noCash = {...state,finances:{...state.finances!,balance:0}};
  expect(bookBackingVisit(noCash,caseId,fixtureId,observer.id,hooks)).toBe(noCash);
  const target = {...booked,currentWeek:2};
  const absent = Object.keys(state.players).find(p=>p!==playerId)!;
  const noMinutes = settleOrdinaryFixtureWeek(booked,target,[{id:fixtureId,playerRatings:{[absent]:{}}}]);
  expect(noMinutes.finances!.balance).toBe(booked.finances!.balance-row.fee-row.expenses);
  expect(noMinutes.followUpQuestions?.[playerId].latest?.detail).toContain("did not play");
  expect(backingWatchEvidence(noMinutes,playerId,clubId,"defensiveIntervention")).toBeUndefined();
  const watched = settleOrdinaryFixtureWeek(booked,target,[{id:fixtureId,playerRatings:{[playerId]:{stats:{tackles:1}}}}]);
  expect(backingWatchEvidence(watched,playerId,clubId,"defensiveIntervention")).toMatchObject({kind:"staffWatch",observer:observer.name,sourceId:row.id,detail:expect.stringContaining("tackles 1")});
  expect(watched.finances!.balance).toBe(booked.finances!.balance-row.fee-row.expenses);
  expect(watched.prospectBacking![caseId].history).toMatchObject([{kind:"approach",cost:0},{kind:"watch",sourceId:row.id+"/attendance",cost:row.fee+row.expenses}]);
  expect(noMinutes.prospectBacking![caseId].history.at(-1)?.cost).toBe(row.fee+row.expenses);
});

it("preserves restrictions when a new report copies private film, including superseded reports",() => {
  const observation:Observation = {id:"client-watch",scoutId:state.scout.id,playerId,watchSourceId:"client-visit",eyeTestMarkIds:["client-mark"],
    week:1,season:1,context:"liveMatch",attributeReadings:[],flaggedMoments:[],notes:[]};
  const original = {id:"private",scoutId:state.scout.id,playerId,intendedClubId:"other-club",evidenceObservationIds:[observation.id]} as ScoutReport;
  const copied = {...original,id:"wide",intendedClubId:undefined,evidenceObservationIds:[],evidenceWatchSourceIds:["client-visit"],supersedesReportId:original.id};
  const scoped = {...state,observations:{[observation.id]:observation},reports:{private:original,wide:copied}};
  expect(backingReportEvidenceAllowed(scoped,copied,clubId)).toBe(false);
  expect(backingReportEvidenceAllowed(scoped,{...copied,evidenceWatchSourceIds:["independent-return"]},clubId)).toBe(true);
});

it("autosaves a completed booked match and its unanswered question without a second user action",async () => {
  const booked = bookBackingVisit(state,caseId,fixtureId,"owner",hooks);
  const injured = {...booked.players[playerId],injured:true,injuryWeeksRemaining:1};
  useGameStore.setState({gameState:{...booked,players:{...booked.players,[playerId]:injured}},activeMatch:null,activeSession:null,weekSimulation:null});
  const game = useGameStore.getState;
  await game().flushGameplaySave();
  expect((await loadGame(AUTOSAVE_SLOT))?.fixtures[fixtureId].played).toBe(false);
  game().startMatch(fixtureId);
  const n = game().activeMatch!.phases.length;
  for (let i=1;i<n;i++) game().advancePhase();
  game().endMatch();
  expect(game().currentScreen).toBe("matchSummary");
  await expect.poll(async () => (await loadGame(AUTOSAVE_SLOT))?.fixtures[fixtureId].played,{timeout:15000,interval:300}).toBe(true);
  const saved = (await loadGame(AUTOSAVE_SLOT))!;
  expect(saved.matchRatings?.[fixtureId]).toBeDefined();
  expect(saved.followUpQuestions?.[playerId].latest).toMatchObject({sourceId:fixtureId,observer:"You",detail:"The player did not play."});
  expect(saved.followUpQuestions?.[playerId].latest?.evidenceId).toBeUndefined();
},30000);
