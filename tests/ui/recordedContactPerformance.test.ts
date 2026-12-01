import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SkinnedMesh, Triangle, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { createFootballer, loadFootballerModel } from "@/components/game/observation/touchline/footballer";
import { contactPerformance } from "@/components/game/observation/touchline/contactPerformance";
import { bootMarkers } from "@/components/game/observation/touchline/bootMarkers";
import { planFootballSteps } from "@/components/game/observation/touchline/footballerFootwork";
import { createFilmPoseSampler } from "@/components/game/observation/touchline/filmFootballer";
import { createRecordedFootballer } from "@/components/game/observation/touchline/touchlineScene";
import { recordPassage } from "@/engine/observation/recordTouchlineFilm";
import { compileContactFilm } from "@/engine/observation/recordContactFilm";
import { createTrainingFilm, playEyeTestClip, sampleTouchlineFilm } from "@/engine/observation/eyeTestPossessions";
import type { RecordedContact, RunTrack } from "@/engine/observation/touchlineFilmTypes";

function skinDistance(mesh: SkinnedMesh, boneName: string, ball: Vector3) {
  const bone = mesh.skeleton.bones.findIndex(b => b.name === boneName);
  const { skinIndex } = mesh.geometry.attributes;
  const index = mesh.geometry.index!.array;
  const triangle = new Triangle(), point = new Vector3();
  let nearest = Infinity;
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2];
    if (skinIndex.getX(a) !== bone || skinIndex.getX(b) !== bone || skinIndex.getX(c) !== bone) continue;
    mesh.getVertexPosition(a, triangle.a).applyMatrix4(mesh.matrixWorld);
    mesh.getVertexPosition(b, triangle.b).applyMatrix4(mesh.matrixWorld);
    mesh.getVertexPosition(c, triangle.c).applyMatrix4(mesh.matrixWorld);
    nearest = Math.min(nearest, triangle.closestPointToPoint(ball, point).distanceTo(ball));
  }
  return nearest;
}

async function loadRig() {
  const bytes = readFileSync("public/models/touchline/footballer-v1.glb");
  const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, "");
  const original = GLTFLoader.prototype.loadAsync;
  try {
    GLTFLoader.prototype.loadAsync = async () => gltf;
    await loadFootballerModel();
  } finally {
    GLTFLoader.prototype.loadAsync = original;
  }
}

describe("physical performance on a V3 recording", () => {
  it.each([
    { revised: false, preparedFootwork: false },
    { revised: true, preparedFootwork: false },
    { revised: true, preparedFootwork: true },
  ])("keeps both feet true through a 5.4 m/s turn (capture $revised, prepared footwork $preparedFootwork)", async ({ revised, preparedFootwork }) => {
    await loadRig();
    for (const frame of ["slight", "intermediate", "filledOut"] as const) {
      for (const foot of ["left", "right"] as const) {
        const side = foot === "left" ? -1 : 1;
        const model = createFootballer({identity: "turning-prospect", bodyFrame: frame, contactFilmKit: true,
          shirt: 0x23454a, shorts: 0x334344, skin: 0xc88b66});
        const record: RecordedContact = {
          actorId: "turning-prospect", foot, supportFoot: side > 0 ? "left" : "right",
          motion: "pass", take: "driven", outcome: "release", surface: "instep",
          plantAt: 2.69, backswingAt: 2.93, at: 3.10, followThroughAt: 3.24, recoveryAt: 3.44,
          heading: 1.32, approachSpeed: 5.4,
        };
        const track: RunTrack = [[0, -16.74], [0, -5.94], [0, 4.86], [0, 15.66], [0, 26.46]];
        const step = planFootballSteps(track, 8, 2, () => Math.PI / 2, true, record.actorId);
        const r = frame === "slight" ? .1 : .11;
        const anchor = {ball: {x: side * .155, y: r, z: .232}, plant: {x: -side * .14, y: .008, z: -.055},
          origin: {x: 0, z: 0}, radius: r, turn: -.25};
        const mesh = model.root.getObjectByName("matchKit") as SkinnedMesh;
        const plant = model.root.getObjectByName(side > 0 ? "ankleL" : "ankleR")!;
        const samples: Vector3[] = [];
        const supportJoint = mesh.skeleton.bones.indexOf(mesh.skeleton.getBoneByName(plant.name)!);
        const attributes = mesh.geometry.attributes;
        const supportVertices = Array.from({ length: attributes.position.count }, (_, i) => i).filter(i =>
          attributes.skinIndex.getX(i) === supportJoint && attributes.skinWeight.getX(i) >= .9 && attributes.position.getY(i) < .16);
        expect(supportVertices.length).toBeGreaterThan(20);
        let recoveryFloor = Infinity;
        const vertex = new Vector3();
        const sample = (t: number) => {
          const plan = step(t, Math.PI / 2), performance = contactPerformance(record, t, -.25, revised, preparedFootwork);
          const phase = t <= record.at ? .5 * (t - record.plantAt) / (record.at - record.plantAt) :
            .5 + .5 * (t - record.at) / (record.recoveryAt - record.at);
          model.root.position.z = (t - record.at) * 5.4;
          model.pose({step: plan, phase: plan.phase, action: "pass", stride: 1, speed: 5.4, side, seconds: t,
            actionProgress: phase, actionWeight: 1, motion: {kind: "pass", phase, weight: 1, contactAt: record.at},
            documented: true, performance, physicalContact: anchor, ballRadius: r, liveBall: anchor.ball});
          model.root.updateMatrixWorld(true);
          return performance;
        };
        for (let i = -60; i < 64; i++) {
          const perf = sample(record.at + i / 240);
          if (perf.load >= .95) samples.push(plant.localToWorld(bootMarkers.sole.clone()));
          if (i > 0 && perf.load < .90) {
            for (const v of supportVertices) {
              recoveryFloor = Math.min(recoveryFloor, mesh.getVertexPosition(v, vertex).applyMatrix4(mesh.matrixWorld).y);
            }
          }
        }
        expect(recoveryFloor).toBeGreaterThan(-.012);
        expect(samples.length).toBeGreaterThan(9);
        const excursion = Math.max(...samples.flatMap(a => samples.map(b => a.distanceTo(b))));
        expect(excursion).toBeLessThan(.02);
        const {x,y,z} = anchor.ball;
        for (const frames of [-3, -2, -1]) {
          sample(record.at + frames / 60);
          const gap = skinDistance(mesh, side < 0 ? "ankleL" : "ankleR", new Vector3(x, y, z)) - r;
          expect(gap).toBeGreaterThan(.01);
        }
        sample(record.at);
        expect(Math.abs(skinDistance(mesh, side < 0 ? "ankleL" : "ankleR", new Vector3(x,y,z)) - r)).toBeLessThan(.02);
      }
    }
  });

  it("records anatomical feet and glove reach using the visible athlete's own forward axis", async () => {
    await loadRig();
    const ground = createTrainingFilm("footedness", 0).ground;
    const sides = new Set<string>();
    for (const foot of ["left", "right"] as const) {
      const raw = recordPassage({sourceId:"receiving-feet", phaseIndex:0, minute:4, ground,
        openingLead:"lead",players:[{playerId:"lead",name:"Lead",position:"CM",playingFoot:foot,
          isFocused:false,focusedPhases:[],focusHistory:[]}]}, 3);
      const clip = compileContactFilm(raw);
      expect(clip.contactFeet?.lead).toBe(foot);
      const contact = clip.contacts.find(c => c.actorId === "lead" && c.motion === "receive")!;
      expect(contact.foot).toBe(foot);
      checkContact(clip, contact);
    }
    for (let seed = 0; seed < 40 && sides.size < 2; seed++) {
      const clip = createTrainingFilm("hand-" + seed, 10, 3);
      const contact = clip.contacts.find(c => c.motion === "save" && c.outcome !== "miss");
      if (!contact || sides.has(contact.foot)) continue;
      checkContact(clip, contact);
      expect(clip.events.find(e => e.actorId === contact.actorId && e.at === contact.at)?.reachSide).toBe(contact.foot);
      sides.add(contact.foot);
    }
    expect([...sides].sort()).toEqual(["left", "right"]);

    function checkContact(clip: ReturnType<typeof compileContactFilm>, contact: RecordedContact) {
      const actor = clip.actors.find(a => a.id === contact.actorId)!;
      const model = createRecordedFootballer(actor, true);
      model.root.updateMatrixWorld(true);
      const mesh = model.root.getObjectByName("matchKit") as SkinnedMesh;
      // Determine handedness from the actual rest-pose hip positions and toe direction,
      // independently of the runtime side mapping, bone suffix spelling and camera.
      const ankle = mesh.skeleton.getBoneByName("ankleR")!;
      const forward = ankle.localToWorld(bootMarkers.toe.clone()).sub(ankle.localToWorld(bootMarkers.heel.clone()));
      const right = forward.cross(new Vector3(0, 1, 0)).normalize();
      const spread = mesh.skeleton.getBoneByName("hipR")!.getWorldPosition(new Vector3())
        .sub(mesh.skeleton.getBoneByName("hipL")!.getWorldPosition(new Vector3()));
      const positiveRight = spread.dot(right) > 0;
      const suffix = (contact.foot === "right") === positiveRight ? "R" : "L";
      const film = playEyeTestClip(clip);
      const moment = sampleTouchlineFilm(film, contact.at);
      createFilmPoseSampler(film)(model, actor.id, moment.actors[actor.id], contact.at, moment);
      model.root.updateMatrixWorld(true);
      const {x,y,z}=moment.ball;
      const distance = skinDistance(mesh, (contact.surface === "glove" ? "hand" : "ankle") + suffix, new Vector3(x,y,z));
      expect(Math.abs(distance - .11)).toBeLessThan(.02);
    }
  });

  it("keeps an athlete's distance-driven step when their shirt number changes", () => {
    const track: RunTrack = [[0, 0], [8, 3], [15, 4], [18, 1], [15, -3]];
    const plan = (shirt: number, id: string) => planFootballSteps(track, 8, shirt, () => 0, true, id)(3.95, 0);
    expect(plan(2, "prospect")).toEqual(plan(9, "prospect"));
    expect(plan(2, "prospect").phase).not.toEqual(plan(2, "second-runner").phase);
  });
});
