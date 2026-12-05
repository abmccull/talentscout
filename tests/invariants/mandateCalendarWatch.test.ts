import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { createWeekSchedule } from "@/engine/core/calendar";
import { getGoalkeeperMandate, resolveGoalkeeperMandateChoice } from "@/engine/finance/goalkeeperMandate";
import { ordinaryCoverageEvents, ordinaryFixtureObservers, ordinaryFixtureVisit } from "@/engine/finance/ordinaryFixtureCoverage";
import { bookDelegateTeamSheet } from "@/stores/actions/bookObservationSchedule";
import { completeOpeningMandatePool } from "@/engine/finance/goalkeeperMandateOffer";
import { canAttendBookedMandateVisit } from "@/engine/world/mandateBooking";
import { useGameStore } from "@/stores/gameStore";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";

it("books one Saturday, attends the named keeper's fixture, and restores the independent slot after cancellation", async () => {
  const store = useGameStore.getState;
  await store().startNewGame({ scoutFirstName: "Jo", scoutLastName: "Baker", scoutAge: 31,
    specialization: "youth", difficulty: "normal", startingCountry: "england", selectedCountries: ["england"],
    worldSeed: "keeper-calendar-watch", openingMode: "desk",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
  });
  const initial = completeOpeningMandatePool(store().gameState!);
  const offer = getGoalkeeperMandate(initial)!;
  const accepted = resolveGoalkeeperMandateChoice(initial, { kind: "accept" });
  const keeper = offer.visits.find(v => v.role === "keeper")!;
  const winger = offer.visits.find(v => v.role === "winger" && v.week === keeper.week)!;
  useGameStore.setState({ gameState: { ...accepted, currentWeek: keeper.week, schedule: createWeekSchedule(keeper.week, keeper.season) } });
  store().applyGoalkeeperMandateChoice({ kind: "book", visitId: keeper.id, cover: "owner" });
  const booked = store().gameState!.schedule.activities[keeper.day]!;
  expect(booked).toMatchObject({ targetId: keeper.playerId, attendPersonally: true, fieldFixtureSourceId: keeper.sourceId, observationGround: keeper.ground });
  expect(booked.groundRoster).toEqual(keeper.roster);
  const ownReservation = store().gameState!;
  const event = ordinaryCoverageEvents(ownReservation).find(row => row.handoff?.source.id === keeper.sourceId)!;
  const { visit, expenses } = ordinaryFixtureVisit(ownReservation,event,keeper.day,bookDelegateTeamSheet)!;
  const [observer] = ordinaryFixtureObservers(ownReservation,visit);
  expect(observer).toBeDefined();
  store().bookOrdinaryFixture(event.id,keeper.day,observer.id,keeper.playerId,"delegate");
  expect(store().gameState).toBe(ownReservation);
  store().bookOrdinaryFixture(event.id,keeper.day,observer.id,keeper.playerId,"coAttend");
  const together = store().gameState!;
  expect(together.schedule).toBe(ownReservation.schedule);
  expect(together.finances!.goalkeeperMandate).toBe(ownReservation.finances!.goalkeeperMandate);
  const staff = together.finances!.ordinaryFixtureBookings![0];
  expect(staff).toMatchObject({observerId:observer.id,fee:observer.fee,expenses,originalWatchSourceId:keeper.sourceId});
  store().cancelOrdinaryFixture(staff.id);
  expect(store().gameState!.schedule.activities[keeper.day]).toEqual(booked);
  expect(getGoalkeeperMandate(store().gameState!)!.reservedExpenses).toEqual(getGoalkeeperMandate(ownReservation)!.reservedExpenses);
  store().applyGoalkeeperMandateChoice({ kind: "book", visitId: winger.id, cover: "owner" });
  expect(store().gameState!.schedule.activities[keeper.day]).toEqual(booked);
  expect(canAttendBookedMandateVisit(store().gameState!, booked, keeper.day)).toBe(true);
  expect(canAttendBookedMandateVisit(store().gameState!, booked, keeper.day - 1)).toBe(false);
  store().startObservationSession(booked.type, [{ playerId: keeper.playerId, name: offer.keeper.name, position: "GK" }], keeper.playerId,
    { activityInstanceId: getInteractiveActivityCompletionKey(booked, keeper.day) });
  const session = store().activeSession!;
  expect(session).toMatchObject({ mode: "fullObservation", targetPlayerId: keeper.playerId, watchSourceId: keeper.sourceId, mandateVisit: booked.mandateVisit });
  const account = session.fieldAccount!;
  expect(account.sourceId).toBe(keeper.sourceId);
  expect(account.participants.find(p => p.playerId === keeper.playerId)?.alias).toBe(account.nextFocus);
  expect(account.witnessed).toEqual([]);
  store().beginSession();
  expect(store().activeSession!.fieldAccount!.witnessed[0]).toMatchObject({phaseIndex: 0, focus: account.nextFocus});
  useGameStore.setState({ activeSession: null });
  store().unscheduleActivity(keeper.day);
  expect(store().gameState!.schedule.activities[keeper.day]).toBeNull();
  store().applyGoalkeeperMandateChoice({ kind: "book", visitId: winger.id, cover: "owner" });
  expect(store().gameState!.schedule.activities[winger.day]).toMatchObject({ targetId: winger.playerId, observationGround: winger.ground });
});
