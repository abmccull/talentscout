import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createBallRoll, createRecordedBallRoll, matchBallRadius } from "@/components/game/observation/touchline/matchBallRoll";
import type { BallSegmentV3 } from "@/engine/observation/touchlineFilmTypes";
import { createMatchBall } from "@/components/game/observation/touchline/matchBall";

describe("touchline ball panels", () => {
  it("keeps every match panel on the same outward-facing surface", () => {
    const { geometry, material } = createMatchBall();
    const positions = geometry.getAttribute("position"), triangles = geometry.getIndex()!;
    for (let i = 0; i < triangles.count; i += 3) {
      const point = (j: number) => new Vector3().fromBufferAttribute(positions, triangles.getX(j));
      const a = point(i), b = point(i + 1), c = point(i + 2);
      expect(b.sub(a).cross(c.sub(a)).dot(a)).toBeGreaterThan(0);
      expect(a.length()).toBeCloseTo(0.11, 6);
    }
    geometry.dispose();
    material.dispose();
  });
  it("rolls by its circumference on turf and on a futsal court", () => {
    for (const radius of [matchBallRadius(false), matchBallRadius(true)]) {
      const frame = (t: number) => ({ ball: { x: 20 + t * radius * 2 * Math.PI, y: 0.11, z: -8 } });
      const roll = createBallRoll(radius, 2, [], frame);
      const out = new Quaternion();
      roll(0.25, frame(0.25), out);
      const top = new Vector3(0, 1, 0).applyQuaternion(out);
      expect(top.x).toBeCloseTo(1);
      expect(top.y).toBeCloseTo(0);
      roll(1, frame(1), out);
      expect(out.angleTo(new Quaternion())).toBeCloseTo(0);
    }
  });

  it("keeps directional changes identical when seeking straight back to a stamped touch", () => {
    const frame = (t: number) => ({ ball: { x: 15 * Math.min(t, 0.37), z: 6 * Math.max(0, t - 0.37), y: 0.11 } });
    const roll = createBallRoll(0.11, 2, [0.37], frame);
    const out = new Quaternion();
    const time = 0.73;
    const expected = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), frame(time).ball.z / 0.11)
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, -1), frame(time).ball.x / 0.11));
    for (const seek of [time, 1.99, 0.05, time]) roll(seek, frame(seek), out);
    expect(out.angleTo(expected)).toBeCloseTo(0);
  });

  it("keeps panels still in a keeper's hands as the keeper runs", () => {
    const frame = (t: number) => ({ ball: { x: 4 * t, z: t, y: 1.3 }, ownerId: "keeper" });
    const roll = createBallRoll(0.11, 2, [], frame);
    const out = new Quaternion();
    roll(1.76, frame(1.76), out);
    expect(out.angleTo(new Quaternion())).toBe(0);
  });

  it("rolls around the diagonal ground axis and composes a new spin at a rebound or catch", () => {
    const diagonal = new Vector3(1, 0, -1).normalize();
    const first: BallSegmentV3 = { event: "kick", start: 0, end: 1, p: [0,.11,0], v: [1,0,1],
      a: [-.5,0,-.5], omega: [1/.11,0,-1/.11], angularAcceleration: [-.5/.11,0,.5/.11] };
    const second: BallSegmentV3 = { event: "wall", start: 1, end: 2, p: [.75,.11,.75], v: [0,1,0],
      a: [0,-9.81,0], omega: [0,2,0] };
    const hold: BallSegmentV3 = { ...second, event: "hold", start: 2, end: 8, omega: [0,0,0], ownerId: "keeper" };
    const roll = createRecordedBallRoll([first, second, hold]);
    const out = new Quaternion();
    const afterRoll = new Quaternion().setFromAxisAngle(diagonal, Math.SQRT2 * .75 / .11);
    const expected = new Quaternion().setFromAxisAngle(new Vector3(0,1,0), 2).multiply(afterRoll);
    for (const seek of [8, 0, 2, .1, 1, 7]) roll(seek, out);
    expect(out.angleTo(expected)).toBeCloseTo(0);
    roll(1, out);
    expect(out.angleTo(afterRoll)).toBeCloseTo(0);
  });
});
