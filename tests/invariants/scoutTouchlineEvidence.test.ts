import { describe, expect, it } from "vitest";
import type { GameState, ScoutingEvidenceCard, ScoutEvidenceClaim } from "@/engine/core/types";
import type { ObservationSession } from "@/engine/observation/types";
import { chooseTouchlineAction, findTouchlineEncounter } from "@/engine/rivals/touchlineEncounter";
import { getRivalYouthClaimEligibility } from "@/engine/rivals/youthCompetition";
import { checkContactClaim, reviewableFootage } from "@/engine/scout/footageReview";

const cue = {
  id: "cue-1", playerId: "p", momentId: "m", phaseIndex: 0, clarity: "strong",
  direction: "positive", attributesHinted: ["composure"], pressureContext: true, summary: "Composed under pressure",
  classification: "pressureResponse", sourceType: "liveObservation",
} as ScoutingEvidenceCard;
const session = {
  id: "watch", mode: "fullObservation", state: "active", phases: [{}, {}, {}],
  startedAtWeek: 5, startedAtSeason: 1, currentPhaseIndex: 0,
  players: [{ playerId: "p", focusedPhases: [0] }],
  cueReadings: [cue, { ...cue, id: "future", momentId: "m2", phaseIndex: 2 }],
  flaggedMoments: [{ phaseIndex: 0, moment: { id: "m", playerId: "p", pressureContext: true, description: "Held off a pressing forward" } }],
} as unknown as ObservationSession;
const youth = { id: "u", player: { id: "p", age: 17, lastName: "Diallo" }, visibility: 75, buzzLevel: 70 };
const rival = { id: "r", name: "Rob Watts", specialization: "youth", targetPlayerIds: ["p"], scoutingProgress: { p: 4 }, quality: 3, aggressiveness: 0.5 };
const world = {
  scout: { id: "s" }, unsignedYouth: { u: youth }, rivalScouts: { r: rival },
  fixtures: {}, inbox: [], currentWeek: 5, currentSeason: 1,
} as unknown as GameState;

describe("touchline competition", () => {
  it("waits for a usable flag on the contested prospect", () => {
    expect(findTouchlineEncounter(world, { ...session, flaggedMoments: [] })).toBeUndefined();
    expect(findTouchlineEncounter(world, { ...session, players: [] })).toBeUndefined();
    expect(findTouchlineEncounter(world, { ...session, cueReadings: [{ ...cue, clarity: "glimpse" }] })).toBeUndefined();
    expect(findTouchlineEncounter(world, session)?.rivalName).toBe("Rob Watts");
  });

  it("trades the remaining passages for actual access and rival delay", () => {
    const intro = chooseTouchlineAction(world, session, "introduction")!;
    const stay = chooseTouchlineAction(world, session, "stay")!;
    expect(intro.session.state).toBe("reflection");
    expect(intro.session.phases).toHaveLength(1);
    expect(intro.session.cueReadings?.map(c => c.id)).toEqual(["cue-1"]);
    expect(stay.session.phases).toHaveLength(3);
    expect(stay.session.state).toBe("active");
    expect(Object.values(intro.state.accessAgreements!)[0].expiresAt).toEqual({ season: 1, week: 7 });
    expect(stay.state.accessAgreements).toBeUndefined();
    const introChance = getRivalYouthClaimEligibility(intro.state.rivalScouts.r, intro.state.unsignedYouth.u, undefined, true);
    const stayChance = getRivalYouthClaimEligibility(stay.state.rivalScouts.r, stay.state.unsignedYouth.u);
    expect(introChance.chance).toBeLessThan(stayChance.chance);
    expect(chooseTouchlineAction(intro.state, session, "stay")).toBeUndefined();
    expect(findTouchlineEncounter(JSON.parse(JSON.stringify(stay.state)), session)).toBeUndefined();
    expect(findTouchlineEncounter(stay.state, { ...session, id: "next-watch", startedAtWeek: 6 })).toBeDefined();
  });
});

const claim = {
  id: "claim", playerId: "p", sourceId: "c", sourceName: "Tomas", sourceKind: "contact",
  category: "bigGameTemperament", direction: "positive", recordedWeek: 4, recordedSeason: 1,
} as ScoutEvidenceClaim;

function evidenceState(second: ScoutingEvidenceCard, first = cue): GameState {
  const intel = { playerId: "p", evidenceClaim: claim };
  return {
    ...world, contacts: { c: { id: "c", trustLevel: 50 }, other: { id: "other", trustLevel: 51 } },
    contactIntel: { p: [intel], u: [intel] },
    reflectionJournal: {
      a: { sessionId: "first", week: 4, season: 1, evidenceCards: [{ ...first, sessionId: "first" }] },
      b: { sessionId: "second", week: 5, season: 1, evidenceCards: [{ ...second, sessionId: "second" }] },
    },
  } as unknown as GameState;
}
describe("checking a source against recorded footage", () => {
  it.each(["positive", "negative"] as const)("checks two independent %s pressure reads exactly once", direction => {
    const state = evidenceState({ ...cue, id: "cue-2", direction }, { ...cue, direction });
    const checked = checkContactClaim(state, "p", "claim");
    expect(checked.contacts.c.trustLevel).toBe(direction === "positive" ? 53 : 47);
    expect(checked.contacts.other).toBe(state.contacts.other);
    const receipt = checked.contactIntel.p[0].evidenceClaim!.footageReview!;
    expect(receipt.cueIds).toEqual(["cue-1", "cue-2"]);
    expect(checked.contactIntel.u[0].evidenceClaim?.footageReview).toEqual(receipt);
    const loaded = JSON.parse(JSON.stringify(checked));
    expect(checkContactClaim(loaded, "p", "claim")).toBe(loaded);
  });

  it("leaves conflicting, unrelated, pre-claim and same-session readings unresolved", () => {
    const angled = evidenceState({ ...cue, watchSourceId: "fixture:shared" }, { ...cue, watchSourceId: "fixture:shared" });
    expect(reviewableFootage(angled, claim)).toBeUndefined();
    for (const second of [
      { ...cue, direction: "negative" as const }, { ...cue, playerId: "another" },
      { ...cue, pressureContext: false }, { ...cue, clarity: "glimpse" as const },
    ]) {
      expect(reviewableFootage(evidenceState(second), claim)).toBeUndefined();
    }
    const old = evidenceState(cue);
    old.reflectionJournal.a.week = 2;
    expect(reviewableFootage(old, claim)).toBeUndefined();
    const duplicate = evidenceState(cue);
    duplicate.reflectionJournal.b.sessionId = "first";
    expect(reviewableFootage(duplicate, claim)).toBeUndefined();
  });
});
