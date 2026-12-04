import "fake-indexeddb/auto";
import { migrateSaveState } from "@/lib/localSaveCodec";
import { beforeAll, expect, it } from "vitest";
import type { GameState } from "@/engine/core/types";
import { useGameStore } from "@/stores/gameStore";
import { bookDelegateTeamSheet } from "@/stores/actions/bookObservationSchedule";
import { ordinaryCoverageEvents, ordinaryFixtureVisit, ordinaryFixtureObservers, settleOrdinaryFixtureWeek, reserveOrdinaryClashes } from "@/engine/finance/ordinaryFixtureCoverage";
import { getFixtureCoverageOptions } from "@/engine/finance/fixtureCoverage";
import { getAgencyCashCalendar } from "@/engine/finance/agencyCashCalendar";
import { territoryContacts, territoryResults } from "@/engine/finance/territoryTrials";
import { createWeekSchedule } from "@/engine/core/calendar";
import { getAgencyRecruitmentCandidates } from "@/engine/finance/employeeRecruitment";
import { hireRecruitmentCandidate } from "@/engine/finance/agency";

const game = useGameStore.getState;
let opening: GameState;
beforeAll(async () => {
  await game().startNewGame({ scoutFirstName: "Lee", scoutLastName: "Field", scoutAge: 36, specialization: "youth",
    difficulty: "normal", startingCountry: "england", selectedCountries: ["england"], worldSeed: "ordinary-week-coverage", openingMode: "desk",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 } });
  opening = game().gameState!;
});

function restore(state: GameState) {
  useGameStore.setState({ gameState: state, weekSimulation: null });
}

it("carries a live territory appointment through the normal weekly advance, pays once and opens a personal referral", async () => {
  restore(opening);
  const host = territoryContacts(opening).find(h => h.country === "england")!;
  game().startTerritoryTrial(host.contact.id);
  const invited = game().gameState!;
  const trial = invited.finances!.territoryTrials![0];
  const event = ordinaryCoverageEvents(invited).find(e => e.id === trial.visits[0].id)!;
  const { visit, expenses } = ordinaryFixtureVisit(invited,event,5,bookDelegateTeamSheet)!;
  const [associate] = getFixtureCoverageOptions(invited,visit);
  game().bookOrdinaryFixture(event.id,5,associate.id);
  const saved = game().gameState!;
  expect(saved.finances!.ordinaryFixtureBookings).toHaveLength(1);
  expect(saved.finances!.balance).toBe(invited.finances!.balance);
  expect(getAgencyCashCalendar(saved)[0].entries.filter(e => e.label.includes(associate.name)).map(e => e.amount)).toEqual([-(expenses + associate.fee)]);
  expect(game().getAvailableCalendarActivities().some(a => a.targetId === event.id)).toBe(false);
  game().bookOrdinaryFixture(event.id,4,associate.id);
  game().withdrawTerritoryTrial(trial.id);
  expect(game().gameState).toBe(saved);
  restore(structuredClone(saved));
  game().startWeekSimulation();
  for (let d = 0; d < 8 && game().weekSimulation; d++) await game().advanceDay();
  const after = game().gameState!;
  expect(after.currentWeek).toBe(opening.currentWeek + 1);
  expect(after.finances!.ordinaryFixtureBookings).toEqual([]);
  const work = after.finances!.staffWorkProducts.find(w => w.fixtureVisit?.id === visit.id)!;
  expect(work).toMatchObject({ employeeId:associate.id, fixtureVisit:{ tournamentId:event.id, groundName:visit.groundName } });
  expect(visit.roster).toContain(work.playerId);
  expect(Object.values(after.observations).filter(o => o.watchSourceId === visit.id)).toEqual([]);
  const payments = after.finances!.transactions.filter(t => t.territoryEventId === event.id && t.employeeCredit?.employeeId === associate.id);
  expect(payments.reduce((n,t)=>n+t.amount,0)).toBe(-associate.fee-expenses);
  const result = territoryResults(after,trial);
  expect(result.costs).toBe(120+associate.fee+expenses);
  expect(after.youthTournaments[event.id].attended).toBe(true);
  expect(settleOrdinaryFixtureWeek(saved,after,[])).toBe(after);
  game().triageStaffWorkProduct(work.id,"keptPrivate");
  expect(game().getAvailableCalendarActivities().some(a => a.staffReferralWatch && a.targetPool?.some(t => t.id === work.playerId))).toBe(true);
}, 60000);

it("ordinary senior cover must reconcile with the match that played and cannot manufacture an appearance", () => {
  restore(opening);
  const event = ordinaryCoverageEvents(opening).find(e => e.type === "attendMatch" && e.country.toLowerCase() === "england")!;
  const { visit, expenses } = ordinaryFixtureVisit(opening,event,5,bookDelegateTeamSheet)!;
  const target = visit.roster![0];
  const [associate] = getFixtureCoverageOptions(opening,visit);
  restore({ ...opening, watchlist:[target] });
  game().bookOrdinaryFixture(event.id,5,associate.id,target);
  const before = game().gameState!;
  const alternate = visit.roster![1];
  const after = settleOrdinaryFixtureWeek(before,{...before, currentWeek:2},[{ id:event.id,playerRatings:{ [alternate]:{} } }]);
  expect(after.finances!.staffWorkProducts.filter(w => w.fixtureVisit?.id === visit.id)).toHaveLength(0);
  expect(after.finances!.balance).toBe(before.finances!.balance-associate.fee-expenses);
  expect(after.inbox.at(-1)?.body).toContain("did not play");
  const noSheet = settleOrdinaryFixtureWeek(before,{...before,currentWeek:2},[]);
  expect(noSheet.finances!.balance).toBe(before.finances!.balance);

  const completed = settleOrdinaryFixtureWeek(before, {...before, currentWeek:2}, [{ id:event.id,
    playerRatings:{ [target]:{ fixturePosition:"CB", stats:{ tackles:3 } } } }]);
  const report = completed.finances!.staffWorkProducts.find(work => work.fixtureVisit?.id === visit.id)!;
  expect(report.fixtureVisit?.attribute).toBe("tackling");
  expect(report.signals[0].statement).toContain("Tackling estimated");
  expect(report.limitation).toContain("delaying the attacker");
  const reloaded = migrateSaveState(JSON.parse(JSON.stringify(completed)));
  expect(reloaded.finances!.staffWorkProducts.find(work => work.id === report.id)).toEqual(report);
});

it("standing instructions only cover another booked field day and can be cancelled until attendance", () => {
  const candidate = getAgencyRecruitmentCandidates(opening,"mentee")[0];
  const f = hireRecruitmentCandidate(opening,candidate.role,candidate.id)!;
  const staffed = { ...opening, finances:{...f, employees:f.employees.map(e => ({...e,currentAssignment:{
    type:"scoutRegion" as const,targetRegion:"england",coverFixtureClashes:true as const,assignedWeek:1,assignedSeason:1}}))}, schedule:createWeekSchedule(1,1) };
  expect(reserveOrdinaryClashes(staffed,bookDelegateTeamSheet)).toBe(staffed);
  restore(staffed);
  const school = game().getAvailableCalendarActivities().find(a=>a.type === "schoolMatch")!;
  game().scheduleActivity(school,2);
  const booked = game().gameState!;
  const reservation = booked.finances!.ordinaryFixtureBookings![0];
  expect(reservation).toMatchObject({day:2,observerKind:"employee",fee:0,standing:true});
  expect(reservation.eventId).not.toBe(school.targetId);
  expect(getFixtureCoverageOptions(booked,{...reservation,id:"different-fixture"}).every(o=>o.id !== reservation.observerId)).toBe(true);
  game().cancelOrdinaryFixture(reservation.id);
  expect(game().gameState!.finances!.ordinaryFixtureBookings).toEqual([]);
  expect(reserveOrdinaryClashes(game().gameState!,bookDelegateTeamSheet).finances!.ordinaryFixtureBookings?.some(b=>b.id===reservation.id)).toBe(false);
});

it("a published foreign fixture needs a genuine local introduction before an associate can be bought", () => {
  const remote = { ...opening, contacts:{} };
  const event = ordinaryCoverageEvents(remote).find(e => e.type === "attendMatch")!;
  const details = ordinaryFixtureVisit(remote,event,5,bookDelegateTeamSheet)!;
  const visit = { ...details.visit,country:"germany" };
  expect(ordinaryFixtureObservers(remote, visit).find(o => o.kind === "associate")).toBeUndefined();
  const contact = { ...Object.values(opening.contacts)[0], country:"germany",type:"localScout" as const,relationship:55,dormant:false };
  const connected = { ...remote,contacts:{[contact.id]:contact} };
  expect(ordinaryFixtureObservers(connected,visit).find(o => o.kind === "associate")).toBeTruthy();
  expect(ordinaryFixtureObservers({...remote,contacts:{[contact.id]:{...contact,dormant:true}}},visit).find(o => o.kind === "associate")).toBeUndefined();
});

it("hands off the actual booked school sheet, restores it on cancellation, and preserves separate owner and staff visits", async () => {
  restore(opening);
  const school = game().getAvailableCalendarActivities().find(a => a.type === "schoolMatch")!;
  game().scheduleActivity(school,2);
  const originally = game().gameState!;
  const event = ordinaryCoverageEvents(originally).find(e => e.handoff?.activity.type === "schoolMatch")!;
  const handoff = event.handoff!;
  const { visit } = ordinaryFixtureVisit(originally,event,2,() => { throw new Error("A handoff must use its saved sheet"); })!;
  const [associate] = ordinaryFixtureObservers(originally,visit);
  const named = handoff.publicFocus[0];
  game().bookOrdinaryFixture(event.id,2,associate.id,named);
  const handed = game().gameState!;
  const reservation = handed.finances!.ordinaryFixtureBookings![0];
  expect(reservation.roster).toEqual(handoff.activity.groundRoster);
  expect(handoff.source.occupiedDays.every(i => !handed.schedule.activities[i])).toBe(true);
  game().scheduleActivity(school,2);
  expect(handoff.source.occupiedDays.every(i => !game().gameState!.schedule.activities[i])).toBe(true);
  restore(structuredClone(handed));
  game().cancelOrdinaryFixture(reservation.id);
  for (const day of handoff.source.occupiedDays) expect(game().gameState!.schedule.activities[day]).toMatchObject({
    instanceId:originally.schedule.activities[day]!.instanceId, groundRoster:originally.schedule.activities[day]!.groundRoster });
  game().bookOrdinaryFixture(event.id,2,associate.id,named);
  const anotherDay = handoff.source.occupiedDays.at(-1)! + 1;
  game().scheduleActivity(school,anotherDay);
  game().startWeekSimulation();
  for (let d = 0; d < 8 && game().weekSimulation; d++) await game().advanceDay();
  const after = game().gameState!;
  expect(after.currentWeek).toBe(2);
  const report = after.finances!.staffWorkProducts.find(w => w.fixtureVisit?.id === reservation.id)!;
  expect(report.fixtureVisit).toMatchObject({groundName:handoff.activity.observationGround!.groundName, originalWatchSourceId:handoff.source.id, day:2});
  expect(handoff.activity.groundRoster).toContain(report.playerId);
  expect(Object.values(after.observations).some(o => o.watchSourceId === handoff.source.id)).toBe(false);
  expect(after.finances!.transactions.filter(t => t.referenceId === reservation.id + "/attendance")).toHaveLength(1);
},60000);

it("co-attendance keeps the owner's full appointment and settles the named observer exactly once", () => {
  restore(opening);
  game().scheduleActivity(game().getAvailableCalendarActivities().find(a=>a.type==="schoolMatch")!,2);
  const first = game().gameState!;
  const event = ordinaryCoverageEvents(first).find(e=>e.handoff?.activity.type==="schoolMatch")!;
  const {visit,expenses} = ordinaryFixtureVisit(first,event,2,bookDelegateTeamSheet)!;
  const [associate] = ordinaryFixtureObservers(first,visit);
  const target=event.handoff!.publicFocus[0];
  game().bookOrdinaryFixture(event.id,2,associate.id,target,"coAttend");
  const together=game().gameState!;
  const booked=together.finances!.ordinaryFixtureBookings![0];
  expect(booked).toMatchObject({mode:"coAttend",observerId:associate.id,originalWatchSourceId:event.handoff!.source.id});
  expect(together.schedule.activities).toEqual(first.schedule.activities);
  expect(together.finances!.balance).toBe(first.finances!.balance);
  game().bookOrdinaryFixture(event.id,2,associate.id,target,"coAttend");
  expect(game().gameState).toBe(together);
  restore(structuredClone(together));
  game().cancelOrdinaryFixture(booked.id);
  expect(game().gameState!.schedule).toEqual(first.schedule);
  expect(game().gameState!.finances!.balance).toBe(first.finances!.balance);
  const closed=settleOrdinaryFixtureWeek(together,{...together,currentWeek:2},[]);
  expect(closed.finances!.balance).toBe(first.finances!.balance-expenses-associate.fee);
  expect(closed.finances!.staffWorkProducts.find(w=>w.fixtureVisit?.id===booked.id)).toMatchObject({
    playerId:target,employeeId:associate.id,fixtureVisit:{ originalWatchSourceId:event.handoff!.source.id }
  });
  expect(closed.observations).toEqual(first.observations);
  expect(settleOrdinaryFixtureWeek(together,closed,[])).toBe(closed);
});

it("requires a real untouched sheet and protects club duties, even on old schedule formats", () => {
  restore(opening);
  game().scheduleActivity(game().getAvailableCalendarActivities().find(a=>a.type === "academyVisit")!,2);
  const state = game().gameState!;
  const event = ordinaryCoverageEvents(state).find(e=>e.handoff?.activity.type === "academyVisit")!;
  const activity = event.handoff!.activity;
  for (const patch of [{groundRoster:undefined},{employerTrialBriefId:"private"},{commissionVisitId:"club"}]) {
    const altered = {...state, schedule:{...state.schedule, activities:state.schedule.activities.map(a => a && a.instanceId === activity.instanceId ? {...a,...patch} : a)}};
    expect(ordinaryCoverageEvents(altered).some(e => e.handoff)).toBe(false);
  }
  const watched = {...state,completedInteractiveSessions:[activity.instanceId + ":d2"]};
  expect(ordinaryCoverageEvents(watched).some(e=>e.handoff)).toBe(false);
});

it("a remote owner can book local continental cover only for Wednesday and the registered squads", () => {
  const first = ordinaryCoverageEvents(opening).find(e => e.type === "attendMatch")!;
  const leagueMatch = opening.fixtures[first.id];
  const fixture = { ...leagueMatch, id:"cup-midweek", leagueId:"continental-test", season:1, continentalHostCountry:"england" };
  const home = opening.clubs[fixture.homeClubId], away = opening.clubs[fixture.awayClubId];
  const squads = {[home.id]:home.playerIds.slice(-7),[away.id]:away.playerIds.slice(-7)};
  const cup = {id:fixture.leagueId, name:"Continental Champions Cup", season:1, registrationWeek:1,squads,fixtureIds:[fixture.id]};
  const abroad = {...opening,fixtures:{...opening.fixtures,[fixture.id]:fixture},continentalCompetitions:[cup],scout:{...opening.scout,
    travelBooking:{ destinationCountry:"germany", departureWeek:1,departureSeason:1,returnWeek:4,returnSeason:1,isAbroad:true,cost:450 }}};
  const event = ordinaryCoverageEvents(abroad).find(e=>e.id === fixture.id)!;
  expect(event).toMatchObject({country:"england",fixedDay:2});
  const details = ordinaryFixtureVisit(abroad,event,2,bookDelegateTeamSheet)!;
  expect(details.visit.roster!.length).toBeGreaterThan(0);
  expect(details.visit.roster!.every(id=>squads[home.id].includes(id) || squads[away.id].includes(id))).toBe(true);
  const observer = ordinaryFixtureObservers(abroad,details.visit).find(o=>o.kind === "associate")!;
  restore(abroad);
  game().bookOrdinaryFixture(event.id,5,observer.id);
  expect(game().gameState).toBe(abroad);
  game().bookOrdinaryFixture(event.id,2,observer.id);
  expect(game().gameState!.finances!.ordinaryFixtureBookings![0]).toMatchObject({day:2,country:"england"});
});

it("a generic senior visit can find a new name on the actual match return and credit the observer on retention", async () => {
  restore(opening);
  const event = ordinaryCoverageEvents(opening).find(e=>e.type === "attendMatch" && e.country.toLowerCase() === "england")!;
  const visit = ordinaryFixtureVisit(opening,event,5,bookDelegateTeamSheet)!.visit;
  const associate = ordinaryFixtureObservers(opening,visit).find(o=>o.kind === "associate")!;
  game().bookOrdinaryFixture(event.id,5,associate.id);
  game().startWeekSimulation();
  for (let d = 0; d < 8 && game().weekSimulation; d++) await game().advanceDay();
  const after = game().gameState!;
  expect(after.currentWeek).toBe(2);
  const work = after.finances!.staffWorkProducts.find(p=>p.fixtureVisit?.id === visit.id)!;
  expect(work).toMatchObject({fieldworkType:"regionalSearch",employeeId:associate.id,createdWeek:1,fixtureVisit:{firstAgencySighting:true}});
  expect(work.unsignedYouthId).toBeUndefined();
  expect(after.players[work.playerId]).toBeDefined();
  expect(after.matchRatings[event.id]?.[work.playerId]).toBeDefined();
  game().triageStaffWorkProduct(work.id,"keptPrivate");
  expect(game().gameState!.finances!.staffWorkProducts.find(p=>p.id===work.id)?.originatedOn).toEqual({season:1,week:2});
},60000);
