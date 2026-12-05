import { describe, expect, it, vi } from "vitest";
import { createTrainingFilm } from "@/engine/observation/eyeTestPossessions";
import type { BallSegmentV3, EyeTestClipV3 } from "@/engine/observation/touchlineFilmTypes";
import { filmSoundCues, presentFilmSounds, type FilmSoundCue } from "@/components/game/observation/touchline/filmSound";

describe("contact sounds on the displayed film clock", () => {
  it("uses the recorded contact instant and leaves a missed reach silent", () => {
    const film = { ...createTrainingFilm("sound-contact", 0, 3), performanceRevision: 2 as const };
    const touch = film.contacts.find(c => c.motion === "receive")!;
    expect(filmSoundCues(film)).toContainEqual(expect.objectContaining({ material: "boot", at: touch.at }));
    expect(filmSoundCues({ ...film, contacts: [{ ...touch, motion: "save", surface: "glove", outcome: "miss" }] } satisfies EyeTestClipV3)
      .some(c => c.material === "glove")).toBe(false);
    expect(filmSoundCues({ ...film, contacts: [{ ...touch, motion: "collect", surface: "hand", take: "pickup" }] } satisfies EyeTestClipV3)
      .some(c => c.material === "boot" || c.material === "glove")).toBe(false);
    expect(filmSoundCues(createTrainingFilm("sound-contact", 0, 2))).toEqual([]);
    expect(filmSoundCues({ ...film, performanceRevision: undefined })).toEqual([]);
  });

  it("separates passing a painted line from hitting the real enclosure or playing surface", () => {
    const film = { ...createTrainingFilm("sound-boundary", 0, 3), performanceRevision: 2 as const };
    const segment = (event: BallSegmentV3["event"], start: number, vx: number): BallSegmentV3 =>
      ({ event, start, end: start + 1, p: [start, 1, 0], v: [vx, -2, 0], a: [0,0,0], omega: [0,0,0] });
    const ballSegments = [segment("kick",0,10), segment("goalLine",1,10), segment("wall",2,-8), segment("ground",3,-6)];
    const view = { ...film, contacts: [], ballSegments };
    const hall = filmSoundCues({ ...view, ground: { ...film.ground, surface: "wood" } } satisfies EyeTestClipV3);
    expect(hall.map(c => [c.at,c.material])).toEqual([[2,"wall"],[3,"floor"]]);
    expect(filmSoundCues({ ...view, ground: { ...film.ground, surface: "grass" } } satisfies EyeTestClipV3)[1].material).toBe("grass");
  });

  it("does not anticipate a cue, repeat a stationary picture or burst through skipped history", () => {
    const cues: FilmSoundCue[] = [1, 1.2, 2].map(at => ({ at, material: "boot", gain: .6 }));
    const play = vi.fn();
    for (const [before, after] of [[.98,.999],[.999,1],[1,1],[1,2.01],[2.01,.7]]) {
      presentFilmSounds(cues,before,after,play);
    }
    expect(play.mock.calls.map(([cue]) => cue.at)).toEqual([1,2]);
  });

  it("plays a contact on the first tactical-board picture after it occurs", () => {
    const play = vi.fn();
    presentFilmSounds([{ at: 1.015, material: "boot", gain: .5 }], 1, 1.083, play);
    expect(play).toHaveBeenCalledOnce();
  });
});
