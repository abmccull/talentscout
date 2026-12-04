import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { useGameStore } from "@/stores/gameStore";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";
import { fixturesIn } from "../release/openVacancyFieldwork";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { createWeekSchedule } from "@/engine/core/calendar";
import { completeOpeningMandatePool } from "@/engine/finance/goalkeeperMandateOffer";
import { getGoalkeeperMandate, resolveGoalkeeperMandateChoice } from "@/engine/finance/goalkeeperMandate";
import { loadGame, saveGame } from "@/lib/db";

const store = useGameStore.getState;
const game = () => store().gameState!;
const career = (specialization: "youth" | "firstTeam") => store().startNewGame({
  scoutFirstName:"Jo", scoutLastName:"Baker",scoutAge:31,specialization,difficulty:"normal",startingCountry:"england",
  selectedCountries:["england"],worldSeed:"routine-coverage-24",openingMode:"desk",
  skillAllocations:{technicalEye:2, psychologicalRead:2,playerJudgment:2,potentialAssessment:2},
});

it("filing a routine booked keeper watch is the same personal visit as staying and bookmarking the visible actions", async () => {
  await career("youth");
  const initial = completeOpeningMandatePool(game());
  const offer = getGoalkeeperMandate(initial)!;
  const keeper = offer.visits.find(v=>v.role==="keeper")!;
  const accepted = resolveGoalkeeperMandateChoice(initial,{kind:"accept"});
  useGameStore.setState({gameState:{...accepted,currentWeek:keeper.week,schedule:createWeekSchedule(keeper.week,keeper.season)}});
  store().applyGoalkeeperMandateChoice({kind:"book",visitId:keeper.id,cover:"owner"});
  const booked = game().schedule.activities[keeper.day]!;
  store().startObservationSession(booked.type,[{playerId:keeper.playerId,name:offer.keeper.name,position:"GK"}],keeper.playerId,
    {activityInstanceId:getInteractiveActivityCompletionKey(booked,keeper.day)});
  const start = game(), visit = store().activeSession!, alias = visit.fieldAccount!.nextFocus;
  expect(alias).toBeTruthy();
  store().beginSession();
  for (let i=0; i<visit.phases.length; i++) {
    const live=store().activeSession!;
    const spell=live.fieldAccount!.witnessed.find(s=>s.phaseIndex===i)!;
    expect(spell.focus).toBe(alias);
    for (const fact of spell.facts) if (fact.subject?.alias===alias) expect(store().fileFieldFact(fact.factId)).toBe(true);
    if (i<visit.phases.length-1) store().advanceSessionPhase();
  }
  expect(store().finishFieldwork(null)).toBe(true);
  const hand = game(), original = hand.reflectionJournal[visit.id];
  expect(original.fieldAccounts).toHaveLength(visit.phases.length);
  store().loadGame(start);
  expect(store().fileRoutineVisit()).toBe(true);
  const filed = game(), entry = filed.reflectionJournal[visit.id];
  expect(entry.filedAsRoutine).toBe(true);
  expect(entry.fieldAccounts).toEqual(original.fieldAccounts);
  expect(entry.eyeTestMarks).toEqual(original.eyeTestMarks);
  expect(filed.observations).toEqual(hand.observations);
  expect(filed.watchlist).toEqual(start.watchlist);
  expect(filed.finances!.transactions).toEqual(hand.finances!.transactions);
  expect(filed.reports).toEqual(hand.reports);
  expect(filed.inbox.filter(m=>m.id.startsWith("fieldwork-routine/"))).toHaveLength(1);
  expect(store().fileRoutineVisit()).toBe(false);
  await saveGame(4,"Routine field visit",filed);
  store().loadGame((await loadGame(4))!);
  expect(game().reflectionJournal[visit.id]).toEqual(entry);
},90000);

it.skipIf(IS_YOUTH_EARLY_ACCESS)("a routine senior visit keeps the official result and every witnessed spell, with wide or named instructions", async () => {
  await career("firstTeam");
  const opening=game(), fixture=fixturesIn("england")[0];
  store().startMatch(fixture.id);
  const plan=store().activeMatch!, playerId=plan.homeStarterIds![0];
  for (const target of [undefined,playerId]) {
    const prior = {id:"earlier-note",playerId,scoutId:opening.scout.id,season:1,week:1,context:"liveMatch" as const,
      notes:["Follow his next game."],flaggedMoments:[],attributeReadings:[]};
    store().loadGame({...opening,watchlist:target ? [playerId] : opening.watchlist,observations:target ? {[prior.id]:prior}:opening.observations});
    if(target) store().setFollowUpQuestion(target,"firstTouch");
    expect(store().scheduleMatch(fixture.id,undefined,target)).toBe(true);
    store().startMatch(fixture.id);
    const start=game();
    expect(store().activeMatch!.fieldwork!.nextSubjectId).toBe(target??null);
    for(let i=0; i<plan.phases.length; i++) {
      const spell=store().activeMatch!.fieldwork!.spells.at(-1)!;
      for(const row of spell.accounts) if(target && !row.publicSheet && row.playerId===target && spell.subjectId===target) store().markMatchAccount(row.id);
      if(i<plan.phases.length-1) store().advancePhase();
    }
    store().endMatch();
    const hand=game(), manual=hand.fixtures[fixture.id].fieldworkAccount!;
    store().loadGame(start);
    expect(store().fileRoutineVisit()).toBe(true);
    const actual=game(), account=actual.fixtures[fixture.id].fieldworkAccount!;
    expect(account).toEqual({...manual,filedAsRoutine:true});
    expect(actual.fixtures[fixture.id].homeGoals).toBe(hand.fixtures[fixture.id].homeGoals);
    expect(actual.fixtures[fixture.id].awayGoals).toBe(hand.fixtures[fixture.id].awayGoals);
    expect(actual.observations).toEqual(hand.observations);
    expect(actual.finances?.transactions).toEqual(hand.finances?.transactions);
    expect(actual.fieldworkExposureHistory).toEqual(hand.fieldworkExposureHistory);
    expect(actual.watchlist).toEqual(start.watchlist);
    expect(store().fileRoutineVisit()).toBe(false);
    if (!target) expect(account.marks).toEqual([]);
  }
},90000);
