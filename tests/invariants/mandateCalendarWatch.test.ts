import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { createWeekSchedule } from "@/engine/core/calendar";
import { getGoalkeeperMandate, resolveGoalkeeperMandateChoice } from "@/engine/finance/goalkeeperMandate";
import { completeOpeningMandatePool } from "@/engine/finance/goalkeeperMandateOffer";
import { canAttendBookedMandateVisit } from "@/engine/world/mandateBooking";
import { useGameStore } from "@/stores/gameStore";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";

it("books one Saturday, plays the named keeper's film, and restores the independent slot after cancellation", async () => {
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
  store().applyGoalkeeperMandateChoice({ kind: "book", visitId: winger.id, cover: "owner" });
  expect(store().gameState!.schedule.activities[keeper.day]).toEqual(booked);
  expect(canAttendBookedMandateVisit(store().gameState!, booked, keeper.day)).toBe(true);
  expect(canAttendBookedMandateVisit(store().gameState!, booked, keeper.day - 1)).toBe(false);
  store().startObservationSession(booked.type, [{ playerId: keeper.playerId, name: offer.keeper.name, position: "GK" }], keeper.playerId,
    { activityInstanceId: getInteractiveActivityCompletionKey(booked, keeper.day) });
  const session = store().activeSession!;
  expect(session).toMatchObject({ mode: "fullObservation", targetPlayerId: keeper.playerId, watchSourceId: keeper.sourceId, mandateVisit: booked.mandateVisit });
  const film = session.recordedFilm![0];
  expect(film.v).toBeGreaterThan(1);
  expect(film.actors).toEqual(expect.arrayContaining([expect.objectContaining({ id: keeper.playerId, position: "GK" })]));
  useGameStore.setState({ activeSession: null });
  store().unscheduleActivity(keeper.day);
  expect(store().gameState!.schedule.activities[keeper.day]).toBeNull();
  store().applyGoalkeeperMandateChoice({ kind: "book", visitId: winger.id, cover: "owner" });
  expect(store().gameState!.schedule.activities[winger.day]).toMatchObject({ targetId: winger.playerId, observationGround: winger.ground });
});
