import { describe, expect, it } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";
import { cameraPan, clearSightline, frameCamera } from "@/components/game/observation/touchline/filmCamera";
import { directSideline, sampleSidelineActor } from "@/components/game/observation/touchline/sidelineDirection";
import { academyBench, audienceSeats, standSeat, standingPlaces } from "@/components/game/observation/touchline/sidelinePlaces";
import { createTrainingFilm, TOUCHLINE_FAMILIES } from "@/engine/observation/eyeTestPossessions";
import { recordPassage } from "@/engine/observation/recordTouchlineFilm";
import type { ActionFamily, BallSegmentV3, EyeTestClipV2 } from "@/engine/observation/touchlineFilmTypes";
import { sampleRecordedFilm } from "@/engine/observation/touchlineMotion";
import { resolveGroundBooking } from "@/engine/world/observationGrounds";
import type { GroundSetting } from "@/engine/world/observationGroundTypes";

function record(setting: GroundSetting, family: ActionFamily = "decoyRun") {
  const ground = resolveGroundBooking({ setting, country: "england", subRegionName: "London",
    seed: "sideline-staging", season: 2, week: 4 });
  return recordPassage({ sourceId: "sideline-staging", players: [], ground, phaseIndex: 0, minute: 8, practiceFamily: family });
}

describe("people at a recorded touchline", () => {
  it("seats the booked Isar and Ferry groups, preserving archived positions and the indoor control", () => {
    for (const [setting, groundId, layout] of [
      ["academy", "ground/germany/isar/campus", "academy-bowl"],
      ["grassroots", "ground/england/tyne/common", "grassroots-yard"],
      ["futsal", "ground/brazil/jardim/hall", "futsal-school"],
    ] as const) {
      const film = record(setting);
      const ground = { ...film.ground, groundId, layout, crowd: 4,
        lengthM: setting === "academy" ? 100 : setting === "grassroots" ? 64 : 30 };
      const legacy = directSideline({ ...film, v: 3, ground });
      expect(legacy).toEqual(directSideline({ ...film, v: 2, ground }));
      expect(legacy.every(person => person.seatTop === undefined)).toBe(true);
      const current = { ...film, v: 3 as const, watchRevision: 1 as const, ground };
      const cast = directSideline(current);
      expect(cast.map(a => a.id)).toEqual(legacy.map(a => a.id));
      const after = directSideline({ ...current, id: "different week at the same saved pitch", events: [] });
      const seats = (people: typeof cast) => people.map(({ id, x, y, z, seatTop }) => ({ id, x, y, z, seatTop }));
      expect(seats(after)).toEqual(seats(cast));
      if (setting === "academy") {
        const bench = academyBench(ground, true);
        const sub = cast.find(a => a.role === "substitute")!;
        expect(sub.seatTop).toBe(bench.seatTop);
        expect(Math.abs(sub.x - bench.x)).toBeLessThan(7 / 2);
        expect(Math.abs(sub.z - bench.z)).toBeLessThan(.24);
        expect(cast.find(a => a.role === "parent")).toMatchObject(standSeat(ground, 22, 0));
      } else if (setting === "grassroots") {
        const [first, second] = cast.filter(a => a.seatTop !== undefined);
        expect(Math.hypot(first.x - second.x, first.z - second.z)).toBeCloseTo(1.15);
        expect(cast.every(a => !a.cue)).toBe(true);
        const seats = audienceSeats(ground, cast);
        expect(seats.length).toBeGreaterThan(27);
        const overflow = standingPlaces(ground, cast);
        expect(seats.length + overflow.length).toBeGreaterThanOrEqual(112 - 2);
        for (const place of overflow) {
          expect(seats.every(seat => Math.hypot(place.x-seat.x, place.z-seat.z) >= .63)).toBe(true);
        }
        for (const seat of seats) {
          expect(cast.every(a => Math.hypot(a.x-seat.x,a.z-seat.z) >= .63)).toBe(true);
        }
        expect(new Set(seats.map(seat => seat.x + "/" + seat.z)).size).toBe(seats.length);
      } else {
        expect(seats(cast)).toEqual(seats(legacy));
      }
    }
  });

  it("gives a completed board impact a single delayed witness with a quiet lead-in and a settled finish", () => {
    const film = record("futsal");
    const impact: BallSegmentV3 = { start: 4.32, end: 5.5, event: "board", p: [8, .53, 2],
      v: [-3, 1, 0], a: [0,-9.81,0], omega: [0,0,0] };
    const current = { ...film, v: 3 as const, watchRevision: 1 as const, performanceRevision: 2 as const, events: [] };
    const actors = directSideline({ ...current, ballSegments: [impact] });
    const witness = actors.find(a => a.cue)!;
    expect(actors.filter(a => a.cue)).toHaveLength(1);
    expect(witness.role).toBe("substitute");
    expect(witness.cue?.target).toEqual([8,2]);
    expect(sampleSidelineActor(witness, impact.start).weight).toBe(0);
    expect(sampleSidelineActor(witness, witness.cue!.start + .4).weight).toBe(1);
    expect(sampleSidelineActor(witness, 7.96).weight).toBe(0);
    const quiet = directSideline({ ...current, ballSegments: [] });
    expect(quiet.filter(a => a.cue)).toHaveLength(0);
    expect(sampleSidelineActor(quiet.find(a => a.id === witness.id)!, impact.start))
      .toEqual(sampleSidelineActor(witness, impact.start));
    expect(directSideline({ ...current, ballSegments: [{ ...impact, start: 7.83, end: 8 }] }).filter(a => a.cue))
      .toHaveLength(0);
  });

  it("lets a substitute point to the recorded rebound only after impact", () => {
    const clip = record("futsal");
    const rebound: BallSegmentV3 = { start: 5, end: 7, event: "wall", p: [12, 0.3, 8], v: [-3, 0, 2],
      a: [0, -9.81, 0], omega: [0, 0, 0] };
    const sub = directSideline({ ...clip, v: 3, performanceRevision: 2, ballSegments: [rebound] })
      .find(actor => actor.role === "substitute")!;
    expect(sub.cue?.target).toEqual([12, 8]);
    expect(sub.cue!.start).toBeGreaterThan(rebound.start);
    expect(sampleSidelineActor(sub, rebound.start - .01).gesture).not.toBe("point");
  });

  it("places a different sideline at all seven settings and keeps viewing spots stable across passages", () => {
    const casts = new Set<string>();
    const settings: GroundSetting[] = ["training", "academy", "tournament", "grassroots", "park", "street", "futsal"];
    for (const setting of settings) {
      const clip = record(setting);
      const actors = directSideline(clip);
      const next = directSideline({ ...clip, id: "another passage", minute: 19 });
      expect(actors.length).toBeGreaterThanOrEqual(2);
      expect(actors.length).toBeLessThanOrEqual(4);
      casts.add(actors.map(actor => actor.role).join(","));
      for (const [i, actor] of actors.entries()) {
        expect(next[i]).toMatchObject({ id: actor.id, x: actor.x, y: actor.y, z: actor.z, hasPhone: actor.hasPhone });
        expect(actor.z).toBeLessThan(-clip.ground.widthM / 2 - 0.6);
        expect(Math.abs(actor.x)).toBeLessThan(clip.ground.lengthM / 2);
        for (const other of actors.slice(i + 1)) expect(Math.hypot(other.x - actor.x, other.z - actor.z)).toBeGreaterThan(1.1);
      }
    }
    expect(casts.size).toBe(settings.length);
  });

  it("respects an empty attendance and the spectator deck height at an indoor balcony", () => {
    const clip = record("futsal");
    const gallery = { ...clip, ground: { ...clip.ground, layout: "futsal-balcony" } };
    const supporter = directSideline(gallery).find(actor => actor.role === "supporter")!;
    expect(supporter.y).toBeCloseTo(2.86);
    expect(directSideline(gallery).find(actor => actor.role === "coach")!.y).toBe(0);
    expect(directSideline({ ...gallery, ground: { ...gallery.ground, crowd: 0 } }).map(actor => actor.role))
      .toEqual(["coach", "substitute"]);
    const park = record("park");
    expect(directSideline({ ...park, ground: { ...park.ground, crowd: 0 } })).toEqual([]);
  });

  it("keeps at least one complete sideline silhouette in the wide view of central play at every venue", () => {
    const settings: GroundSetting[] = ["training", "academy", "tournament", "grassroots", "park", "street", "futsal"];
    for (const setting of settings) {
      const clip = record(setting);
      const actors = directSideline(clip);
      const frames = Array.from({ length: 33 }, (_, i) => sampleRecordedFilm(clip, i / 4));
      const { lengthM, widthM } = clip.ground;
      const aspect = 1.9;
      const side = clearSightline("wide", frames.filter((_, i) => i % 2 === 0), null, lengthM, widthM, aspect);
      const visible = [0, 2, 4, 6, 8].some(time => {
        const aim = frameCamera("wide", frames[time * 4].ball, undefined, cameraPan(frames.map(f => f.ball), time * 4),
          lengthM, widthM, aspect, side, frames[0].ball);
        const camera = new PerspectiveCamera(aim.fov, aspect, aim.near, 275);
        camera.position.set(aim.position.x, aim.position.y, aim.position.z);
        camera.lookAt(aim.target.x, aim.target.y, aim.target.z);
        camera.updateMatrixWorld(true);
        return actors.some(actor => [0, 1.83].every(height => {
          const point = new Vector3(actor.x, actor.y + height, actor.z).project(camera);
          return Math.abs(point.x) < 0.98 && Math.abs(point.y) < 0.98 && Math.abs(point.z) < 1;
        }));
      });
      expect(visible, setting).toBe(true);
    }
  });

  it("only applauds after a keeper touches an opponent's delivery, with independent reaction times", () => {
    const clip = record("tournament", "keeperLowCross");
    const incoming = clip.ballTravel.find(pass => pass.landing === "hands")!;
    const actors = directSideline({ ...clip, ground: { ...clip.ground, crowd: 40 } });
    const clappers = actors.filter(a => a.cue?.gesture === "applaud");
    expect(clappers).toHaveLength(2);
    expect(clappers[0].cue!.start).not.toBe(clappers[1].cue!.start);
    for (const actor of clappers) {
      expect(actor.cue!.start).toBeGreaterThan(incoming.end);
      expect(sampleSidelineActor(actor, incoming.end).gesture).toBe("watch");
      expect(sampleSidelineActor(actor, actor.cue!.start + 0.35)).toMatchObject({ gesture: "applaud", weight: 1 });
    }
    const miss = { ...clip, ballTravel: clip.ballTravel.map(pass => pass === incoming
      ? { ...pass, toId: undefined, landing: "free" as const } : pass) };
    expect(directSideline(miss).some(actor => actor.cue?.gesture === "applaud")).toBe(false);
    const distribution: EyeTestClipV2 = { ...clip, ballTravel: [ { ...incoming, fromId: incoming.toId! } ] };
    expect(directSideline(distribution).some(actor => actor.cue?.gesture === "applaud")).toBe(false);
  });

  it("reaches the captured palm-to-palm pose at both claps in quiet and busy venues", () => {
    const settings: GroundSetting[] = ["grassroots", "park", "tournament", "futsal"];
    for (const setting of settings) {
      const clip = record(setting, "keeperLowCross");
      const clappers = directSideline(clip).filter(actor => actor.cue?.gesture === "applaud");
      expect(clappers.length, setting).toBeGreaterThan(0);
      for (const actor of clappers) {
        const { start, duration } = actor.cue!;
        for (const contact of [0.52, 0.75]) {
          const pose = sampleSidelineActor(actor, start + contact * duration);
          expect(pose.gesture).toBe("applaud");
          expect(pose.phase).toBeCloseTo(contact);
          expect(pose.weight).toBe(1);
        }
        expect(sampleSidelineActor(actor, start + 0.06).weight).toBeLessThan(0.2);
        expect(sampleSidelineActor(actor, start + duration - 0.06).weight).toBeLessThan(0.2);
      }
    }
  });

  it("points after an observable off-ball run and stays quiet for a still player or carrier", () => {
    const clip = record("training");
    const run = clip.events.find(event => event.kind === "run")!;
    const coach = directSideline(clip).find(actor => actor.role === "coach")!;
    expect(coach.cue?.gesture).toBe("point");
    expect(coach.cue!.start).toBeGreaterThan(run.at);
    expect(sampleSidelineActor(coach, run.at).weight).toBe(0);
    const point = clip.tracks[run.actorId][0];
    const still: EyeTestClipV2 = { ...clip, tracks: { ...clip.tracks, [run.actorId]: [point, point, point, point, point] } };
    expect(directSideline(still).find(a => a.role === "coach")!.cue).toBeUndefined();
    const onBall = { ...clip, firstOwner: run.actorId, ballTravel: [] };
    expect(directSideline(onBall).find(a => a.role === "coach")!.cue).toBeUndefined();
  });

  it("replays the same phone and idle poses regardless of later outcomes, evidence labels and seek order", () => {
    const clip = record("park");
    const parent = directSideline(clip).find(actor => actor.hasPhone)!;
    const archived = { ...clip, events: [], ballTravel: [], groundCarries: undefined };
    const quiet = directSideline(archived).find(actor => actor.hasPhone)!;
    for (const t of [0, 2, 4, 7, 2, 0]) {
      expect(sampleSidelineActor(quiet, t)).toEqual(sampleSidelineActor(parent, t));
    }
    expect(sampleSidelineActor(parent, 2)).toMatchObject({ gesture: "film", weight: 1 });
    expect(sampleSidelineActor(parent, 0).gesture).toBe("watch");
    const early = sampleSidelineActor(parent, parent.cue!.start - 0.001);
    const late = sampleSidelineActor(parent, parent.cue!.start + 0.001);
    expect(Math.abs(late.watchPhase - early.watchPhase)).toBeLessThan(0.002);
    expect(late.weight).toBeLessThan(0.001);
  });

  it("derives reactions without changing the original saved physical recording", () => {
    const clip = createTrainingFilm("unchanged", TOUCHLINE_FAMILIES.indexOf("keeperLowCross"));
    const original = JSON.stringify(clip);
    for (const actor of directSideline(clip)) sampleSidelineActor(actor, 2);
    expect(JSON.stringify(clip)).toBe(original);
  });
});
