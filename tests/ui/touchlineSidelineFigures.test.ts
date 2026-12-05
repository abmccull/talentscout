import { readFileSync } from "node:fs";
import { PerspectiveCamera, Quaternion, SkinnedMesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it } from "vitest";
import { createTrainingFilm, playEyeTestClip, sampleTouchlineFilm } from "@/engine/observation/eyeTestPossessions";
import { directSideline } from "@/components/game/observation/touchline/sidelineDirection";
import { createSidelineFigures, readSidelineModel } from "@/components/game/observation/touchline/sidelineFigures";

let model: ReturnType<typeof readSidelineModel>;
beforeAll(async () => {
  const file = readFileSync("public/models/touchline/sideline-v1.glb");
  model = readSidelineModel(await new GLTFLoader().parseAsync(Uint8Array.from(file).buffer, ""));
});

describe("the rendered sideline", () => {
  it("recreates the civilian wrist poses after the camera turns away, time advances, and the scout rewinds", () => {
    const clip = createTrainingFilm("sideline-figures", 0);
    const film = playEyeTestClip(clip);
    const actors = directSideline(clip);
    const cast = createSidelineFigures(model, actors);
    expect(cast.roots.length).toBeGreaterThanOrEqual(2);
    const camera = new PerspectiveCamera(72, 1.8, 0.1, 200);
    const canvas = { dataset: {} as DOMStringMap };
    camera.position.set(0, 3, clip.ground.widthM / 2 + 3);
    const face = (north: boolean) => {
      camera.lookAt(0, 1, north ? -clip.ground.widthM / 2 : camera.position.z + 10);
      camera.updateMatrixWorld(true);
    };
    const draw = (seconds: number) => cast.draw(seconds, camera, canvas, sampleTouchlineFilm(film, seconds).ball);
    const wrists = () => cast.roots.flatMap(person => ["handL", "handR"].map(hand =>
      person.getObjectByName(hand)!.getWorldPosition(new Vector3())));
    face(true);
    draw(2.43);
    expect(Number(canvas.dataset.sidelineCount)).toBeGreaterThan(0);
    const first = wrists();
    face(false);
    draw(4);
    expect(canvas.dataset.sidelineCount).toBe("0");
    expect(canvas.dataset.sidelineActions).toBe("");
    face(true);
    draw(6.12);
    expect(wrists().some((p, i) => p.distanceTo(first[i]) > 0.015)).toBe(true);
    draw(2.43);
    wrists().forEach((p, i) => expect(p.distanceTo(first[i])).toBeLessThan(0.00001));
    cast.dispose();
  });

  it("keeps the boots and pelvis supported through a seated witness gesture and backward seek", () => {
    const actor = { ...directSideline(createTrainingFilm("bench", 0))[0], role: "substitute" as const,
      x: 0, y: 0, z: 0, yaw: 0, seatTop: .515, leaning: true, hasPhone: false,
      cue: { gesture: "point" as const, start: 3.2, duration: 1.5, target: [4, 7] as const } };
    const cast = createSidelineFigures(model, [actor]);
    const body = cast.roots[0], camera = new PerspectiveCamera(46, 1.8, .1, 80);
    camera.position.set(1, 1.9, 5); camera.lookAt(0, .95, 0); camera.updateMatrixWorld();
    const draw = (time: number) => cast.draw(time, camera, {dataset: {}}, {x: 3, z: 7});
    const at = (name: string) => body.getObjectByName(name)!.getWorldPosition(new Vector3());
    draw(2);
    const foot = at("ankleL"), hips = at("pelvis"), hand = at("handL");
    expect(hips.y - actor.seatTop).toBeCloseTo(.095 * body.scale.y, 5);
    expect(at("kneeL").z - hips.z).toBeGreaterThan(.28);
    expect(at("ankleL").y).toBeLessThan(.26);
    expect(at("ankleL").y).toBeGreaterThan(.045);
    draw(4);
    expect(at("ankleL").distanceTo(foot)).toBeLessThan(.00001);
    expect(at("handL").distanceTo(hand)).toBeGreaterThan(.10);
    draw(2);
    expect(at("handL").distanceTo(hand)).toBeLessThan(.00001);
    cast.dispose();
  });

  it("sets both seated soles on the front-row floor, forward of the concrete riser", () => {
    const actor = { ...directSideline(createTrainingFilm("seat-clearance", 0))[0],
      x: 0, y: 0, z: .14, yaw: 0, seatTop: .455, riserZ: .41, hasPhone: false };
    const cast = createSidelineFigures(model, [actor]);
    const body = cast.roots[0], camera = new PerspectiveCamera(50, 1.8, .1, 60);
    camera.position.set(0,2,4); camera.lookAt(0,.95,0); camera.updateMatrixWorld();
    cast.draw(2, camera, {dataset:{}}, {x:0,z:5});
    body.updateMatrixWorld(true);
    const mesh = body.getObjectByName("SidelineCoat") as SkinnedMesh;
    const zones = mesh.geometry.getAttribute("_zone"), point = new Vector3();
    const lowest = [Infinity, Infinity];
    for (let i = 0; i < zones.count; i++) {
      if (zones.getX(i) !== 7) continue;
      mesh.localToWorld(mesh.getVertexPosition(i, point));
      expect(point.z).toBeGreaterThan(actor.riserZ);
      const side = point.x < actor.x ? 0 : 1;
      lowest[side] = Math.min(lowest[side], point.y);
    }
    for (const sole of lowest) {
      expect(sole).toBeGreaterThanOrEqual(0);
      expect(sole).toBeLessThan(.015);
    }
    cast.dispose();
  });

  it("leaves all crowd motion diagnostics empty when the optional character model is unavailable", () => {
    const cast = createSidelineFigures(undefined, directSideline(createTrainingFilm("missing-civilian", 0)));
    const canvas = { dataset: {} as DOMStringMap };
    cast.draw(2, new PerspectiveCamera(), canvas, { x: 0, z: 0 });
    expect(cast.roots).toHaveLength(0);
    expect(canvas.dataset).toEqual({ sidelineActions: "", sidelineCount: "0" });
    cast.dispose();
  });

  it("turns to watch a cross with the upper body while the boots keep their footing", () => {
    const clip = createTrainingFilm("sideline-cross", 0);
    const cast = createSidelineFigures(model, directSideline(clip));
    const camera = new PerspectiveCamera(72, 1.8, 0.1, 200);
    camera.position.set(0, 3, clip.ground.widthM / 2 + 3);
    camera.lookAt(0, 1, -clip.ground.widthM / 2);
    camera.updateMatrixWorld(true);
    const canvas = { dataset: {} as DOMStringMap };
    const body = cast.roots[0];
    const ankle = body.getObjectByName("ankleR")!, head = body.getObjectByName("head")!;
    cast.draw(0, camera, canvas, { x: -40, z: 1 });
    const foot = ankle.getWorldPosition(new Vector3()), gaze = head.getWorldQuaternion(new Quaternion());
    cast.draw(0, camera, canvas, { x: 40, z: 1 });
    expect(ankle.getWorldPosition(new Vector3()).distanceTo(foot)).toBeLessThan(0.00001);
    expect(head.getWorldQuaternion(new Quaternion()).angleTo(gaze)).toBeGreaterThan(0.4);
    cast.dispose();
  });

  it("directs the captured pointing arm into the run and keeps the recording phone in the performing hand", () => {
    const clip = createTrainingFilm("sideline-grip-and-point", 0);
    const actors = directSideline(clip);
    const coach = actors.find(person => person.role === "coach")!;
    coach.yaw = 0;
    coach.cue = { gesture: "point", start: 2, duration: 2, target: [coach.x, coach.z + 12] };
    const operator = actors.find(person => person.hasPhone)!;
    operator.cue = { gesture: "film", start: 1, duration: 4 };
    const cast = createSidelineFigures(model, actors);
    const camera = new PerspectiveCamera(70, 2, 0.1, 200);
    camera.position.set(0, 2, clip.ground.widthM / 2);
    camera.lookAt(0, 1, -clip.ground.widthM / 2);
    camera.updateMatrixWorld(true);
    cast.draw(3.14, camera, { dataset: {} }, { x: coach.x, z: coach.z + 12 });
    const pointer = cast.roots.find(p => p.name === coach.id)!;
    const bearing = pointer.getObjectByName("handL")!.getWorldPosition(new Vector3())
      .sub(pointer.getObjectByName("shoulderL")!.getWorldPosition(new Vector3()));
    expect(Math.abs(Math.atan2(bearing.x, bearing.z))).toBeLessThan(0.30);
    const parent = cast.roots.find(p => p.name === operator.id)!;
    const phone = parent.getObjectByName("Sideline phone")!.getWorldPosition(new Vector3());
    const palm = parent.getObjectByName("handL")!.localToWorld(new Vector3(0, -0.073, 0.022));
    expect(phone.distanceTo(palm)).toBeLessThan(0.005);
    cast.dispose();
  });
});
