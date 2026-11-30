import { describe, expect, it } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";
import { cameraPan, clearSightline, clockSeconds, frameCamera, type LensAngle } from "@/components/game/observation/touchline/filmCamera";

describe("touchline footage", () => {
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

  it("plays the same instant over a camera change, at half speed, and after frame throttling", () => {
    const clock = { startedAt: 1000, startSeconds: 3, endSeconds: 8, rate: .5 };
    expect(clockSeconds(clock, 900)).toBe(3);
    expect(clockSeconds(clock, 2500)).toBe(3.75);
    expect(clockSeconds(clock, 12100)).toBe(8);
    expect(clockSeconds({ ...clock, startSeconds: 3.75, startedAt: 2500, rate: 1 }, 2750)).toBe(4);
  });
});
