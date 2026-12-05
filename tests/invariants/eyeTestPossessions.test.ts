import { describe, expect, it } from "vitest";
import { createRNG } from "@/engine/rng";
import { createSession } from "@/engine/observation/session";
import {
  captureEyeTestClip, EYE_TEST_PATTERNS, getEyeTestPossession, playEyeTestClip, resolveEyeTestFact,
} from "@/engine/observation/eyeTestPossessions";
import type { SessionPlayer } from "@/engine/observation/types";
import type { GameState, PlannedEyeTest } from "@/engine/core/types";
import { earlierNamedPassage } from "@/engine/observation/frameComparison";
import { localReturnMatchSource } from "@/engine/observation/eyeTestFollowUp";
import { eyeTestPractice, recordEyeTestMark, skillForEyeTestMark } from "@/engine/observation/eyeTestNotebook";
import { reviewEyeTestFollowUp } from "@/engine/observation/eyeTestRetest";
import type { ObservationSession } from "@/engine/observation/types";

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
  function returnWatch(week: number, match: "smallSided" | "fullPitch", viewpoint: "touchline" | "goalEnd" = "touchline") {
    const plan: PlannedEyeTest = { match, viewpoint, markId: "original", playerId: "a", condition: "underPressure",
      question: "What happens when someone closes him down?", originalSource: "fixture:earlier",
      originalInterpretation: "decisionMaking", originalReaction: "promising" };
    return { ...watch(), contextualFilm: true as const, watchSourceId: localReturnMatchSource(plan, 1, week), eyeTestFollowUp: plan };
  }

  it("makes the booked match affect the football and can still leave a pressure question untested", () => {
    const pressure = { smallSided: 0, fullPitch: 0 };
    const decoyEndings = new Set<string>();
    for (let week = 1; week <= 16; week++) {
      for (const match of ["smallSided","fullPitch"] as const) {
        const visit = returnWatch(week, match);
        for (const phase of visit.phases) {
          const film = getEyeTestPossession(visit, phase.index)!;
          if (film.clip.response?.defending === "press") {
            pressure[match]++;
            const passer = film.clip.actors.find(actor => actor.role === "passer")!;
            expect(film.frames[2].facts[passer.id].classifications).toContain("pressureResponse");
          }
          if (film.clip.pattern === "decoyRun") {
            const final = film.frames[4];
            decoyEndings.add(film.clip.actors.find(actor => actor.id === final.ownerId)?.role ?? "free ball");
          }
        }
      }
    }
    expect(pressure.smallSided).toBeGreaterThan(pressure.fullPitch + 20);
    expect(pressure.smallSided).toBeLessThan(96);
    expect(decoyEndings.size).toBeGreaterThan(2);
  });

  it("keeps the same ball and evidence across viewing positions, with equivalent directional transcripts", () => {
    const sideline = returnWatch(3, "fullPitch");
    const goal = returnWatch(3, "fullPitch","goalEnd");
    expect(sideline.watchSourceId).toBe(goal.watchSourceId);
    const first = getEyeTestPossession(sideline, 0)!;
    const second = getEyeTestPossession(goal, 0)!;
    expect(second.clip.viewpoint).toBe("goalEnd");
    expect(playEyeTestClip(JSON.parse(JSON.stringify(second.clip)))).toEqual(second);
    expect(first.frames.map(frame => [frame.ball, frame.positions, frame.ownerId])).toEqual(
      second.frames.map(frame => [frame.ball, frame.positions, frame.ownerId]));
    for (const actor of first.clip.actors) for (const [i, frame] of first.frames.entries()) {
      expect(second.frames[i].facts[actor.id].classifications).toEqual(frame.facts[actor.id].classifications);
      expect(second.frames[i].facts[actor.id].description).not.toMatch(/upper|lower|right goal|left goal/);
    }
    expect(first.frames.flatMap(frame => Object.values(frame.facts)).some(fact => /upper|lower|right goal|left goal/.test(fact.description))).toBe(true);
  });

  it("uses a player's receiving skill in a pressured release and preserves adverse outcomes for strong players", () => {
    const intercepted = { novice: 0, experienced: 0 };
    for (let week = 1; week <= 16; week++) {
      const visit = returnWatch(week,"smallSided");
      for (const [experience, craft] of [["novice", 2], ["experienced", 18]] as const) {
        const players = visit.players.map(p => ({ ...p, receivingCraft: craft }));
        for (const phase of visit.phases) {
          const clip = captureEyeTestClip({ ...visit, players },phase.index)!;
          if (clip.response?.ending === "intercepted") {
            intercepted[experience]++;
            const film = playEyeTestClip(clip);
            const defender = clip.actors.find(actor => actor.role === "marker")!;
            expect(film.frames[4].ownerId).toBe(defender.id);
            expect(film.frames[4].facts[defender.id].description).toContain("Possession has changed sides");
          }
        }
      }
    }
    expect(intercepted.novice).toBeGreaterThan(intercepted.experienced + 5);
    expect(intercepted.experienced).toBeGreaterThan(0);
  });

  it("lets the same shirt defend an attack, build another and use its keeper under pressure", () => {
    let recycledToKeeper = false;
    const team = [player("keeper","GK","hill"), player("defender","CB","hill")];
    for (let week = 1; week <= 20; week++) {
      const visit = { ...returnWatch(week, "fullPitch"), players: team };
      const first = captureEyeTestClip(visit, 0)!;
      const second = captureEyeTestClip(visit, 1)!;
      const defender = (clip: typeof first) => clip.actors.find(actor => actor.id === "defender")!;
      expect(defender(first).side).toBe(defender(second).side);
      expect(["marker", "cover"]).toContain(defender(second).role);
      expect(["passer", "runner", "outlet"]).toContain(defender(first).role);
      for (const phase of visit.phases) {
        const film = getEyeTestPossession(visit, phase.index)!;
        if (film.frames[4].ownerId === "keeper") {
          recycledToKeeper = true;
          expect(film.frames[4].facts.keeper.description).toContain("receives the ball");
          expect(film.frames[4].positions.keeper[0]).toBeLessThan(10);
        }
      }
    }
    expect(recycledToKeeper).toBe(true);
  });

  it("bases a lesson on the return mark that settled the call, including restraint or an unsupported final claim", () => {
    const visit = returnWatch(4, "fullPitch");
    const session: ObservationSession = { ...visit, state: "active", eyeTestFollowUp: { ...visit.eyeTestFollowUp, condition: "open" } };
    function record(s: ObservationSession, phaseIndex: number, read: "supported" | "noConclusion" | "anomaly") {
      const playing = { ...s, currentPhaseIndex: phaseIndex };
      const film = getEyeTestPossession(playing,phaseIndex)!;
      const frameIndex = film.frames.findIndex(frame => frame.facts.a.classifications.some(value => value !== "noConclusion"));
      expect(frameIndex).toBeGreaterThan(0);
      const fact = film.frames[frameIndex].facts.a;
      return recordEyeTestMark(playing, { playerId: "a", phaseIndex, frameIndex, factId: fact.id,
        interpretation: read === "supported" ? fact.classifications.find(value => value !== "noConclusion")! : read,
        reaction: phaseIndex ? "concerning" : "promising", confidence: read === "noConclusion" ? "tentative" : "working", nextTest: "" });
    }
    const first = record(session,0,"supported");
    const revised = record(first,1,"supported");
    const last = revised.eyeTestMarks!.at(-1)!;
    expect(reviewEyeTestFollowUp(revised)).toMatchObject({ outcome: "revised", markIds: revised.eyeTestMarks!.map(mark => mark.id) });
    expect(eyeTestPractice(revised, {})).toMatchObject({ independentTest: true, withheld: false, skill: skillForEyeTestMark(last),
      description: expect.stringContaining("(concerning)") });
    expect(eyeTestPractice(revised,{})?.description.endsWith(last.description)).toBe(true);
    const withheld = record(first,1,"noConclusion");
    expect(reviewEyeTestFollowUp(withheld)?.outcome).toBe("withheld");
    expect(eyeTestPractice(withheld, {})).toMatchObject({ independentTest: true, withheld: true, skill: "playerJudgment" });
    const unsupported = record(first,1,"anomaly");
    expect(reviewEyeTestFollowUp(unsupported)?.outcome).toBe("withheld");
    expect(eyeTestPractice(unsupported, {})).toBeUndefined();
  });

  it("keeps an unidentified shirt out of independent comparison and follow-up practice after learning the name", () => {
    const visit: ObservationSession = { ...watch(), state: "active", currentPhaseIndex: 0, watchSourceId: "current" };
    const film = getEyeTestPossession(visit, 0)!;
    const fact = film.frames[2].facts.a;
    const current = recordEyeTestMark(visit, { playerId: "a", phaseIndex: 0, frameIndex: 2, factId: fact.id,
      interpretation: fact.classifications.find(domain => domain !== "noConclusion")!, confidence: "working",
      reaction: "interesting", nextTest: "Check this movement in another game." });
    const original = current.eyeTestMarks![0];
    const journal = (anonymousMark: boolean, anonymousShirt: boolean) => ({ earlier: {
      id: "earlier", sessionId: "earlier", watchSourceId: "old-game", season: 1, week: 1,
      eyeTestMarks: [{ ...original, contextual: anonymousMark }],
      eyeTestClips: [{ ...film.clip, actors: film.clip.actors.map(actor => actor.id === "a" && anonymousShirt
        ? { ...actor, contextual: true, name: "Dark shirt " + actor.shirt } : actor) }],
    } }) as unknown as GameState["reflectionJournal"];
    for (const [mark, shirt] of [[true, false], [false, true], [true, true]]) {
      const notes = journal(mark, shirt);
      expect(earlierNamedPassage("a", visit.id, "current", "scout", notes, {})).toBeUndefined();
      expect(eyeTestPractice(current, notes)).toMatchObject({ independentTest: false });
    }
    const identified = journal(false, false);
    identified.earlier.eyeTestMarks = [original,
      ...[2.5, 1.25, 2.5, 0, -1, 9].map(atSeconds => ({ ...original, atSeconds })),
      { ...original, contextual: true, atSeconds: 3 }, { ...original, playerId: "b", atSeconds: 5 },
      { ...original, clipId: "unrelated", atSeconds: 6 }];
    expect(earlierNamedPassage("a", visit.id, "current", "scout", identified, {})).toMatchObject({
      clip: { id: film.clip.id }, markedSeconds: [0, 1.25, 2.5, 4],
    });
    expect(eyeTestPractice(current, identified)).toMatchObject({ independentTest: true });
  });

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
