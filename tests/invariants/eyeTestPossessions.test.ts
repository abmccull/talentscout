import { describe, expect, it } from "vitest";
import { createRNG } from "@/engine/rng";
import { createSession } from "@/engine/observation/session";
import {
  captureEyeTestClip, EYE_TEST_PATTERNS, getEyeTestPossession, playEyeTestClip, resolveEyeTestFact,
} from "@/engine/observation/eyeTestPossessions";
import type { SessionPlayer } from "@/engine/observation/types";

function player(id: string, position: string, clubId: string): SessionPlayer {
  return { playerId: id, name: "Player " + id, position, clubId, age: 16,
    isFocused: false, focusedPhases: [], focusHistory: [] };
}

function watch() {
  const base = createSession({ activityType: "schoolMatch", specialization: "youth", countryId: "england",
    playerPool: [], seed: "two-plausible-calls", season: 1, week: 2 }, createRNG("film-draw"));
  return { ...base, eyeTestVersion: 1 as const, players: [
    player("a","CM","hill"), player("b","CAM","hill"), player("c","LW","hill"),
    player("d","CB","vale"), player("e","LB","vale"),
  ], phases: Array.from({ length: 6 }, (_,index) => ({
    index, minute: index * 10 + 3, description: "Other pitch-side commentary", moments: [],
  })) };
}

describe("first-hand touchline possessions", () => {
  it("covers six different 8-second passages with real shirts, two intact teams and a moving ball", () => {
    const session = watch();
    const patterns = session.phases.map(phase => {
      const film = getEyeTestPossession(session, phase.index)!;
      expect(film.frames.map(frame => frame.seconds)).toEqual([0,2,4,6,8]);
      expect(new Set(film.frames.map(frame => JSON.stringify(frame.ball))).size).toBeGreaterThan(2);
      expect(film.clip.minute).toBe(phase.minute);
      expect(film.clip.actors).toHaveLength(5);
      expect(new Set(film.clip.actors.map(a => a.id))).toEqual(new Set(["a","b","c","d","e"]));
      expect(new Set(film.clip.actors.map(a => a.side)).size).toBe(2);
      const sides = Object.fromEntries(film.clip.actors.map(a => [a.id,a.side]));
      expect(sides.a).toBe(sides.b); expect(sides.a).toBe(sides.c); expect(sides.a).not.toBe(sides.d); expect(sides.d).toBe(sides.e);
      for (const frame of film.frames) {
        for (const [id,point] of Object.entries(frame.positions)) {
          expect(frame.facts[id].description).toContain("Player " + id);
          expect(point.every(v => v >= 0 && v <= 100)).toBe(true);
          expect(frame.facts[id].classifications).toContain("noConclusion");
        }
        if (frame.ownerId) expect(frame.ball).toEqual(frame.positions[frame.ownerId]);
      }
      return film.clip.pattern;
    });
    expect(new Set(patterns)).toEqual(new Set(EYE_TEST_PATTERNS));
  });

  it("reconstructs an archived passage from a compact recipe independent of current focus or roster order", () => {
    const session = watch();
    const original = getEyeTestPossession(session, 2)!;
    const serialized = JSON.stringify(captureEyeTestClip(session, 2));
    expect(serialized).not.toMatch(/positions|performanceOffsets|potentialAbility|quality|isStandout|classifications/);
    const reversed = { ...session, players: [...session.players].reverse().map(p => ({...p, isFocused:true})) };
    expect(getEyeTestPossession(reversed, 2)).toEqual(original);
    expect(playEyeTestClip(JSON.parse(serialized))).toEqual(original);
  });

  it("replays the same scheduled fixture independently of who booked the visit", () => {
    const session = { ...watch(), watchSourceId: "fixture:local-42" };
    const second = { ...session, id: "another-session", activityInstanceId: "another-diary-entry" };
    const firstVisit = getEyeTestPossession(session, 0)!;
    const nextVisit = getEyeTestPossession(second, 0)!;
    expect(firstVisit.clip.id).not.toBe(nextVisit.clip.id);
    expect(firstVisit.clip.actors).toEqual(nextVisit.clip.actors);
    expect(nextVisit.frames.map(frame => [frame.positions, frame.ball, frame.ownerId]))
      .toEqual(firstVisit.frames.map(frame => [frame.positions, frame.ball, frame.ownerId]));
  });

  it("supports distinct factual records for an on-ball and off-ball actor in the same frame", () => {
    const session = watch();
    const phase = session.phases.findIndex(p => getEyeTestPossession(session,p.index)!.clip.pattern === "decoyRun");
    const film = getEyeTestPossession(session,phase)!;
    const frame = film.frames[2];
    const runner = film.clip.actors.find(a => a.role === "runner")!;
    const on = resolveEyeTestFact(session,phase,2,frame.ownerId!)!;
    const off = resolveEyeTestFact(session,phase,2,runner.id)!;
    expect(on.id).not.toBe(off.id);
    expect(on.classifications).toContain("technicalExecution");
    expect(off.classifications).toContain("offBallMovement");
    expect(off.description).toBe(frame.facts[runner.id].description);
    expect(off.description).not.toMatch(/standout|potential|star|talented|quality/i);
  });

  it("supports a decision only after its alternatives or preparation have actually appeared", () => {
    const session = watch();
    const films = session.phases.map(p => getEyeTestPossession(session,p.index)!);
    for (const film of films) for (const fact of Object.values(film.frames[0].facts)) {
      expect(fact.classifications).toEqual(["noConclusion"]);
    }
    const decoy = films.find(f => f.clip.pattern === "decoyRun")!;
    const passer = decoy.clip.actors.find(a => a.role === "passer")!;
    const receiver = decoy.clip.actors.find(a => a.role === "outlet")!;
    expect(decoy.frames[3].facts[passer.id].classifications).not.toContain("decisionMaking");
    expect(decoy.frames[4].facts[passer.id].classifications).toContain("decisionMaking");
    expect(decoy.frames[4].facts[passer.id].description).toContain("also within passing range");
    expect(decoy.frames[4].facts[receiver.id].classifications).not.toContain("preReceiveDecision");
    const support = films.find(f => f.clip.pattern === "supportAngle")!;
    const supportRunner = support.clip.actors.find(a => a.role === "runner")!;
    const adjustment = support.frames[3].facts[supportRunner.id];
    expect(adjustment.classifications).toContain("preReceiveDecision");
    expect(adjustment.description).toContain("before receiving");
  });

  it("keeps named goalkeepers visible in their own area when the outfield cast is sparse", () => {
    const session = watch();
    session.players = [player("keeper", "GK", "hill")];
    const film = getEyeTestPossession(session, 0)!;
    const keeper = film.clip.actors.find(actor => actor.id === "keeper")!;
    expect(keeper.role).toBeUndefined();
    expect(film.frames.every(frame => frame.positions.keeper[0] < 10)).toBe(true);
    expect(resolveEyeTestFact(session, 0, 1, "keeper")?.description).toContain("Player keeper");
  });

  it("preserves sparse and empty venue records without generating a scoutable fake identity", () => {
    const session = watch(); session.players = [session.players[0]];
    const film = getEyeTestPossession(session,0)!;
    const unidentified = film.clip.actors.filter(a => a.contextual);
    expect(unidentified).toHaveLength(4);
    const contextFact = resolveEyeTestFact(session,0,3,unidentified[0].id)!;
    expect(contextFact.contextual).toBe(true);
    expect(contextFact.description).toContain(unidentified[0].name);
    expect(resolveEyeTestFact(session,1,3,unidentified[0].id)).toBeUndefined();
    expect(resolveEyeTestFact(session,0,3,"invented opponent")).toBeUndefined();
    expect(resolveEyeTestFact(session,0,7,"a")).toBeUndefined();
    expect(resolveEyeTestFact(session,0,1.5,"a")).toBeUndefined();
    expect(resolveEyeTestFact(session,-1,0,"a")).toBeUndefined();
    expect(getEyeTestPossession({...session,players:[]},0)).toBeUndefined();
  });
});
