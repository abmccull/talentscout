import { readFileSync } from "node:fs";
import { beforeAll, expect, it, vi } from "vitest";
import { Quaternion, SkinnedMesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { createTrainingFilm, playEyeTestClip, sampleTouchlineFilm, TOUCHLINE_FAMILIES } from "@/engine/observation/eyeTestPossessions";
import { createFootballer, loadFootballerModel } from "@/components/game/observation/touchline/footballer";
import { compileFootballMotions, type FootballMotionLibrary } from "@/components/game/observation/touchline/capturedMotion";
import { createFilmPoseSampler } from "@/components/game/observation/touchline/filmFootballer";
import { planFootballSteps } from "@/components/game/observation/touchline/footballerFootwork";

let library: FootballMotionLibrary;
beforeAll(async () => {
  const bytes = readFileSync("public/models/touchline/footballer-v1.glb");
  const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, "");
  library = compileFootballMotions(gltf.animations);
  const loader = vi.spyOn(GLTFLoader.prototype, "loadAsync").mockResolvedValueOnce(gltf);
  try { await loadFootballerModel(); } finally { loader.mockRestore(); }
});

function closestBoot(model: ReturnType<typeof createFootballer>, joint: string, ball: Vector3) {
  model.root.updateMatrixWorld(true);
  const mesh = model.root.getObjectByName("matchKit") as SkinnedMesh;
  const index = mesh.skeleton.bones.findIndex(bone => bone.name === joint);
  const bindings = mesh.geometry.getAttribute("skinIndex");
  const vertex = new Vector3();
  let closest = Infinity;
  for (let i = 0; i < bindings.count; i++) {
    if (bindings.getX(i) !== index) continue;
    mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld);
    closest = Math.min(closest, vertex.distanceTo(ball));
  }
  return closest;
}

it("puts each captured first touch on the physical ball and preserves the plant through a backward seek", () => {
  const seen = new Set<string>();
  for (let seed = 0; seed < 45; seed++) {
    const clip = createTrainingFilm("performance-" + seed, TOUCHLINE_FAMILIES.indexOf("receiveUnderPressure"));
    const reception = clip.pressureReception!;
    const film = playEyeTestClip(clip);
    const pose = createFilmPoseSampler(film);
    const sample = sampleTouchlineFilm(film, reception.at);
    const body = sample.actors[reception.receiverId];
    const key = reception.outcome + "/" + body.foot;
    if (seen.has(key)) continue;
    seen.add(key);
    const player = createFootballer({ shirt: 0x555555, shorts: 0x202020, skin: 0xbe916c, identity: reception.receiverId }, library);
    const boot = body.foot === "left" ? "ankleL" : "ankleR";
    const support = player.root.getObjectByName(boot === "ankleL" ? "ankleR" : "ankleL")!;
    const place = (time: number) => {
      const at = sampleTouchlineFilm(film, time);
      return pose(player, reception.receiverId, at.actors[reception.receiverId], time, at);
    };
    expect(place(reception.at)).toBe({ turn: "cutTouch", protect: "receive", heavy: "reachingTouch" }[reception.outcome]);
    const ball = new Vector3(sample.ball.x, sample.ball.y, sample.ball.z);
    expect(Math.abs(closestBoot(player, boot, ball) - 0.11), key).toBeLessThan(0.022);
    const before = support.localToWorld(new Vector3(0, -0.075, 0.035));
    expect(before.y, key).toBeLessThan(0.09);
    place(reception.at + 0.93);
    place(reception.at);
    expect(support.localToWorld(new Vector3(0, -0.075, 0.035)).distanceTo(before)).toBeLessThan(0.00001);
  }
  expect(seen.size).toBe(6);
});

it("shows a distinct shoulder check, shield, cut and chase on the game rig", () => {
  const seen = new Set<string>();
  for (let seed = 0; seed < 30 && seen.size < 3; seed++) {
    const clip = createTrainingFilm("performance-" + seed, TOUCHLINE_FAMILIES.indexOf("receiveUnderPressure"));
    const { at, receiverId, outcome, markerId } = clip.pressureReception!;
    if (seen.has(outcome)) continue;
    seen.add(outcome);
    const film = playEyeTestClip(clip);
    const withDuel = createFilmPoseSampler(film);
    const { pressureReception: _, ...previous } = clip;
    void _;
    const withoutDuel = createFilmPoseSampler(playEyeTestClip(previous));
    const player = createFootballer({ shirt: 0x555555, shorts: 0x202020, skin: 0xbe916c }, library);
    function poseDifference(actor: string, offset: number, joint: string) {
      const moment = sampleTouchlineFilm(film, at + offset);
      const bone = player.root.getObjectByName(joint)!;
      withoutDuel(player, actor, moment.actors[actor], at + offset, moment);
      const old = bone.getWorldQuaternion(new Quaternion());
      withDuel(player, actor, moment.actors[actor], at + offset, moment);
      return old.angleTo(bone.getWorldQuaternion(new Quaternion()));
    }
    const look = poseDifference(receiverId, -0.77, "head");
    expect(look).toBeGreaterThan(outcome === "heavy" ? 0.21 : 0.72);
    if (outcome === "protect") {
      expect(Math.max(...["shoulderL","shoulderR"].map(arm => poseDifference(receiverId, 0.34, arm)))).toBeGreaterThan(0.53);
    } else {
      expect(poseDifference(receiverId, 0.52, "chest")).toBeGreaterThan(0.32);
    }
    // Recoveries must retain their independent run/stance rather than slide both feet with the hips.
    const marker = clip.actors.find(actor => actor.id === markerId)!;
    const steps = planFootballSteps(clip.tracks[markerId], clip.duration, marker.shirt, time => sampleTouchlineFilm(film, time).actors[markerId].heading);
    let plants = 0;
    for (let frame = -45; frame <= 90; frame++) {
      const time = at + frame / 60;
      const moment = sampleTouchlineFilm(film, time);
      const body = moment.actors[markerId];
      if (body.speed < 0.6 || (body.motion && body.motion.kind !== "defend")) continue;
      withDuel(player, markerId, body, time, moment);
      const targets = steps(time, body.heading);
      for (const [side, foot] of [["L", targets.left], ["R", targets.right]] as const) {
        if (foot.support < 0.999) continue;
        const sole = player.root.getObjectByName("ankle" + side)!.localToWorld(new Vector3(0, -0.072, 0.035));
        expect(sole.distanceTo(new Vector3(foot.point.x, foot.point.y, foot.point.z))).toBeLessThan(0.09);
        plants++;
      }
    }
    expect(plants).toBeGreaterThan(4);
  }
  expect(seen.size).toBe(3);
});

it.each([
  [0, "markerId", "ankleR", 0.60],
  [3, "receiverId", "ankleL", 1.167],
  [8, "receiverId", "ankleL", -0.30],
  [10, "receiverId", "ankleR", 0.50],
  [15, "markerId", "ankleL", 1.80],
] as const)("keeps the boot continuous between overlapping gestures in recording %s", (seed, role, joint, offset) => {
  const clip = createTrainingFilm("performance-" + seed, TOUCHLINE_FAMILIES.indexOf("receiveUnderPressure"));
  const reception = clip.pressureReception!;
  const film = playEyeTestClip(clip), pose = createFilmPoseSampler(film);
  const actor = reception[role];
  const player = createFootballer({ shirt: 0x555555, shorts: 0x202020, skin: 0xbe916c, identity: actor }, library);
  const boot = player.root.getObjectByName(joint)!;
  let previous: Vector3 | undefined;
  for (let frame = -30; frame <= 30; frame++) {
    const time = reception.at + offset + frame * 0.005;
    const at = sampleTouchlineFilm(film, time);
    pose(player, actor, at.actors[actor], time, at);
    const current = boot.getWorldPosition(new Vector3());
    // The former gesture overlap moved the support ankle up to 18 cm in 5 ms.
    if (previous) expect(current.distanceTo(previous)).toBeLessThan(0.08);
    previous = current;
  }
});
