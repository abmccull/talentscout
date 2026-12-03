import "fake-indexeddb/auto";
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
});

it("standing instructions only cover another booked field day and can be cancelled until attendance", () => {
  const candidate = getAgencyRecruitmentCandidates(opening,"mentee")[0];
  const f = hireRecruitmentCandidate(opening,candidate.role,candidate.id)!;
  const staffed = { ...opening, finances:{...f, employees:f.employees.map(e => ({...e,currentAssignment:{
    type:"scoutRegion" as const,targetRegion:"england",coverFixtureClashes:true}}))}, schedule:createWeekSchedule(1,1) };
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
