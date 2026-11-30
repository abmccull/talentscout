import "fake-indexeddb/auto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { useGameStore } from "@/stores/gameStore";
import { resetGameplayAutosaveWatermark } from "@/stores/actions/persistGameplayAutosave";
import { dateScheduleGrounds } from "@/stores/actions/bookObservationSchedule";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { otherActivityGrounds, resolveActivityGround } from "@/engine/world/observationBooking";
import { generateSeasonTournaments } from "@/engine/youth/tournaments";
import { positionGroup } from "@/engine/match/simulatedEvents";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { createRNG } from "@/engine/rng";
import { ACTIVITY_FATIGUE_COSTS, ACTIVITY_SLOT_COSTS, addActivity } from "@/engine/core/calendar";
import { getEyeTestPossession, resolveEyeTestFact } from "@/engine/observation/eyeTestPossessions";
import { buildInteractivePlayerPool } from "@/components/game/WeekSimulationScreen";
import type { GameState } from "@/engine/core/types";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

const store = useGameStore.getState;
let start: GameState;
beforeAll(async () => {
  await store().startNewGame({
    scoutFirstName: "Robin", scoutLastName: "Valle", scoutAge: 27, specialization: "youth",
    worldSeed: "named-ground-calendar", selectedCountries: ["england"], startingCountry: "england",
    nationality: "English", difficulty: "normal", originId: "academy-apprentice", flawId: "fragile-network",
    doctrineIds: ["evidence-first"], skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
    openingMode: "tutorial", guideFirstHour: true,
  });
  const opening = store().activeSession!;
  expect(opening.observationGround?.country).toBe("england");
  expect(opening.recordedFilm?.[0]).toMatchObject({ v: 2, ground: opening.observationGround });
  start = { ...store().gameState!, schedule: { ...store().gameState!.schedule, activities: Array(7).fill(null) } };
}, 30_000);
afterEach(() => {
  resetGameplayAutosaveWatermark();
  useGameStore.setState({ gameState: null, activeSession: null, weekSimulation: null });
});

describe("the place on the itinerary is the place on film", () => {
  it.each(["grassroots", "park", "futsal"] as const)("books a %s watch through the public planner and launches its actual team sheet", setting => {
    useGameStore.setState({ gameState: start, activeSession: null });
    const publicMatch = store().getAvailableCalendarActivities().find(a => a.type === "schoolMatch")!;
    const chosen = otherActivityGrounds(start, publicMatch).find(p => p.setting === setting)!;
    expect(chosen).toBeDefined();
    store().scheduleActivity({ ...publicMatch, observationGround: chosen }, 2);
    const booked = store().gameState!.schedule.activities[2]!;
    expect(booked).toMatchObject({ type: publicMatch.type, slots: ACTIVITY_SLOT_COSTS[publicMatch.type],
      observationGround: { pitchId: chosen.pitchId, day: 2, setting } });
    expect(ACTIVITY_FATIGUE_COSTS[booked.type]).toBe(ACTIVITY_FATIGUE_COSTS[publicMatch.type]);
    expect(new Set(booked.groundRoster).size).toBeGreaterThan(1);
    const persisted = JSON.parse(JSON.stringify(store().gameState)) as GameState;
    useGameStore.setState({ gameState: persisted });
    store().startWeekSimulation();
    const day = store().weekSimulation!.dayResults[2];
    const pool = buildInteractivePlayerPool(day, persisted);
    expect(pool.length).toBeGreaterThan(0);
    expect(pool.every(p => booked.groundRoster!.includes(p.playerId))).toBe(true);
    expect(day.observations.every(row => booked.groundRoster!.includes(row.playerId))).toBe(true);
    store().startObservationSession(booked.type, pool, pool[0].playerId, {
      activityInstanceId: getInteractiveActivityCompletionKey(booked, 2), returnScreen: "weekSimulation",
    });
    const session = store().activeSession!;
    expect(session.observationGround).toEqual(booked.observationGround);
    expect(session.recordedFilm?.every(clip => clip.ground.pitchId === chosen.pitchId)).toBe(true);
    expect(getEyeTestPossession(session, 0)).toBeDefined();
    if (setting === "grassroots") {
      const discovered = day.observations.find(o => !Object.values(start.observations).some(known => known.playerId === o.playerId))!;
      expect(discovered).toBeDefined();
      expect(pool.map(p => p.playerId)).toContain(discovered.playerId);
      store().beginSession();
      const pitch = store().activeSession!;
      const fact = resolveEyeTestFact(pitch, 0, 2, discovered.playerId)!;
      expect(fact).toBeDefined();
      expect(store().markEyeTestObservation({ phaseIndex: 0, frameIndex: 2, playerId: discovered.playerId, factId: fact.id,
        reaction: "promising", interpretation: fact.classifications[0], confidence: "working", nextTest: "See it under pressure." })).toBe(true);
    }
    if (setting === "futsal") {
      expect(session.observationGround).toMatchObject({ indoor: true, playersPerSide: 5, ball: "lowBounce", boundary: "touchline" });
      expect(session.venueAtmosphere?.weather).toBeUndefined();
      expect(session.phases.map(p => p.atmosphereEvent?.id ?? "").join(" ")).not.toMatch(/rain_starts|waterlogged_pitch|wind_gusts/);
    }
  }, 30_000);

  it("makes known shirts markable and keeps the unrecognized opposition anonymous at a full-size ground", () => {
    useGameStore.setState({ gameState: start, activeSession: null });
    const academy = store().getAvailableCalendarActivities().find(a => a.type === "academyVisit")!;
    const chosen = otherActivityGrounds(start, academy).find(p => p.playersPerSide === 11)!;
    expect(chosen).toBeDefined();
    store().scheduleActivity({ ...academy, observationGround: chosen }, 0);
    const saved = store().gameState!;
    const booking = saved.schedule.activities[0]!;
    const following = booking.groundRoster!.slice(0, 2);
    useGameStore.setState({ gameState: { ...saved, watchlist: following } });
    store().startWeekSimulation();
    const day = store().weekSimulation!.dayResults[0];
    const names = buildInteractivePlayerPool(day, store().gameState!);
    expect(names.map(n => n.playerId)).toEqual(expect.arrayContaining(following));
    expect(names.length).toBeLessThan(booking.groundRoster!.length);
    store().startObservationSession(booking.type, names, following[0], { activityInstanceId: getInteractiveActivityCompletionKey(booking, 0) });
    store().beginSession();
    const session = store().activeSession!;
    const clip = session.recordedFilm![0];
    expect(clip.actors).toHaveLength(22);
    expect(clip.actors.some(actor => actor.contextual && booking.groundRoster!.includes(actor.id))).toBe(true);
    for (const actor of clip.actors) {
      if (!names.some(p => p.playerId === actor.id)) {
        expect(actor).toMatchObject({ contextual: true });
        expect(actor.name).toMatch(/shirt/i);
        expect(actor.age).toBeUndefined();
      }
    }
    const watched = clip.actors.find(a => !a.contextual)!;
    const fact = resolveEyeTestFact(session, 0, 2, watched.id)!;
    expect(fact).toBeDefined();
    expect(store().markEyeTestObservation({ phaseIndex: 0, frameIndex: 2, playerId: watched.id, factId: fact.id,
      reaction: "promising", interpretation: fact.classifications[0], confidence: "working", nextTest: "Watch the next release." })).toBe(true);
  }, 30_000);

  it.each(["trainingVisit", "academyVisit"] as const)("uses the selected host's roster at a shared campus for %s", type => {
    const spire = start.clubs["club-spire-hotspur"];
    const neighbours = start.clubs["club-southern-arsenal"];
    const state = { ...start, clubs: { ...start.clubs,
      [spire.id]: { ...spire, academyPlayerIds: spire.playerIds },
      [neighbours.id]: { ...neighbours, academyPlayerIds: neighbours.playerIds },
    } };
    useGameStore.setState({ gameState: state });
    const activity = { type, slots: ACTIVITY_SLOT_COSTS[type], description: "Host visit", targetId: spire.id };
    store().scheduleActivity(activity, 1);
    const booked = store().gameState!.schedule.activities[1]!;
    expect(booked.groundRoster!.some(id => spire.playerIds.includes(id))).toBe(true);
    expect(booked.groundRoster!.some(id => neighbours.playerIds.includes(id))).toBe(false);
    const introductions = booked.hostIntroductions!.map(id => resolvePlayerEntity(state, id)!.player);
    expect(introductions).toHaveLength(2);
    expect(introductions.every(p => booked.groundRoster!.includes(p.id))).toBe(true);
    expect(introductions.every(p => p.position !== "GK")).toBe(true);
    expect(new Set(introductions.map(p => positionGroup(p.position))).size).toBe(2);
    expect(introductions.every(p => spire.playerIds.includes(p.id) || resolvePlayerEntity(state, p.id)?.isUnsignedYouth)).toBe(true);
    const replay = dateScheduleGrounds(state, addActivity(state.schedule, activity, 1));
    expect(replay.activities[1]?.hostIntroductions).toEqual(booked.hostIntroductions);
    store().startWeekSimulation();
    const day = store().weekSimulation!.dayResults[1];
    const names = buildInteractivePlayerPool({ ...day, observations: [], interaction: undefined }, state);
    expect(names.map(p => p.playerId)).toEqual(expect.arrayContaining(booked.hostIntroductions!));
  }, 30_000);

  it("retains factual read-only passages for a personally attended league fixture", () => {
    useGameStore.setState({ gameState: { ...start, scout: { ...start.scout, primarySpecialization: "firstTeam" } },
      activeSession: null, activeMatch: null, lastMatchResult: null });
    const fixture = Object.values(start.fixtures).find(f => !f.played && f.week === start.currentWeek && start.clubs[f.homeClubId])!;
    expect(store().scheduleMatch(fixture.id)).toBe(true);
    store().startMatch(fixture.id);
    const match = store().activeMatch!;
    expect(match.fixtureId).toBe(fixture.id);
    store().endMatch();
    const finished = store().gameState!;
    const final = finished.fixtures[fixture.id];
    expect(final.played).toBe(true);
    expect(final.attendedFilm).toHaveLength(3);
    for (const clip of final.attendedFilm!) {
      expect(clip).toMatchObject({ v: 2, sourceId: "fixture:" + fixture.id, ground: { playersPerSide: 11 } });
      expect(clip.officialFixture?.minute).toBe(clip.minute);
      for (const actor of clip.actors) {
        const rated = finished.matchRatings[fixture.id][actor.id];
        if (!rated) continue;
        const entered = rated.enteredMinute ?? 0;
        expect(entered).toBeLessThanOrEqual(clip.minute);
        expect(entered + rated.minutesPlayed!).toBeGreaterThan(clip.minute);
        expect(actor.side).toBe(rated.fixtureSide === "home" ? "dark" : "light");
      }
      const context = clip.officialFixture?.goalContext;
      if (context) expect(final.scorers).toContainEqual(expect.objectContaining({ playerId: context.scorerId, minute: context.minute }));
    }
  }, 30_000);

  it("keeps a tournament edition in its advertised district and assigns the final pitch before the scout travels", () => {
    const events = generateSeasonTournaments(createRNG("host"), start.currentSeason, ["england"], start.scout);
    const capital = Object.values(events).find(e => e.name === "Capital Schools Challenge")!;
    expect(capital.groundAssignment?.subRegionName).toBe("London");
    const abroad = { ...start, currentWeek: capital.startWeek, youthTournaments: events,
      scout: { ...start.scout, travelBooking: { ...start.scout.travelBooking, isAbroad: true,
        destinationCountry: "brazil", departureWeek: 1, returnWeek: 40 } } } as GameState;
    const visit = { type: "grassrootsTournament" as const, targetId: capital.id, slots: 3, description: capital.name };
    const group = resolveActivityGround(abroad, visit, 0)!;
    const final = resolveActivityGround({ ...abroad, currentWeek: capital.endWeek }, visit, 0)!;
    expect(group).toMatchObject({ country: "england", subRegionName: "London", groundId: capital.groundAssignment!.groundId });
    expect(capital.groundAssignment!.groupPitchIds).toContain(group.pitchId);
    expect(final.pitchId).toBe(capital.groundAssignment!.finalPitchId);
    expect(resolveActivityGround(abroad, { type: "schoolMatch", slots: 2, description: "" })?.country).toBe("brazil");
  });

  it("keeps a district-targeted street session at that district when a day is chosen", () => {
    const london = Object.values(start.subRegions).find(region => region.name === "London")!;
    const street = { type: "streetFootball" as const, targetId: london.id, slots: ACTIVITY_SLOT_COSTS.streetFootball, description: "Street session" };
    const recommended = resolveActivityGround(start, street)!;
    expect(recommended).toMatchObject({ country: "england", subRegionId: london.id, subRegionName: london.name });
    const alternative = otherActivityGrounds(start, street).find(ground => ground.pitchId !== recommended.pitchId) ?? recommended;
    useGameStore.setState({ gameState: start });
    store().scheduleActivity({ ...street, observationGround: alternative }, 1);
    expect(store().gameState!.schedule.activities[1]?.observationGround).toMatchObject({
      pitchId: alternative.pitchId, setting: "street", subRegionId: london.id, day: 1,
    });
  });

  it("keeps the physical lineup independent of the observer across a multi-day booking", () => {
    const visit = { type: "academyVisit" as const, slots: 2, description: "Academy" };
    const schedule = addActivity(start.schedule, visit, 1);
    const first = dateScheduleGrounds(start, schedule);
    const other = dateScheduleGrounds({ ...start, scout: { ...start.scout, id: "second-scout",
      fatigue: 99, skills: { ...start.scout.skills, potentialAssessment: 20 } } }, schedule);
    expect(first.activities[1]?.groundRoster).toEqual(other.activities[1]?.groundRoster);
    expect(first.activities[1]?.observationGround?.pitchId).toBe(first.activities[2]?.observationGround?.pitchId);
    expect(first.activities[1]?.instanceId).toBe(first.activities[2]?.instanceId);
    expect(first.activities[2]?.observationGround?.day).toBe(2);
  });
});
