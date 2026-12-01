import { readFileSync } from "node:fs";
import { beforeAll, expect, it } from "vitest";
import { Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { createTrainingFilm, playEyeTestClip, sampleTouchlineFilm, TOUCHLINE_FAMILIES } from "@/engine/observation/eyeTestPossessions";
import { compileFootballMotions, type FootballMotionLibrary } from "@/components/game/observation/touchline/capturedMotion";
import { createFootballer } from "@/components/game/observation/touchline/footballer";
import { createFilmPoseSampler } from "@/components/game/observation/touchline/filmFootballer";

const kit = { shirt: 0x314338, shorts: 0x222a26, skin: 0xb78062 };
let motions: FootballMotionLibrary;

beforeAll(async () => {
  const bytes = readFileSync("public/models/touchline/footballer-v1.glb");
  const model = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, "");
  motions = compileFootballMotions(model.animations);
});

function pressureWatch(seed: string) {
  const clip = createTrainingFilm(seed, TOUCHLINE_FAMILIES.indexOf("receiveUnderPressure"));
  const film = playEyeTestClip(clip);
  return { clip, film, pose: createFilmPoseSampler(film), pressure: clip.pressureReception! };
}

it("lets both the chasing defender and the receiver fold the trailing leg in a free stride", () => {
  const { film, pose, pressure } = pressureWatch("performance-3");
  for (const id of [pressure.receiverId, pressure.markerId]) {
    const model = createFootballer(kit, motions);
    let recoveryHeight = 0;
    for (let frame = 0; frame < 480; frame++) {
      const time = frame / 60;
      const sample = sampleTouchlineFilm(film, time), actor = sample.actors[id];
      if (actor.pose !== "run" || actor.speed < 3.2 || actor.motion?.contactAt !== undefined) continue;
      pose(model, id, actor, time, sample);
      for (const side of ["L", "R"]) {
        const [hip, knee, ankle] = ["hip", "knee", "ankle"].map(joint =>
          model.root.getObjectByName(joint + side)!.getWorldPosition(new Vector3()));
        const flexion = knee.clone().sub(hip).angleTo(ankle.clone().sub(knee));
        const localAnkle = model.root.worldToLocal(ankle.clone());
        if (flexion > Math.PI * 0.45 && localAnkle.z < model.root.worldToLocal(hip).z - 0.2) {
          recoveryHeight = Math.max(recoveryHeight, ankle.y);
        }
      }
    }
    // Original captured ankle peaks around 45 cm. A synthetic flight path held it below 30.
    expect(recoveryHeight, id).toBeGreaterThan(0.36);
  }
});

it("plants the support boot and drives the striking boot past the hip on either foot", () => {
  const sides = new Set<string>();
  for (const seed of ["brick-lane", "irwell-fixture-450", "performance-0"]) {
    const { clip, film, pose, pressure } = pressureWatch(seed);
    const pass = clip.events.find(e => e.kind === "kick" &&
      (e.actorId === pressure.receiverId || e.actorId === pressure.markerId))!;
    const model = createFootballer(kit, motions);
    const actor = sampleTouchlineFilm(film, pass.at).actors[pass.actorId];
    const leg = actor.foot === "left" ? "L" : "R";
    sides.add(leg);
    const ankle = model.root.getObjectByName("ankle" + leg)!;
    const hip = model.root.getObjectByName("hip" + leg)!;
    const support = model.root.getObjectByName(leg === "L" ? "ankleR" : "ankleL")!;
    const supportingSole = (time: number) => {
      const sample = sampleTouchlineFilm(film, time);
      pose(model, pass.actorId, sample.actors[pass.actorId], time, sample);
      return support.localToWorld(new Vector3(0, -0.075, 0.035));
    };
    const plant = supportingSole(pass.at);
    for (let frame = -3; frame <= 3; frame++) {
      const foot = supportingSole(pass.at + frame / 60);
      expect(foot.y, seed).toBeLessThan(0.05);
      expect(foot.distanceTo(plant), seed).toBeLessThan(0.05);
    }
    let extension = 0;
    for (let frame = 6; frame <= 13; frame++) {
      const time = pass.at + frame / 60;
      const sample = sampleTouchlineFilm(film, time);
      pose(model, pass.actorId, sample.actors[pass.actorId], time, sample);
      const bootForward = model.root.worldToLocal(ankle.getWorldPosition(new Vector3())).z;
      const hipForward = model.root.worldToLocal(hip.getWorldPosition(new Vector3())).z;
      extension = Math.max(extension, bootForward - hipForward);
    }
    expect(extension, seed).toBeGreaterThan(0.25);
  }
  expect([...sides].sort()).toEqual(["L", "R"]);
});

it("settles a presser into a standing guard as his momentum dies", () => {
  const index = TOUCHLINE_FAMILIES.indexOf("keeperDistribution");
  const clip = createTrainingFilm("reverse-leg-keeperDistribution", index);
  const film = playEyeTestClip(clip), pose = createFilmPoseSampler(film);
  const presser = clip.events.find(event => event.kind === "run")!.actorId;
  const model = createFootballer(kit, motions);
  const ankle = model.root.getObjectByName("ankleL")!;
  let previous: Vector3 | undefined;
  for (let frame = 118; frame <= 125; frame++) {
    const time = frame / 60, sample = sampleTouchlineFilm(film, time);
    pose(model, presser, sample.actors[presser], time, sample);
    const position = model.root.worldToLocal(ankle.getWorldPosition(new Vector3()));
    // The old blend moved a near-stationary player's boot 44 cm in one frame.
    if (previous) expect(previous.distanceTo(position)).toBeLessThan(0.09);
    previous = position;
  }
});

