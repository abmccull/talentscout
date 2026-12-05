import { describe, expect, it } from "vitest";
import { createTrainingFilm } from "@/engine/observation/eyeTestPossessions";
import {
  applyLooseBallReactions,
  prepareBallPerformance,
  recordBallSegments,
  sampleBallSegments,
  validateBallSegments,
} from "@/engine/observation/ballPhysicsV3";
import { sampleRecordedFilm } from "@/engine/observation/touchlineMotion";
import type { BallJourney, EyeTestClipV2 } from "@/engine/observation/touchlineFilmTypes";
import { observationPitchGeometry } from "@/engine/world/observationPitchGeometry";

const original = createTrainingFilm("physics-fixture", 8);
function shot(
  trajectory: Partial<BallJourney> = {},
  enclosure: EyeTestClipV2["ground"]["enclosure"] = "hall",
): EyeTestClipV2 {
  const shooter = original.actors.find((a) => a.role === "runner")!.id;
  const keeper = original.actors.find((a) => a.position === "GK")!.id;
  return {
    ...original,
    ground: {
      ...original.ground,
      lengthM: 30,
      widthM: 17,
      goalWidthM: 3,
      goalHeightM: 2,
      enclosure,
      indoor: enclosure === "hall",
      ball: "lowBounce",
      surface: "wood",
      boundary: enclosure === "boards" ? "boards" : "touchline",
    },
    events: [
      {
        at: 4.86,
        actorId: shooter,
        kind: "kick",
        description: "strikes the ball.",
        classifications: [],
        span: 0.74,
        capture: "shoot",
      },
      {
        at: 5.091,
        actorId: keeper,
        kind: "dive",
        description: "reaches for the ball.",
        classifications: [],
        span: 0.64,
        capture: "saveAttempt",
      },
    ],
    firstOwner: shooter,
    groundCarries: [],
    ballTravel: [
      {
        start: 4.86,
        end: 5.091,
        fromId: shooter,
        from: [11.342, 0.436],
        to: [14.9, -1.92],
        startHeight: 0.11,
        endHeight: 0.11,
        lift: 0.18,
        drag: 0.17,
        landing: "free",
        ...trajectory,
      },
    ],
  };
}
const norm = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
function saveFilm() {
  for (let seed = 0; seed < 50; seed++) {
    const clip = createTrainingFilm("gloves-" + seed, 10);
    if (clip.events.some((e) => e.kind === "throw") && clip.ballTravel.some((j) => j.landing === "hands")) return clip;
  }
  throw new Error("No caught cross generated");
}

describe("v3 recorded ball trajectory", () => {
  it("takes the Lockhouse miss beyond the post and line and rebounds off the actual face of the end wall", () => {
    const c = shot(),
      segments = recordBallSegments(c),
      field = observationPitchGeometry(c.ground);
    const line = segments.find((s) => s.event === "goalLine")!,
      wall = segments.find((s) => s.event === "wall")!;
    expect(line.start).toBeGreaterThan(c.ballTravel[0].end);
    expect(line.start).toBeLessThan(wall.start);
    expect(line.p[0]).toBeCloseTo(field.halfLength + field.ballRadius, 5);
    expect(wall.p[0]).toBeCloseTo(field.barrier!.halfLength - field.ballRadius, 5);
    expect(segments.some((s) => s.event === "net" || s.event === "post")).toBe(false);
    expect(wall.v[0]).toBeLessThan(0);
    for (const s of segments.slice(1)) {
      const before = sampleBallSegments(segments, s.start - 1e-7)!,
        after = sampleBallSegments(segments, s.start)!;
      expect(norm(before.ball, after.ball)).toBeLessThan(0.0001);
      expect(norm(before.spin, after.spin)).toBeLessThan(0.001);
    }
    expect(norm(sampleBallSegments(segments, 7.8)!.ball, sampleBallSegments(segments, 8)!.ball)).toBeGreaterThan(0.25);
    expect(segments).toEqual(JSON.parse(JSON.stringify(segments)));
  });
  it("distinguishes woodwork, netting, an open miss and a low board from a crossed line", () => {
    function impacts(trajectory: Partial<BallJourney>, enclosure: EyeTestClipV2["ground"]["enclosure"] = "open") {
      return recordBallSegments(shot(trajectory, enclosure)).map((s) => s.event);
    }
    expect(impacts({ from: [10, 1.5], to: [14.9, 1.5], lift: 0 })).toContain("post");
    expect(impacts({ from: [10, 0], to: [14.9, 0], lift: 0 })).toContain("net");
    expect(impacts({ from: [10, 0], to: [14.9, 0], startHeight: 2.02, endHeight: 2.02 })).toContain("crossbar");
    const outside = impacts({ from: [10, 4], to: [14.9, 4], lift: 0 });
    expect(outside).toContain("goalLine");
    expect(outside).not.toContain("wall");
    expect(outside).not.toContain("net");
    const board = impacts({ from: [0, 5], to: [0, 8.4], lift: 0 }, "boards");
    expect(board).toContain("board");
    expect(board).not.toContain("touchline");
  });
  it("credits the glove at catch, leaves a parry or spill loose, and preserves the game's recorded input", () => {
    const source = saveFilm(),
      snapshot = JSON.stringify(source);
    const catchFilm = prepareBallPerformance(source, "catch"),
      catchFlight = recordBallSegments(catchFilm);
    const caught = catchFilm.ballTravel.find((j) => j.landing === "hands")!;
    expect(sampleBallSegments(catchFlight, caught.end - 0.00001)?.ownerId).toBeUndefined();
    expect(sampleBallSegments(catchFlight, caught.end)?.ownerId).toBe(caught.toId);
    const disk = JSON.parse(JSON.stringify(catchFlight));
    expect(validateBallSegments(disk, new Set(source.actors.map((a) => a.id)))).toBe(true);
    for (const time of [caught.end + 0.35, caught.end - 0.5, 7.99, caught.end, 0, 3.11]) {
      expect(sampleBallSegments(disk, time)).toEqual(sampleBallSegments(catchFlight, time));
    }
    for (const outcome of ["parry", "miss", "drop"] as const) {
      const c = prepareBallPerformance(source, outcome),
        segments = recordBallSegments(c);
      expect(validateBallSegments(segments)).toBe(true);
      expect(sampleBallSegments(segments, caught.end)?.ownerId).toBeUndefined();
      const before = sampleBallSegments(segments, caught.end - 0.08)!;
      expect(before.ball.x).toBeCloseTo(sampleBallSegments(catchFlight, caught.end - 0.08)!.ball.x, 4);
      expect(before.ball.y).toBeCloseTo(sampleBallSegments(catchFlight, caught.end - 0.08)!.ball.y, 4);
      expect(segments.some((s) => s.event === "parry")).toBe(outcome !== "miss");
    }
    expect(JSON.stringify(source)).toBe(snapshot);
    const thrown = catchFlight.find((s) => s.event === "throw")!;
    expect(thrown.a[1]).toBe(-9.81);
    expect(thrown.end - thrown.start).toBeGreaterThan(0.35);
  });
  it("preserves player tracks before contact and turns the defender toward a loose rebound", () => {
    const c = shot(),
      segments = recordBallSegments(c);
    const before = sampleRecordedFilm(c, 4.86);
    const earlier = structuredClone(before);
    applyLooseBallReactions(c, segments, 4.86, before);
    expect(before).toEqual(earlier);
    const t = 7.2,
      after = sampleRecordedFilm(c, t),
      plain = structuredClone(after);
    after.ball = sampleBallSegments(segments, t)!.ball;
    applyLooseBallReactions(c, segments, t, after);
    expect(
      Object.keys(after.actors).filter(
        (id) => Math.hypot(after.actors[id].x - plain.actors[id].x, after.actors[id].z - plain.actors[id].z) > 0.05,
      ),
    ).toHaveLength(3);
  });
  it("rejects malformed segments and keeps every action family finite across seeks", () => {
    for (let family = 0; family < 12; family++) {
      for (let seed = 0; seed < 4; seed++) {
        const raw = createTrainingFilm("family-suite-" + seed, family),
          recording = prepareBallPerformance(raw);
        const segments = recordBallSegments(recording);
        expect(validateBallSegments(segments, new Set(recording.actors.map((a) => a.id))), raw.id).toBe(true);
        for (let t = 8; t >= 0; t -= 0.05) {
          const sample = sampleBallSegments(segments, t);
          if (sample) {
            expect(sample.ball.y, raw.id).toBeGreaterThanOrEqual(
              observationPitchGeometry(raw.ground).ballRadius - 0.0001,
            );
            expect(Number.isFinite(sample.spin.x)).toBe(true);
          }
        }
        expect(validateBallSegments([{ ...segments[0], v: [Infinity, 0, 0] }])).toBe(false);
      }
    }
  });
});
