import { describe, expect, it } from "vitest";
import { createTrainingFilm, isPlayableEyeTestClip } from "@/engine/observation/eyeTestPossessions";
import { compileContactFilm } from "@/engine/observation/recordContactFilm";
import { recordPassage } from "@/engine/observation/recordTouchlineFilm";
import { reachableInterception, rollingPoint } from "@/engine/observation/footballPerformance";
import { contactPoint, trackPosition } from "@/engine/observation/touchlineTracks";
import type { SessionPlayer } from "@/engine/observation/types";

const ground = createTrainingFilm("training-ground", 0).ground;
const baseSkills = { firstTouch: 10, anticipation: 10, decisionMaking: 10, passing: 10,
  finishing: 10, marking: 10, tackling: 10, agility: 10 };

function watch(change: Partial<typeof baseSkills> = {}, pressure = 10, version: 2 | 3 = 3) {
  const players: SessionPlayer[] = ["home", "away"].flatMap(clubId =>
    ["GK", "CB", "RB", "CM", "ST", "LW", "RW", "CB", "CM", "ST", "RB", "ST", "CM"].map((position, index) => ({
      playerId: clubId + index, clubId, position, name: clubId + index,
      footballSkills: clubId === "home" && index === 11 ? { ...baseSkills, ...change } : baseSkills,
      isFocused: false, focusHistory: [], focusedPhases: [],
    })),
  );
  return recordPassage({ ground, sourceId: "same-booking", minute: 1, phaseIndex: 0,
    openingLead: "home11", opponentPress: pressure, players }, version);
}

describe("physical football choices in newly recorded internal films", () => {
  it("keeps the named subject on the pitch and the inputs private across save and replay", () => {
    const clip = compileContactFilm(watch({ anticipation: 17 }));
    const roundTrip = JSON.parse(JSON.stringify(clip));
    expect(isPlayableEyeTestClip(roundTrip)).toBe(true);
    expect(clip.actors.find(a => a.id === "home11")?.role).toBe("runner");
    expect(clip.actors).toHaveLength(2 * ground.playersPerSide);
    expect(roundTrip).toEqual(compileContactFilm(watch({ anticipation: 17 })));
    expect(JSON.stringify(clip)).not.toMatch(/footballSkills|receivingCraft|decisionMaking|playingFoot/);
    expect(watch({ anticipation: 3 }, 10, 2)).toEqual(watch({ anticipation: 19 }, 10, 2));
    expect(watch({}, 10, 2).performanceRevision).toBeUndefined();
  });

  it("changes the timing of a visible glance and the opponent's arrival independently", () => {
    const low = watch({ anticipation: 4 }), high = watch({ anticipation: 17 });
    const look = (clip: typeof low) => clip.events.find(e => e.actorId === "home11" && e.lookAtId)!;
    expect(look(high).at).toBeLessThan(look(low).at - .3);
    expect(look(low).lookAtId).toBe(look(high).lookAtId);
    const marker = look(low).lookAtId!;
    expect(low.tracks[marker]).toEqual(high.tracks[marker]);
    const early = watch({}, 17), late = watch({}, 4);
    expect(trackPosition(early.tracks[marker], 0)).toEqual(trackPosition(late.tracks[marker], 0));
    expect(trackPosition(early.tracks[marker], 2)).not.toEqual(trackPosition(late.tracks[marker], 2));
    expect(early.pressureReception?.at).toBe(late.pressureReception?.at);
  });

  it("intercepts a rolling pass only when the defender can reach the original line in time", () => {
    const clip = watch(), defender = clip.actors.find(a => a.role === "marker")!;
    const fixed = (x: number) => { clip.tracks[defender.id] = [[x,0],[x,0],[x,0],[x,0],[x,0]]; };
    fixed(0);
    const boot = contactPoint(clip, defender, 1.5, .11, Math.PI);
    const from: [number, number] = [-5, boot[1]], to: [number, number] = [5, boot[1]];
    const hit = reachableInterception(clip, defender, from, to, 1, 2, undefined)!;
    expect(hit).toBeDefined();
    expect(hit.gap).toBeLessThan(.58);
    expect(hit.at).toBeLessThan(2);
    const line = rollingPoint(clip, from, to, 1, 2, hit.at);
    expect(Math.hypot(hit.point[0]-line[0], hit.point[1]-line[1])).toBeLessThan(.006);
    fixed(10);
    expect(reachableInterception(clip, defender, from, to, 1, 2, undefined)).toBeUndefined();
  });

  it("looks toward the runner when tracking a decoy and toward the ball when holding the lane", () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 24; seed++) {
      const clip = recordPassage({ ground, sourceId: "decoy-reading-" + seed, players: [], minute: 1, phaseIndex: 0, practiceFamily: "decoyRun" }, 3);
      const defender = clip.actors.find(actor => actor.role === "marker")!;
      const runner = clip.actors.find(actor => actor.role === "runner")!;
      const action = clip.events.find(event => event.actorId === defender.id && event.kind === "jockey")!;
      const glance = clip.events.find(event => event.actorId === defender.id && event.lookAtId)!;
      const follows = action.description.includes("tracks the inside runner");
      expect(glance.at).toBeLessThan(action.at);
      expect(glance.lookAtId).toBe(follows ? runner.id : clip.ballTravel[0].fromId);
      seen.add(follows ? "follow" : "hold");
    }
    expect(seen).toEqual(new Set(["follow", "hold"]));
  });
});
