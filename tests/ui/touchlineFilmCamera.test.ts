import { describe, expect, it } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";
import { adjacentFilmFrame, cameraPan, clearSightline, clockSeconds, frameCamera, type LensAngle } from "@/components/game/observation/touchline/filmCamera";
import { createPassageCamera, includeBall } from "@/components/game/observation/touchline/passageCamera";
import { directPressureCamera, frameGroup, holdPressureCamera } from "@/components/game/observation/touchline/pressureCamera";
import { playEyeTestClip, sampleTouchlineFilm } from "@/engine/observation/eyeTestPossessions";
import { compileContactFilm } from "@/engine/observation/recordContactFilm";
import { recordPassage } from "@/engine/observation/recordTouchlineFilm";
import { resolveGroundBooking } from "@/engine/world/observationGrounds";

describe("touchline footage", () => {
  it("keeps the loose ball and both chasers in view when tracking either runner", () => {
    const seed = "known-camera-control-1";
    const ground = resolveGroundBooking({ setting: "park", country: "england", season: 1, week: 3, seed });
    const clip = compileContactFilm(recordPassage({ sourceId: "held-out-" + seed + "-looseBallRecovery",
      players: [], practiceFamily: "looseBallRecovery", ground, phaseIndex: 0, minute: 7 }, 3));
    const film = playEyeTestClip(clip);
    const runners = clip.actors.filter(actor => actor.role === "runner" || actor.role === "marker");
    expect(runners).toHaveLength(2);
    const aspect = 1238 / 462;
    const frameAt = createPassageCamera(film, aspect);
    for (const target of [null, ...runners.map(actor => actor.id)]) {
      for (let frame = 159; frame <= 249; frame += 3) {
        const time = frame / 60;
        const sample = sampleTouchlineFilm(film, time);
        const view = frameAt(time, sample, target, "touchline");
        const camera = new PerspectiveCamera(view.fov, aspect, view.near, 275);
        camera.position.set(view.position.x, view.position.y, view.position.z);
        camera.lookAt(view.target.x, view.target.y, view.target.z);
        camera.updateMatrixWorld();
        for (const point of [sample.ball, ...runners.flatMap(actor => [0, 1.94].map(y => ({ ...sample.actors[actor.id], y })))]) {
          const projected = new Vector3(point.x, point.y, point.z).project(camera);
          expect(Math.max(Math.abs(projected.x), Math.abs(projected.y))).toBeLessThan(.9);
          expect(Math.abs(projected.z)).toBeLessThan(1);
        }
      }
    }
  });
  it("holds identical seats and optics through the same incoming cross", () => {
    const ground = resolveGroundBooking({ setting: "academy", country: "england", season: 1, week: 3, seed: "keeper-angles" });
    const source = recordPassage({ sourceId: "keeper-angles", players: [], practiceFamily: "farPostCover", ground, phaseIndex: 0, minute: 7 }, 3);
    const films = (["catch", "parry", "drop", "miss"] as const).map(outcome => playEyeTestClip(compileContactFilm(source, outcome)));
    const clip = films[0].clip;
    if (clip.v !== 3) throw new Error("Expected a recorded keeper passage");
    const save = clip.contacts.find(c => c.motion === "save")!;
    expect(save.at).toBeGreaterThan(1);
    for (const aspect of [1.02, 2.25]) {
      const cameras = films.map(film => createPassageCamera(film, aspect));
      for (const target of [null, save.actorId]) for (const angle of ["touchline", "goalEnd", "wide"] as const) {
        for (let frame = 0; frame / 60 < save.at; frame++) {
          const at = frame / 60;
          const frames = films.map((film, i) => cameras[i](at, sampleTouchlineFilm(film, at), target, angle));
          for (const other of frames.slice(1)) expect(other).toEqual(frames[0]);
        }
      }
    }
  });

  it("keeps the duel, a supporting shirt and the ball within the held shot at every venue size", () => {
    for (const setting of ["training", "academy", "tournament", "street", "park", "grassroots", "futsal"] as const) {
      const ground = resolveGroundBooking({ setting, country: "england", season: 1, week: 3, seed: "sideline" });
      const clip = recordPassage({ sourceId: "pressure-seating", players: [], practiceFamily: "receiveUnderPressure",
        ground, phaseIndex: 0, minute: 7 });
      const contact = clip.pressureReception!;
      const film = playEyeTestClip(clip);
      const sampleAt = (at: number) => sampleTouchlineFilm(film, at);
      const outlet = clip.actors.find(actor => actor.role === "outlet")!;
      for (const aspect of [1.45, 2.25]) {
        const shot = directPressureCamera(sampleAt, contact.receiverId, contact.markerId, contact.at,
          outlet.id, ground.lengthM, ground.widthM, aspect)!;
        for (const at of [0, .45, .75, .85, clip.ballTravel[0].start, (clip.ballTravel[0].start + contact.at) / 2,
          contact.at, contact.at - .55, contact.at + .55, contact.at + .25, contact.at]) {
          const sample = sampleAt(at);
          const play = frameCamera("touchline", sample.ball, undefined, sample.ball, ground.lengthM, ground.widthM, aspect, shot.side, shot.seat);
          const framing = holdPressureCamera(play, shot, at);
          const ids = [contact.receiverId, contact.markerId];
          if (at >= contact.at - .55) {
            expect(framing.fov).toBeCloseTo(shot.frame.fov);
            ids.push(outlet.id);
          }
          const camera = new PerspectiveCamera(framing.fov, aspect, framing.near, 275);
          camera.position.set(framing.position.x, framing.position.y, framing.position.z);
          camera.lookAt(framing.target.x, framing.target.y, framing.target.z);
          camera.updateMatrixWorld();
          const points = [sample.ball, ...ids.flatMap(id => [0, 1.94].map(y => ({ x: sample.actors[id].x, y, z: sample.actors[id].z })))];
          for (const p of points) {
            const pixel = new Vector3(p.x, p.y, p.z).project(camera);
            expect(Math.max(Math.abs(pixel.x), Math.abs(pixel.y)), setting).toBeLessThan(.86);
            expect(pixel.z, setting).toBeGreaterThan(-1);
          }
        }
      }
    }
  });
  it("pans continuously through a change of direction and holds the framing across a small boot touch", () => {
    const positions = [0, 0, 4, 4, 1, 1].map(x => ({ x, z: 2 }));
    const sample = (time: number) => cameraPan(positions, time);
    const atTurn = sample(3);
    const dt = .001;
    const before = (atTurn.x - sample(3 - dt).x) / dt;
    const after = (sample(3 + dt).x - atTurn.x) / dt;
    expect(after).toBeCloseTo(before, 2);
    expect(sample(0).x).toBeCloseTo(0);
    expect(sample(5).x).toBeCloseTo(1);
    const seat = { x: 0, z: 0 };
    const frame = (x: number) => frameCamera("touchline", { x, z: 2 }, undefined, atTurn, 60, 32, 1.9, -.24, seat);
    expect(frame(atTurn.x + .2).target.x).toBeCloseTo(frame(atTurn.x - .2).target.x);
    expect(frame(18).target.x).toBeGreaterThan(15);
  });
  it("keeps the tracked player's head and boots in frame when the ball goes elsewhere", () => {
    const tracked = { x: 25, z: -17 };
    const ball = { x: -18, z: 11 };
    for (const aspect of [1.45, 1.9, 2.2]) {
      for (const angle of ["touchline", "goalEnd", "wide"] as const) {
        const frame = frameCamera(angle, ball, tracked, ball, 100, 62, aspect);
        const camera = new PerspectiveCamera(frame.fov, aspect, .15, 275);
        camera.position.set(frame.position.x, frame.position.y, frame.position.z);
        camera.lookAt(frame.target.x, frame.target.y, frame.target.z);
        camera.updateMatrixWorld();
        for (const height of [0, 1.9]) {
          const projected = new Vector3(tracked.x, height, tracked.z).project(camera);
          expect(Math.abs(projected.x)).toBeLessThan(.9);
          expect(Math.abs(projected.y)).toBeLessThan(.9);
        }
      }
    }
  });

  it("fits the outside edges of two shirts in a tight square duel shot", () => {
    const aspect = 1;
    const positions = { runner: { x: -1, z: 0 }, marker: { x: 1, z: 0 } };
    const frame = frameGroup({ target: { x: 0, y: 1, z: 0 }, position: { x: 0, y: 3, z: 20 }, near: .2, fov: 5 },
      [{ actors: positions, ball: { x: 0, y: .11, z: 0 } }], ["runner", "marker"], aspect, .11);
    const camera = new PerspectiveCamera(frame.fov, aspect, frame.near, 275);
    camera.position.set(frame.position.x, frame.position.y, frame.position.z);
    camera.lookAt(frame.target.x, frame.target.y, frame.target.z);
    camera.updateMatrixWorld();
    for (const x of [-1.52, 1.52]) for (const y of [0, 1.94]) {
      const corner = new Vector3(x, y, 0).project(camera);
      expect(Math.abs(corner.x)).toBeLessThan(.9);
      expect(Math.abs(corner.y)).toBeLessThan(.9);
    }
  });

  it("uses materially different lenses on an indoor court", () => {
    const focus = { x: 0, z: 0 };
    const view = (angle: LensAngle) => frameCamera(angle, focus, focus, focus, 40, 20, 1.9);
    expect(view("touchline").position.z).toBeGreaterThan(5);
    expect(view("goalEnd").position.x).toBeLessThan(-5);
    expect(view("wide").position.y).toBeGreaterThan(view("touchline").position.y + 1);
    expect(view("wide").fov).toBeGreaterThan(view("touchline").fov);
    expect(view("wide").target).toMatchObject(focus);
  });

  it("keeps the same physical sideline seat as the ball crosses midfield", () => {
    const tripod = { x: -8, z: 2 };
    const first = frameCamera("touchline", tripod, undefined, tripod, 100, 65, 1.9, -.24, tripod);
    const next = frameCamera("touchline", { x: 8, z: 7 }, undefined, { x: 6, z: 7 }, 100, 65, 1.9, -.24, tripod);
    expect(first.position.z).toBeGreaterThan(65 / 2);
    expect(next.position).toEqual(first.position);
    expect(next.target.x).toBeGreaterThan(first.target.x);
  });

  it("keeps a marked player visible when a defender obscures one side of the goal camera", () => {
    const shirts = { tracked: { x: 0, z: 0 }, defender: { x: -1.2, z: .49 } };
    const sample = { actors: shirts, ball: shirts.tracked, ownerId: "tracked" };
    expect(clearSightline("goalEnd", [sample, sample], "tracked", 36, 18, 1.9)).toBeLessThan(0);
  });

  it("clips the near wall when filming play at the edge of a court", () => {
    const focus = { x: -17, z: 8 };
    const camera = frameCamera("goalEnd", focus, focus, focus, 36, 18, 1.9);
    expect(camera.near).toBeGreaterThan(2);
    expect(camera.near).toBeLessThan(Math.abs(camera.position.x - focus.x));
  });

  it("retains the full flight of a high cross above a ground-level camera composition", () => {
    const pitch = { x: 5, z: 2 };
    const ball = { ...pitch, y: 7.1 };
    const aspect = 1.9;
    const base = frameCamera("touchline", pitch, undefined, pitch, 105, 68, aspect);
    const shot = includeBall(base, ball, aspect);
    const camera = new PerspectiveCamera(shot.fov, aspect, shot.near, 275);
    camera.position.set(shot.position.x, shot.position.y, shot.position.z);
    camera.lookAt(shot.target.x, shot.target.y, shot.target.z);
    camera.updateMatrixWorld();
    const projected = new Vector3(ball.x, ball.y + .11, ball.z).project(camera);
    expect(projected.y).toBeLessThan(.9);
    expect(shot.fov).toBeGreaterThan(base.fov);
  });

  it("steps by a single 60 Hz frame after arbitrary seeks and clamps to the marked excerpt", () => {
    expect(adjacentFilmFrame(1.003, -1)).toBe(1);
    expect(adjacentFilmFrame(1.003, 1)).toBe(61 / 60);
    expect(adjacentFilmFrame(adjacentFilmFrame(1, 1), -1)).toBe(1);
    expect(adjacentFilmFrame(2.05, -1, 2.05, 6.05)).toBe(2.05);
    expect(adjacentFilmFrame(6.05, 1, 2.05, 6.05)).toBe(6.05);
  });

  it("plays the same instant over a camera change, at half speed, and after frame throttling", () => {
    const clock = { startedAt: 1000, startSeconds: 3, endSeconds: 8, rate: .5 };
    expect(clockSeconds(clock, 900)).toBe(3);
    expect(clockSeconds(clock, 2500)).toBe(3.75);
    expect(clockSeconds(clock, 12100)).toBe(8);
    expect(clockSeconds({ ...clock, startSeconds: 3.75, startedAt: 2500, rate: 1 }, 2750)).toBe(4);
  });
});
