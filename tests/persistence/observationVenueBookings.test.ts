import "fake-indexeddb/auto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { useGameStore } from "@/stores/gameStore";
import { resetGameplayAutosaveWatermark } from "@/stores/actions/persistGameplayAutosave";
import { dateScheduleGrounds } from "@/stores/actions/bookObservationSchedule";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { otherActivityGrounds, resolveActivityGround } from "@/engine/world/observationBooking";
import { generateSeasonTournaments } from "@/engine/youth/tournaments";
import { regionalIntakeForNextWeek, getRegionalYouthCountries } from "@/engine/youth/regionalIntake";
import { getSeasonLength } from "@/engine/core/gameDate";
import { collectCausallyReferencedPlayerIds } from "@/engine/world/saveRetention";
import { positionGroup } from "@/engine/match/simulatedEvents";
import { knownScoutingIds, resolvePlayerEntity } from "@/lib/playerResolution";
import { isHalfTimePhase } from "@/engine/observation/session";
import { createRNG } from "@/engine/rng";
import { ACTIVITY_FATIGUE_COSTS, ACTIVITY_SLOT_COSTS, addActivity } from "@/engine/core/calendar";
import { getEyeTestPossession, resolveEyeTestFact } from "@/engine/observation/eyeTestPossessions";
import { buildInteractivePlayerPool, completedFieldDay } from "@/components/game/WeekSimulationScreen";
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
  vi.unstubAllEnvs();
  resetGameplayAutosaveWatermark();
  useGameStore.setState({ gameState: null, activeSession: null, weekSimulation: null });
});

describe("regional youth registrations", () => {
  it("spreads an identity-bounded class across the real calendar, independently of bookings and save reload", () => {
    const length = getSeasonLength(start.fixtures, 1);
    const country = start.regionalYouthCountries!.england;
    const world = { ...start, regionalYouthCountries: { england: country } };
    const collect = (season: number) => Array.from({ length }, (_, i) =>
      regionalIntakeForNextWeek({ ...world, currentWeek: i + 1, currentSeason: season }, length));
    const first = collect(1);
    const second = collect(2);
    expect(first.filter(batch => batch.length)).toHaveLength(6);
    expect(second.filter(batch => batch.length)).toHaveLength(6);
    expect(first.flat().length).toBeLessThanOrEqual(72);
    expect(first.slice(-2).flat()).toEqual([]);
    const identities = [...first.flat(), ...second.flat()];
    expect(new Set(identities.map(y => y.player.id)).size).toBe(identities.length);
    expect(identities.every(y => !y.discoveredBy.length && !y.venueAppearances.length && world.subRegions[y.regionId])).toBe(true);
    const index = first.findIndex(batch => batch.length);
    const saved = JSON.parse(JSON.stringify({ ...world, currentWeek: index + 1 })) as GameState;
    const withBooking = { ...saved, schedule: addActivity(saved.schedule, { type: "schoolMatch", slots: 2, description: "School" }, 2) };
    expect(regionalIntakeForNextWeek(withBooking, length)).toEqual(first[index]);
    const oldSave = { ...saved, regionalYouthCountries: undefined };
    const recovered = getRegionalYouthCountries(oldSave).england;
    expect(recovered.nativeNamePool.firstNames.length).toBeGreaterThan(1);
    expect(recovered.nativeNationality).toBe("English");
  });

  it("books at most one visiting catchment and archives identified people after their playing career", () => {
    const school = { type: "schoolMatch" as const, slots: 2, description: "School" };
    const grounds = otherActivityGrounds(start, school).filter(ground => ground.setting === "grassroots");
    const allNames = new Set<string>();
    for (const ground of grounds) {
      const booked = dateScheduleGrounds(start, addActivity(start.schedule, { ...school, observationGround: ground }, 2)).activities[2]!;
      const roster = booked.groundRoster!.map(id => resolvePlayerEntity(start, id)!.unsignedYouth!);
      expect(new Set(roster.map(y => y.regionId).filter(id => id !== ground.subRegionId)).size).toBeLessThanOrEqual(1);
      booked.identifiableYouthIds!.forEach(id => allNames.add(id));
    }
    expect(allNames.size).toBeGreaterThan(4);
    const [named] = allNames;
    const receipt = { id: "sheet", activityInstanceId: "fixture", activityType: school.type, groundName: "School",
      season: 1, week: 1, day: 2, playerIds: [named] };
    const retained = collectCausallyReferencedPlayerIds({ ...start, fieldVisitRosters: { sheet: receipt } });
    expect(retained.has(named)).toBe(true);
    expect(Object.values(start.unsignedYouth).some(y => !retained.has(y.player.id))).toBe(true);
  });
});

describe("the place on the itinerary is the place on film", () => {
  it("keeps the same sourced leads after quick coverage, an unmarked day, and a personally marked day", async () => {
    useGameStore.setState({ gameState: start, activeSession: null });
    const activity = store().getAvailableCalendarActivities().find(a => a.type === "schoolMatch")!;
    store().scheduleActivity(activity, 2);
    const bookedState = store().gameState!;
    const booked = bookedState.schedule.activities[2]!;
    const key = getInteractiveActivityCompletionKey(booked, 2);
    const names = booked.identifiableYouthIds!;
    expect(names.length).toBeGreaterThan(1);
    const nextDay = bookedState.schedule.activities[3]!;
    expect(booked.fieldFixtureSourceId).toBeTruthy();
    expect(nextDay).toMatchObject({ fieldFixtureSourceId: booked.fieldFixtureSourceId,
      groundRoster: booked.groundRoster, identifiableYouthIds: names });
    expect(bookedState.fieldVisitRosters).toBeUndefined();
    let control: GameState["fieldVisitRosters"];
    for (const mode of ["quick", "unmarked", "marked"] as const) {
      const restored: GameState = JSON.parse(JSON.stringify(bookedState));
      useGameStore.setState({ gameState: restored, activeSession: null, weekSimulation: null, lastReflectionResult: null });
      store().startWeekSimulation();
      if (mode !== "quick") {
        const day = store().weekSimulation!.dayResults[2];
        const pool = buildInteractivePlayerPool(day, restored);
        expect(pool.map(player => player.playerId)).toEqual(expect.arrayContaining(names));
        store().startObservationSession(booked.type, pool, names[0], { activityInstanceId: key, returnScreen: "weekSimulation" });
        store().beginSession();
        expect(store().activeSession!.watchSourceId).toBe(booked.fieldFixtureSourceId);
        if (mode === "marked") {
          const fact = resolveEyeTestFact(store().activeSession!, 0, 2, names[0])!;
          expect(store().markEyeTestObservation({ phaseIndex: 0, frameIndex: 2, playerId: names[0], factId: fact.id,
            reaction: "promising", interpretation: "noConclusion", confidence: "working", nextTest: "Look again." })).toBe(true);
        }
        const phaseCount = store().activeSession!.phases.length;
        for (let i = 0; i < phaseCount; i++) {
          const session = store().activeSession!;
          if (isHalfTimePhase(session, session.currentPhaseIndex)) store().setSessionHalftimeApproach("challenge");
          store().advanceSessionPhase();
        }
        store().endObservationSession();
        const beforeSettlement = store().gameState!;
        expect(Object.values(beforeSettlement.fieldVisitRosters ?? {}).find(v => v.activityInstanceId === key)?.playerIds).toEqual(names);
        expect(Object.values(beforeSettlement.observations).filter(o => o.activityInstanceId === key)).toHaveLength(mode === "marked" ? 1 : 0);
        const recap = completedFieldDay(day, beforeSettlement);
        expect(recap.observations.map(p => p.playerId)).toEqual(mode === "marked" ? [names[0]] : []);
        expect(recap.playersDiscovered).toBe(0);
      }
      await store().fastForwardWeek();
      const settled = store().gameState!;
      const receipt = Object.values(settled.fieldVisitRosters ?? {}).find(v => v.activityInstanceId === key)!;
      expect(receipt).toMatchObject({ playerIds: names, day: 2, groundName: booked.observationGround!.groundName,
        fixtureSourceId: booked.fieldFixtureSourceId });
      expect(Object.values(settled.fieldVisitRosters ?? {})).toHaveLength(1);
      const related = Object.values(settled.observations).filter(o => [key, getInteractiveActivityCompletionKey(nextDay, 3)]
        .includes(o.activityInstanceId ?? ""));
      expect(related.length).toBeGreaterThan(0);
      expect(new Set(related.map(o => o.watchSourceId))).toEqual(new Set([booked.fieldFixtureSourceId]));
      expect(names.every(id => knownScoutingIds(settled).has(id))).toBe(true);
      expect(new Set(settled.discoveryRecords.map(record => record.playerId)).size).toBe(settled.discoveryRecords.length);
      if (mode === "quick") control = settled.fieldVisitRosters;
      else {
        expect(settled.fieldVisitRosters).toEqual(control);
        const observations = Object.values(settled.observations).filter(o => o.activityInstanceId === key);
        expect(observations.map(o => o.playerId)).toEqual(mode === "marked" ? [names[0]] : []);
      }
    }
  }, 60_000);

  it.each(["grassroots", "park", "futsal"] as const)("books a %s watch through the public planner and launches its actual team sheet", setting => {
    const internalV3 = setting === "futsal";
    if (internalV3) vi.stubEnv("NEXT_PUBLIC_OBSERVATION_RECORDING_VERSION", "3");
    useGameStore.setState({ gameState: internalV3 ? { ...start, observationRecordingVersion: 3 } : start, activeSession: null });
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
    if (internalV3) expect(session.recordedFilm?.[0]).toMatchObject({ v: 3, sidelineRevision: 1 });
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
