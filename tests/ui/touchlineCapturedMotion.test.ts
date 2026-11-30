import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { SkinnedMesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  createTrainingFilm,
  playEyeTestClip,
  sampleTouchlineFilm,
  TOUCHLINE_FAMILIES,
} from "@/engine/observation/eyeTestPossessions";
import { strideCycleMetres } from "@/engine/observation/touchlineMotion";
import {
  compileFootballMotions,
  type FootballMotionLibrary,
} from "@/components/game/observation/touchline/capturedMotion";
import { createFootballer } from "@/components/game/observation/touchline/footballer";
import { createFilmPoseSampler } from "@/components/game/observation/touchline/filmFootballer";
import { planFootballSteps } from "@/components/game/observation/touchline/footballerFootwork";
import type { RunTrack } from "@/engine/observation/touchlineFilmTypes";
import { trackPosition } from "@/engine/observation/touchlineMotion";

let library: FootballMotionLibrary;
const kit = { shirt: 0x222222, shorts: 0x343434, skin: 0xce9a74 };
beforeAll(async () => {
  const bytes = readFileSync("public/models/touchline/footballer-v1.glb");
  const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, "");
  library = compileFootballMotions(gltf.animations);
});

// Check the rendered skin at the ball, not the ankle joint (which is behind and above the boot).
function closestSkin(mesh: SkinnedMesh, name: string, ball: Vector3) {
  mesh.parent!.updateMatrixWorld(true);
  const bone = mesh.skeleton.bones.findIndex((b) => b.name === name);
  const skin = mesh.geometry.getAttribute("skinIndex");
  const vertex = new Vector3();
  let distance = Infinity;
  for (let i = 0; i < skin.count; i++) {
    if (skin.getX(i) !== bone) continue;
    mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld);
    distance = Math.min(distance, vertex.distanceTo(ball));
  }
  return distance;
}

describe("captured motion on the match kit", () => {
  it("puts the rendered boot or glove on the recorded ball on both sides, including after scrubbing", () => {
    const sides = new Set<string>(),
      kinds = new Set<string>();
    for (const family of TOUCHLINE_FAMILIES) {
      const record = createTrainingFilm("motion-proof-" + family, TOUCHLINE_FAMILIES.indexOf(family));
      const film = playEyeTestClip(record),
        pose = createFilmPoseSampler(film);
      for (const event of record.events) {
        const at = sampleTouchlineFilm(film, event.at);
        const body = at.actors[event.actorId],
          motion = body.motion;
        if (motion?.contactAt !== event.at || !["pass", "shoot", "receive", "save"].includes(motion.kind))
          continue;
        const player = createFootballer(
          { ...kit, identity: event.actorId, keeper: motion.kind === "save" },
          library,
        );
        const side = body.foot === "right" ? "R" : "L",
          glove = motion.kind === "save";
        const joint = (glove ? "hand" : "ankle") + side;
        const clip = pose(player, event.actorId, body, event.at, at);
        expect(clip).toBe(
          glove ? (at.ball.y < 0.65 ? "catch" : "dive") : motion.kind,
        );
        const ball = new Vector3(at.ball.x, at.ball.y, at.ball.z);
        expect(
          closestSkin(player.root.getObjectByName("matchKit") as SkinnedMesh, joint, ball),
          family + " " + motion.kind + " " + body.foot,
        ).toBeLessThan(0.134);
        const boot = player.root.getObjectByName(joint)!;
        const first = boot.getWorldPosition(new Vector3());
        const later = Math.min(8, event.at + 0.225);
        const next = sampleTouchlineFilm(film, later);
        pose(player, event.actorId, next.actors[event.actorId], later, next);
        const travel = record.ballTravel.find((path) => path.fromId === event.actorId && path.start === event.at);
        if (
          travel &&
          later < travel.end &&
          travel.toId !== event.actorId &&
          Math.hypot(travel.to[0] - travel.from[0], travel.to[1] - travel.from[1]) > 2
        ) {
          expect(
            boot.getWorldPosition(new Vector3()).distanceTo(new Vector3(next.ball.x, next.ball.y, next.ball.z)),
          ).toBeGreaterThan(0.27);
        }
        pose(player, event.actorId, body, event.at, at);
        expect(boot.getWorldPosition(new Vector3()).distanceTo(first)).toBeLessThan(0.000001);
        sides.add(side);
        kinds.add(motion.kind);
      }
    }
    expect([...sides].sort()).toEqual(["L", "R"]);
    expect([...kinds].sort()).toEqual(["pass", "receive", "save", "shoot"]);
  });

  it("keeps both gloves on a goalkeeper's held ball through the walk into distribution", () => {
    const record = createTrainingFilm("keeper-throws-short", TOUCHLINE_FAMILIES.indexOf("keeperDistribution"));
    const film = playEyeTestClip(record),
      pose = createFilmPoseSampler(film);
    const at = sampleTouchlineFilm(film, 1.35),
      keeper = at.ownerId!;
    expect(record.actors.find((actor) => actor.id === keeper)?.position).toBe("GK");
    expect(at.ball.y).toBeGreaterThan(0.65);
    const player = createFootballer({ ...kit, keeper: true }, library);
    pose(player, keeper, at.actors[keeper], 1.35, at);
    const mesh = player.root.getObjectByName("matchKit") as SkinnedMesh;
    const ball = new Vector3(at.ball.x, at.ball.y, at.ball.z);
    for (const hand of ["handL", "handR"]) expect(closestSkin(mesh, hand, ball)).toBeLessThan(0.13);
  });

  it("keeps the same jockeying pose as the defender enters pressing distance", () => {
    const player = createFootballer(kit, library);
    const pose = {
      action: "shield", actionWeight: 1, actionProgress: 0.628,
      speed: 1.63, stride: 1.63 / 4.4, phase: 2.1,
    } as const;
    player.pose(pose);
    const hand = player.root.getObjectByName("handL")!;
    const previous = hand.getWorldPosition(new Vector3());
    player.pose({ ...pose, motion: { kind: "defend", phase: 0.67, weight: 0.0022 } });
    expect(hand.getWorldPosition(new Vector3()).distanceTo(previous)).toBeLessThan(0.01);
  });

  it("settles the distribution elbow when a catch overlaps the throwing windup", () => {
    const player = createFootballer({ ...kit, keeper: true }, library);
    const film = playEyeTestClip(createTrainingFilm("review6", TOUCHLINE_FAMILIES.indexOf("looseBallRecovery")));
    const pose = createFilmPoseSampler(film);
    const time = 6.0514811;
    const before = sampleTouchlineFilm(film, time - 0.001);
    const after = sampleTouchlineFilm(film, time + 0.001);
    const keeper = Object.keys(after.actors).find((id) => after.actors[id].pose === "throw")!;
    pose(player, keeper, before.actors[keeper], time - 0.001, before);
    const wrists = ["handL", "handR"].map((name) => player.root.getObjectByName(name)!);
    const previous = wrists.map((wrist) => wrist.getWorldPosition(new Vector3()));
    pose(player, keeper, after.actors[keeper], time + 0.001, after);
    wrists.forEach((wrist, i) => expect(wrist.getWorldPosition(new Vector3()).distanceTo(previous[i])).toBeLessThan(0.04));
  });

  it("blends limbs continuously when a recorded action starts or ends mid-stride", () => {
    for (const [index, family] of TOUCHLINE_FAMILIES.entries()) {
      const record = createTrainingFilm("review0", index);
      const film = playEyeTestClip(record);
      const pose = createFilmPoseSampler(film);
      const player = createFootballer(kit, library);
      const markers = ["handL", "handR", "ankleL", "ankleR", "head"].map((name) =>
        player.root.getObjectByName(name)!,
      );
      const jumps: { at: number; kind: string; distance: number }[] = [];
      for (const event of record.events)
        for (const boundary of [event.at - event.span / 2, event.at, event.at + event.span / 2]) {
          if (boundary <= 0.001 || boundary >= 7.999) continue;
          const positions = [-0.001, 0.001].map((offset) => {
            const at = sampleTouchlineFilm(film, boundary + offset);
            pose(player, event.actorId, at.actors[event.actorId], boundary + offset, at);
            return markers.map((marker) => marker.getWorldPosition(new Vector3()));
          });
          const distance = Math.max(...positions[0].map((p, i) => p.distanceTo(positions[1][i])));
          if (distance > 0.075) jumps.push({ at: boundary, kind: event.kind, distance });
        }
      expect(jumps, family).toEqual([]);
    }
  });

  it.each([
    ["walk", 1.2],
    ["jog", 3.8],
  ] as const)("keeps the support sole planted during %s", (clip, speed) => {
    const model = createFootballer(kit, library);
    const length = strideCycleMetres(speed),
      stance = library.get(clip)!.support;
    const point = (fraction: number) => {
      const cycle = fraction * stance;
      model.root.position.z = cycle * length;
      expect(
        model.pose({
          action: "run",
          stride: speed / 4.4,
          speed,
          phase: cycle * Math.PI * 2,
        }),
      ).toBe(clip);
      return model.root.getObjectByName("ankleR")!.localToWorld(new Vector3(0, -0.072, 0.035));
    };
    const strike = point(0.2),
      support = point(0.68);
    expect(support.distanceTo(strike)).toBeLessThan(0.045);
    expect(Math.abs(support.y)).toBeLessThan(0.036);
  });

  it("holds a defender's support boot on the same blade of grass while shuffling laterally", () => {
    // The player faces up the pitch while covering a passing lane at two metres per second.
    const track: RunTrack = [[0, 0], [4, 0], [8, 0], [12, 0], [16, 0]];
    const steps = planFootballSteps(track, 8, 7, () => Math.PI / 2);
    const player = createFootballer(kit, library);
    const ankle = player.root.getObjectByName("ankleR")!;
    let strike: Vector3 | undefined;
    let longestSlide = 0, supports = 0;
    for (let frame = 12; frame < 210; frame++) {
      const seconds = frame / 60, step = steps(seconds, Math.PI / 2);
      const [x, z] = trackPosition(track, seconds);
      player.root.position.set(x, 0, z);
      const cycle = step.phase / (2 * Math.PI) % 1;
      player.pose({ action: "shield", speed: 2, stride: 2 / 4.4, travelYaw: Math.PI / 2,
        phase: step.phase, step, motion: { kind: "defend", phase: 1 - Math.abs(2 * cycle - 1), weight: 1 } });
      if (step.right.support < 0.999) { strike = undefined; continue; }
      const sole = ankle.localToWorld(new Vector3(0, -0.072, 0.035));
      if (!strike) { strike = sole; supports++; }
      longestSlide = Math.max(longestSlide, strike.distanceTo(sole));
    }
    expect(supports).toBeGreaterThanOrEqual(3);
    expect(longestSlide).toBeLessThan(0.035);
  });
});
