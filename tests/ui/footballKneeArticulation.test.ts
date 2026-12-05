import { readFileSync } from "node:fs";
import { beforeAll, expect, it } from "vitest";
import { Bone, Quaternion, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { compileFootballMotions, type FootballMotionLibrary } from "@/components/game/observation/touchline/capturedMotion";
import { createContactPlacement } from "@/components/game/observation/touchline/contactPlacement";
import { createFootballer } from "@/components/game/observation/touchline/footballer";
import { planFootballSteps } from "@/components/game/observation/touchline/footballerFootwork";
import { createFilmPoseSampler } from "@/components/game/observation/touchline/filmFootballer";
import { createTrainingFilm, playEyeTestClip, sampleTouchlineFilm, TOUCHLINE_FAMILIES } from "@/engine/observation/eyeTestPossessions";

const kit = { shirt: 0x173328, shorts: 0x222222, skin: 0xbe916c };
let library: FootballMotionLibrary;
beforeAll(async () => {
  const bytes = readFileSync("public/models/touchline/footballer-v1.glb");
  const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, "");
  library = compileFootballMotions(gltf.animations);
});

it("retains a fixed ankle and boot angle when correcting a collapsed kicking knee", () => {
  const { root } = createFootballer(kit, library);
  const bones: Record<string, Bone> = {};
  root.traverse(part => { if (part instanceof Bone) bones[part.name] = part; });
  bones.hipR.rotation.set(0.5, 0.2, 0.06);
  bones.kneeR.rotation.set(-1.3, -0.2, 0.4);
  bones.ankleR.rotation.set(0.7, 0.3, -0.19);
  const ankle = bones.ankleR.getWorldPosition(new Vector3());
  const boot = bones.ankleR.getWorldQuaternion(new Quaternion());
  const bent = bones.kneeR.getWorldPosition(new Vector3());
  createContactPlacement(bones).articulateKnees();
  expect(bones.ankleR.getWorldPosition(new Vector3()).distanceTo(ankle)).toBeLessThan(1e-6);
  expect(bones.ankleR.getWorldQuaternion(new Quaternion()).angleTo(boot)).toBeLessThan(1e-6);
  expect(bones.kneeR.getWorldPosition(new Vector3()).distanceTo(bent)).toBeGreaterThan(0.2);
});

it("keeps a sprinting player's hips in their running lane while the upper body turns across the pass", () => {
  const filmedHeading = (t: number) => Math.PI * Math.min(1.1, 0.5 + t / 8);
  const plan = planFootballSteps([[0, 0], [12, 0], [24, 0], [36, 0], [48, 0]], 8, 3, filmedHeading);
  const keeper = planFootballSteps([[0, 0], [12, 0], [24, 0], [36, 0], [48, 0]], 8, 3, filmedHeading, false);
  const yaw = (radians: number) => Math.atan2(Math.sin(radians), Math.cos(radians));
  // The actor looks from the touchline to behind their shoulder, across the ±π wrap.
  const steps = Array.from({ length: 141 }, (_, i) => plan(i / 30, filmedHeading(i / 30)));
  expect(Math.max(...steps.map(s => Math.abs(yaw(s.hipsHeading))))).toBeLessThan(0.3);
  expect(Math.abs(steps[60].upperBodyTurn)).toBeGreaterThan(0.7);
  for (let i = 1; i < steps.length; i++) {
    expect(Math.abs(steps[i].upperBodyTurn - steps[i - 1].upperBodyTurn)).toBeLessThan(0.14);
  }
  expect(plan(1.7, filmedHeading(1.7))).toEqual(steps[51]);
  expect(yaw(keeper(2, filmedHeading(2)).hipsHeading - filmedHeading(2))).toBeCloseTo(0);
});

it("hinges the knee forward on both legs through running, receiving and striking the ball", () => {
  const observed = new Set<string>();
  let minForward = 1;
  let maxSideBend = 0;
  for (const family of ["receiveUnderPressure", "cutbackFinish"] as const) {
    const seed = family === "cutbackFinish" ? "motion-proof-cutbackFinish" : "rubber2";
    const clip = createTrainingFilm(seed, TOUCHLINE_FAMILIES.indexOf(family));
    const film = playEyeTestClip(clip), pose = createFilmPoseSampler(film);
    for (const actor of clip.actors) {
      const { id } = actor;
      const model = createFootballer({ ...kit, identity: id }, library);
      const pelvis = model.root.getObjectByName("pelvis")!;
      for (let frame = 0; frame < clip.duration * 30; frame++) {
        const time = frame / 30, sample = sampleTouchlineFilm(film, time);
        const state = sample.actors[id], action = state.motion?.kind ?? state.pose;
        if (!["run", "pass", "shoot", "receive"].includes(action)) continue;
        pose(model, id, state, time, sample);
        for (const side of ["L", "R"]) {
          const hip = model.root.getObjectByName("hip" + side)!;
          const knee = model.root.getObjectByName("knee" + side)!;
          const ankle = model.root.getObjectByName("ankle" + side)!;
          const thigh = pelvis.worldToLocal(knee.getWorldPosition(new Vector3()))
            .sub(pelvis.worldToLocal(hip.getWorldPosition(new Vector3())));
          const shin = pelvis.worldToLocal(ankle.getWorldPosition(new Vector3()))
            .sub(pelvis.worldToLocal(knee.getWorldPosition(new Vector3())));
          if (thigh.angleTo(shin) < Math.PI / 9) continue; // A nearly straight leg has no readable knee pole.
          observed.add(action);
          const axis = thigh.clone().add(shin).normalize();
          const bend = thigh.addScaledVector(axis, -thigh.dot(axis)).normalize();
          const forward = new Vector3(0, 0, 1).addScaledVector(axis, -axis.z).normalize();
          minForward = Math.min(minForward, bend.dot(forward));
          const localShin = ankle.position.clone().normalize().applyQuaternion(knee.quaternion);
          maxSideBend = Math.max(maxSideBend, Math.asin(Math.abs(localShin.x)));
        }
      }
    }
  }
  expect([...observed].sort()).toEqual(["pass", "receive", "run", "shoot"]);
  expect(minForward).toBeGreaterThan(0);
  expect(maxSideBend).toBeLessThan(3 * Math.PI / 180);
});
