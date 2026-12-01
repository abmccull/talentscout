import { afterEach, describe, expect, it, vi } from "vitest";
import { createSession } from "@/engine/observation/session";
import { createRNG } from "@/engine/rng";
import {
  createTrainingFilm, eyeTestFrameAt, isPlayableEyeTestClip, playEyeTestClip, recordEyeTestFilm,
  sampleTouchlineFilm, TOUCHLINE_FAMILIES,
} from "@/engine/observation/eyeTestPossessions";
import { compileContactFilm } from "@/engine/observation/recordContactFilm";
import { careerFilmVersion } from "@/engine/observation/filmRecordingVersion";
import { evidenceTime } from "@/engine/observation/touchlineMotion";

afterEach(() => vi.unstubAllEnvs());

describe("contact-timed recordings", () => {
  it.each(TOUCHLINE_FAMILIES)("retains %s contacts, replay and five evidence checkpoints after storage", family => {
    const source = createTrainingFilm("save-and-seek", TOUCHLINE_FAMILIES.indexOf(family));
    const original = JSON.stringify(source);
    const clip = compileContactFilm(source);
    const reloaded = JSON.parse(JSON.stringify(clip));
    expect(JSON.stringify(source)).toBe(original);
    expect(isPlayableEyeTestClip(reloaded)).toBe(true);
    const film = playEyeTestClip(clip), archive = playEyeTestClip(reloaded);
    expect(archive.frames.map(frame => frame.seconds)).toEqual([0, 2, 4, 6, 8]);
    expect(archive.frames).toEqual(film.frames);
    for (const contact of clip.contacts) {
      const sample = sampleTouchlineFilm(film, contact.at);
      expect(sample.actors[contact.actorId].contact).toEqual(contact);
      expect(sample.actors[contact.actorId].foot).toBe(contact.foot);
      expect(sample.actors[contact.actorId].phase).toBe(.5);
    }
    for (const at of [7.996, 3.1, 0, 7, 2.025]) {
      expect(sampleTouchlineFilm(archive, at)).toEqual(sampleTouchlineFilm(film, at));
    }
    expect(isPlayableEyeTestClip({ ...clip, contacts: [] })).toBe(false);
    expect(isPlayableEyeTestClip({ ...clip, ballSegments: [] })).toBe(false);
    expect(isPlayableEyeTestClip({ ...clip, contacts: [{ ...clip.contacts[0], plantAt: Infinity }] })).toBe(false);
  });

  it("never rounds a witness forward across reception, including just before a notebook tick", () => {
    const clip = createTrainingFilm("future-contact", 0, 3);
    const film = playEyeTestClip(clip);
    const receiver = clip.pressureReception!;
    const scored = clip.events.find(e => e.actorId === receiver.receiverId && e.at === receiver.at && e.kind === "receive")!;
    const early = eyeTestFrameAt(film, receiver.at - .00001);
    expect(early.seconds).toBeLessThan(receiver.at);
    expect(early.facts[scored.actorId].description).not.toContain(scored.description);
    const witnessed = eyeTestFrameAt(film, Math.ceil(receiver.at * 20) / 20);
    expect(witnessed.facts[scored.actorId].description).toContain(scored.description);
    for (let tick = 0; tick <= 160; tick++) {
      expect(evidenceTime(tick / 20, true)).toBe(tick / 20);
      if (tick) expect(evidenceTime(tick / 20 - .00001, true)).toBe((tick - 1) / 20);
    }
  });

  it("enrolls new internal careers and plays a retained passage across rollback", () => {
    vi.stubEnv("NEXT_PUBLIC_OBSERVATION_RECORDING_VERSION", "3");
    expect(careerFilmVersion({})).toBe(2);
    const series = { observationRecordingVersion: 3 } as const;
    const source = createTrainingFilm("new-career", 0);
    const career = createSession({activityType:"schoolMatch",specialization:"youth", playerPool:[
      { playerId:"prospect",name:"Jordan",position:"CM",isFocused:false,focusHistory:[],focusedPhases:[] },
    ], seed:"internal",week:1,season:1},createRNG("internal"));
    const recorded = recordEyeTestFilm(career, source.ground, undefined, [], undefined, careerFilmVersion(series));
    expect(recorded.recordedFilm!.every(clip => clip.v === 3)).toBe(true);
    vi.stubEnv("NEXT_PUBLIC_OBSERVATION_RECORDING_VERSION", "2");
    expect(careerFilmVersion(series)).toBe(2);
    const retained = JSON.parse(JSON.stringify(recorded.recordedFilm!.slice(0,1)));
    const revisited = recordEyeTestFilm(career, source.ground, undefined, retained, undefined, careerFilmVersion(series));
    expect(revisited.recordedFilm![0]).toEqual(retained[0]);
    expect(revisited.recordedFilm!.slice(1).every(clip => clip.v === 2)).toBe(true);
  });
});
