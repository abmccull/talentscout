import { describe, expect, it } from "vitest";
import type {
  GameState,
  Player,
  Scout,
  UnsignedYouth,
} from "@/engine/core/types";
import { createConsequenceEngineState } from "@/engine/consequences";
import type { ObservationSession } from "@/engine/observation/types";
import { resolveGroundBooking } from "@/engine/world/observationGrounds";
import {
  OPENING_CASE_CHOICES,
  getOpeningCaseChoices,
  buildOpeningCaseProjection,
  claimOpeningDiscovery,
  claimMarkedOpeningDiscovery,
  createOpeningCase,
  resolveOpeningCaseChoice,
  shapeOpeningObservationSession,
} from "@/engine/youth/openingCase";

function player(id: string, potentialAbility: number): Player {
  return {
    id,
    firstName: id === "lead" ? "Micah" : "Youth",
    lastName: id === "lead" ? "Vale" : id,
    age: 16,
    nationality: "English",
    position: "CM",
    currentAbility: 45,
    potentialAbility,
    clubId: "",
    wage: 0,
    marketValue: 0,
  } as Player;
}

function youth(id: string, potentialAbility: number, country = "england"): UnsignedYouth {
  return {
    id: `youth-${id}`,
    player: player(id, potentialAbility),
    visibility: 0,
    buzzLevel: 0,
    discoveredBy: [],
    regionId: "north",
    country,
    venueAppearances: [],
    generatedSeason: 1,
    placed: false,
    retired: false,
  };
}

function setup() {
  const unsignedYouth: Record<string, UnsignedYouth> = {
    "youth-lead": youth("lead", 190),
    "youth-two": youth("two", 130),
    "youth-three": youth("three", 120),
    "youth-four": youth("four", 110),
    "youth-five": youth("five", 100),
  };
  const scout = { id: "scout-1", primarySpecialization: "youth" } as Scout;
  const openingCase = createOpeningCase({
    seed: "opening-test",
    scout,
    unsignedYouth,
    contacts: {
      tommy: {
        id: "tommy",
        name: "Tommy Reyes",
        type: "schoolCoach",
        organization: "Northside School Football",
        relationship: 60,
        reliability: 75,
        knownPlayerIds: [],
        trustLevel: 55,
      },
    },
    youthRecruitmentBriefs: {},
    week: 1,
    season: 1,
  });
  if (!openingCase) throw new Error("Expected an opening case");
  return { scout, unsignedYouth, openingCase };
}

function openingState(): GameState {
  const { scout, unsignedYouth, openingCase } = setup();
  return {
    seed: "opening-test",
    currentWeek: 1,
    currentSeason: 1,
    scout,
    unsignedYouth,
    openingCase,
    discoveryRecords: [],
    contacts: {
      tommy: {
        id: "tommy",
        name: "Tommy Reyes",
        type: "schoolCoach",
        organization: "Northside School Football",
        relationship: 60,
        reliability: 75,
        knownPlayerIds: [],
        trustLevel: 55,
      },
    },
    fixtures: {},
    rivalScouts: {},
    inbox: [],
    consequenceState: createConsequenceEngineState(),
  } as unknown as GameState;
}

describe("opening discovery case", () => {
  it("keeps the named lead's marked pitch when a veteran changes lead and pitch", () => {
    const state = openingState();
    const opening = state.openingCase!;
    const lead = opening.playerPoolIds.find(id => id !== opening.playerId)!;
    const ground = resolveGroundBooking({
      country: "england", setting: "tournament", seed: "pitch-handoff", week: 1, season: 1, day: 0,
    });
    const firstPitch = { ...ground, groundName: "North Cross Fields", pitchName: "Pitch two", locality: "Salford", crowd: 26 };
    const secondPitch = { ...ground, groundName: "South Stand", pitchName: "Main pitch", crowd: 240 };
    const fact = { factId: "field:first-pitch:0:move" };
    const session = {
      activityType: "youthFestival", observationGround: secondPitch,
      fieldAccount: { witnessed: [] },
      fieldPitches: [{ ground: firstPitch, account: { witnessed: [{ facts: [fact] }] } }],
      eyeTestMarks: [{ id: "note:first-pitch", playerId: lead, factId: fact.factId }],
    } as unknown as ObservationSession;
    state.veteranPrologue = { activityType: "academyTrialDay" } as GameState["veteranPrologue"];

    const resolved = claimMarkedOpeningDiscovery(state, session, lead);
    expect(resolved.veteranPrologue).toBeUndefined();
    const saved = JSON.parse(JSON.stringify(resolved.openingCase));
    expect(saved.witnessedVisit).toMatchObject({
      activityType: "youthFestival", markId: "note:first-pitch",
      ground: { groundName: "North Cross Fields", pitchName: "Pitch two", locality: "Salford", crowd: 26 },
    });
    expect(resolved.unsignedYouth[saved.youthId].venueAppearances).toContain("youthFestival");
    expect(buildOpeningCaseProjection({ ...resolved, openingCase: saved })?.venueLabel).toBe("North Cross Fields · Pitch two · Salford");
    expect(buildOpeningCaseProjection(claimOpeningDiscovery(openingState()))?.venueLabel).toBe("Opening visit");
  });

  it("names the office before the call and records that same destination without assigning a brief or delivering a report", () => {
    const state = claimOpeningDiscovery(openingState());
    state.clubs = { town: { id: "town", name: "Hill Town", leagueId: "local" } as GameState["clubs"][string] };
    state.leagues = { local: { id: "local", country: "England" } as GameState["leagues"][string] };
    expect(getOpeningCaseChoices(state).find(option => option.id === "callClub")?.description).toContain("Hill Town");
    const result = resolveOpeningCaseChoice(state, "callClub");
    const saved = JSON.parse(JSON.stringify(result.openingCase));
    expect(saved.calledClubId).toBe("town");
    expect(saved.briefId).toBeUndefined();
    expect(saved.clubId).toBeUndefined();
    expect(result.consequenceState.decisions[saved.decisionId].metadata?.clubId).toBe("town");
    expect(Object.values(result.reportDeliveries ?? {})).toHaveLength(0);
    expect(resolveOpeningCaseChoice(state, "verify").openingCase?.calledClubId).toBeUndefined();
  });

  it("selects a genuine lead deterministically without leaking hidden ability", () => {
    const first = setup();
    const second = setup();

    expect(first.unsignedYouth[first.openingCase.youthId].player.id).toBe(first.openingCase.playerId);
    expect(second.openingCase).toEqual(first.openingCase);

    const projection = buildOpeningCaseProjection({
      openingCase: first.openingCase,
      unsignedYouth: first.unsignedYouth,
    });
    const playerSafeJson = JSON.stringify(projection);
    expect(playerSafeJson).not.toContain("potentialAbility");
    expect(playerSafeJson).not.toContain("currentAbility");
    expect(playerSafeJson).not.toContain("attributes");
  });

  it("keeps player-facing opening copy inside the scouting fiction", () => {
    const { openingCase, unsignedYouth } = setup();
    const projection = buildOpeningCaseProjection({ openingCase, unsignedYouth });
    const playerFacingCopy = JSON.stringify({ projection, choices: OPENING_CASE_CHOICES });

    expect(playerFacingCopy).not.toMatch(/\bthe game\b|early access|core loop|generated case/i);
  });

  it("starts locally when the selected world has enough eligible prospects", () => {
    const { scout } = setup();
    const unsignedYouth: Record<string, UnsignedYouth> = {
      "youth-local-one": youth("local-one", 160),
      "youth-local-two": youth("local-two", 145),
      "youth-local-three": youth("local-three", 130),
      "youth-local-four": youth("local-four", 120),
      "youth-global-one": youth("global-one", 200, "brazil"),
      "youth-global-two": youth("global-two", 195, "brazil"),
      "youth-global-three": youth("global-three", 190, "brazil"),
      "youth-global-four": youth("global-four", 185, "brazil"),
    };
    const localCase = createOpeningCase({
      seed: "local-opening",
      scout,
      unsignedYouth,
      contacts: {},
      youthRecruitmentBriefs: {},
      preferredCountry: "england",
      week: 1,
      season: 1,
    });

    expect(localCase).not.toBeNull();
    expect(unsignedYouth[localCase!.youthId].country).toBe("england");
  });

  it("keeps actual lead performances when shortening the opening watch", () => {
    const { openingCase, unsignedYouth } = setup();
    const session = {
      id: "session-1",
      activityInstanceId: openingCase.id,
      mode: "fullObservation",
      phases: [0, 1, 2, 3, 4].map((index) => ({
        index,
        minute: index * 15,
        description: `Phase ${index}`,
        moments: [{ id: `real-${index}`, playerId: openingCase.playerId, quality: index + 1, isStandout: false }],
      })),
      currentPhaseIndex: 0,
      players: openingCase.playerPoolIds.map((playerId) => ({ playerId })),
    } as unknown as ObservationSession;

    const shaped = shapeOpeningObservationSession(session, unsignedYouth[openingCase.youthId].player);
    expect(shaped.phases).toHaveLength(3);
    expect(shaped.phases.map((phase) => phase.moments[0].quality)).toEqual([0, 2, 4].map((index) => session.phases[index].moments[0].quality));
    expect(shaped.phases.every((phase) => !phase.moments[0].isStandout)).toBe(true);
    const ids = shaped.phases.flatMap((phase) => phase.moments.map((moment) => moment.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(shaped).toEqual(shapeOpeningObservationSession(session, unsignedYouth[openingCase.youthId].player));
    expect(session.phases[0].moments[0].id).toBe("real-0");
  });

  it("claims and resolves the first career decision exactly once", () => {
    const original = openingState();
    const claimed = claimOpeningDiscovery(original);
    const claimedAgain = claimOpeningDiscovery(claimed);

    expect(claimed.openingCase?.stage).toBe("decision");
    expect(claimed.discoveryRecords).toHaveLength(1);
    expect(claimedAgain.discoveryRecords).toHaveLength(1);

    const resolved = resolveOpeningCaseChoice(claimed, "protect");
    const resolvedAgain = resolveOpeningCaseChoice(resolved, "callClub");
    expect(resolved.openingCase).toMatchObject({ stage: "report", selectedChoiceId: "protect" });
    expect(resolvedAgain.openingCase?.selectedChoiceId).toBe("protect");
    expect(resolved.inbox.filter((message) => message.id.startsWith("opening-choice:"))).toHaveLength(1);
    expect(resolved.inbox.at(-1)?.body).toContain("reads the silence as discretion");
    expect(resolved.inbox.at(-1)?.body).toContain("first reaction");
    expect(Object.keys(resolved.consequenceState.decisions)).toHaveLength(1);
    expect(Object.keys(resolved.consequenceState.memories)).toHaveLength(1);
    expect(Object.keys(resolved.consequenceState.facts)).toHaveLength(1);
  });
});
