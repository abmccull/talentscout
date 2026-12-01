import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { GROUND_LAYOUTS } from "@/engine/world/observationGroundLayouts";
import { resolveGroundBooking, type GroundSetting, type GroundSnapshot } from "@/engine/world/observationGrounds";
import {
  createFootballer,
  createGroundScene,
  createMatchBall,
} from "@/components/game/observation/touchline/touchlineAssets";
import { footballerBuffers, matchJoints as joints } from "@/components/game/observation/touchline/footballerMesh.mjs";

const path = "public/models/touchline/footballer-v1.glb";
const figurePal = { shirt: 0x265041, shorts: 0x1b3131, skin: 0xa67862, identity: "prospect-a" };
function liveSignature(venue: GroundSnapshot) {
  const scenery = createGroundScene(venue),
    drawCalls = scenery.children.length;
  const hash = createHash("sha256");
  scenery.traverse((item) => {
    const mesh = item as T.Mesh;
    if (mesh.geometry) {
      for (const attr of ["position", "color"]) {
        const arr = mesh.geometry.getAttribute(attr)?.array;
        if (arr) hash.update(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength));
      }
      if (mesh instanceof T.InstancedMesh) {
        hash.update(new Uint8Array(mesh.instanceMatrix.array.buffer));
        if (mesh.instanceColor) hash.update(new Uint8Array(mesh.instanceColor.array.buffer));
        mesh.dispose();
      }
      mesh.geometry.dispose();
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if ("map" in m) (m.map as T.Texture | null)?.dispose();
        m.dispose();
      }
    }
  });
  return { drawCalls, signature: hash.digest("hex") };
}

describe("offline observation art", () => {
  it("loads the shipped skin in Three and matches the deterministic source mesh and rights digest", async () => {
    const bytes = readFileSync(path);
    const manifest = JSON.parse(readFileSync("docs/asset-provenance.json", "utf8"));
    const record = manifest.assetGroups.find((g: { id: string }) => g.id === "touchline-original-3d");
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(record.sha256[path]);
    const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, "");
    const body = gltf.scene.getObjectByName("TouchlineKit") as T.SkinnedMesh;
    expect(body.skeleton.bones.map((b) => b.name)).toEqual(joints.map((j) => j[0]));
    const fitted = JSON.parse(gunzipSync(readFileSync("scripts/art/touchline-athlete-surfaces.json.gz")).toString());
    const source = footballerBuffers(undefined, fitted);
    expect(body.geometry.index?.count).toBe(source.indices.length);
    expect(source.indices.length / 3).toBeLessThan(10_000);
    expect(footballerBuffers().indices.length).toBeLessThan(source.indices.length);
    expect(Array.from(body.geometry.getAttribute("position").array)).toEqual(
      Array.from(source.positions),
    );
    expect(body.geometry.getAttribute("_zone").count).toBe(body.geometry.getAttribute("position").count);
    const tones = body.geometry.getAttribute("_tone");
    expect(tones.count).toBe(source.tones.length);
    expect(tones.getX(source.tones.indexOf(Math.min(...source.tones)))).toBeLessThan(.75);
    // The single jersey surface has a soft armhole on both sides and follows the pelvis at its hem.
    const kit = new Set([0, 6, 10]);
    const chest = joints.findIndex(([name]) => name === "chest");
    const shoulder = joints.findIndex(([name]) => name === "shoulderR");
    const shoulderSeam = source.zones.some((zone, i) => kit.has(zone) &&
      source.joints[i*4] === shoulder && source.joints[i*4+1] === chest && source.weights[i*4+1] > .1);
    expect(shoulderSeam).toBe(true);
    body.geometry.computeBoundingBox();
    expect(body.geometry.boundingBox!.max.y).toBeGreaterThan(1.7);
    expect(body.geometry.boundingBox!.max.y).toBeLessThan(1.9);
    expect(gltf.animations[0].tracks[0].name).toContain("head");
  });
  it("plays measured boot and keeper contacts and closes both in-place gait loops", async () => {
    const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(readFileSync(path)).buffer, "");
    const mixer = new T.AnimationMixer(gltf.scene);
    const expectedTracks = ["pelvis.position", ...joints.map(([joint]) => `${joint}.quaternion`)].sort();
    const contacts = [
      ["pass", "ankleR", 31 / 60, 0.07, 0.16],
      ["shoot", "ankleL", 37 / 60, 0.07, 0.18],
      ["dribble", "ankleR", 20 / 60, 0.07, 0.16],
      ["defend", "ankleR", 27 / 60, 0.08, 0.18],
      ["dive", "handL", 28 / 60, 1.55, 1.85],
      ["catch", "handR", 43 / 60, 0.25, 0.50],
    ] as const;
    for (const [name, joint, seconds, minHeight, maxHeight] of contacts) {
      const clip = T.AnimationClip.findByName(gltf.animations, name);
      if (!clip) throw new Error(`Missing packaged motion: ${name}`);
      expect(clip.tracks.map((track) => track.name).sort()).toEqual(expectedTracks);
      mixer.clipAction(clip).play();
      mixer.setTime(seconds);
      const bone = gltf.scene.getObjectByName(joint)!;
      const contact = bone.getWorldPosition(new T.Vector3());
      expect(contact.y).toBeGreaterThan(minHeight);
      expect(contact.y).toBeLessThan(maxHeight);
      mixer.setTime(Math.max(0, seconds - 0.2));
      expect(contact.distanceTo(bone.getWorldPosition(new T.Vector3()))).toBeGreaterThan(0.07);
      mixer.stopAllAction();
    }
    for (const name of ["jog", "walk"]) {
      const clip = T.AnimationClip.findByName(gltf.animations, name);
      if (!clip) throw new Error(`Missing packaged gait: ${name}`);
      expect(clip.tracks.map((track) => track.name).sort()).toEqual(expectedTracks);
      for (const track of clip.tracks) {
        const size = track.getValueSize();
        const first = track.values.slice(0, size);
        const last = track.values.slice(-size);
        expect(Array.from(last)).toEqual(Array.from(first));
      }
    }
  });
  it("keeps a rounded kneecap through captured sprints, kicks and their in-game correction", async () => {
    const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(readFileSync(path)).buffer, "");
    const mesh = gltf.scene.getObjectByName("TouchlineKit") as T.SkinnedMesh;
    const positions = mesh.geometry.getAttribute("position"), zones = mesh.geometry.getAttribute("_zone");
    const mixer = new T.AnimationMixer(gltf.scene);
    for (const side of ["L", "R"]) {
      const [, , x, y, z] = joints.find(([name]) => name === "knee" + side)!;
      const pivot = new T.Vector3(x, y, z);
      const knee = gltf.scene.getObjectByName("knee" + side)!;
      // The front face of the actual skinned patella, clear of the shorts and sock.
      const crest = Array.from({ length: positions.count }, (_, i) => i).filter(i =>
        zones.getX(i) === 2 && Math.abs(positions.getX(i)-pivot.x) < .028 &&
        Math.abs(positions.getY(i)-pivot.y) < .015 && positions.getZ(i)-pivot.z > .034);
      expect(crest.length).toBeGreaterThan(1);
      for (const name of ["jog", "pass", "shoot"]) {
        const clip = T.AnimationClip.findByName(gltf.animations, name);
        if (!clip) throw new Error(`Missing kneecap validation clip: ${name}`);
        mixer.clipAction(clip).play();
        for (let frame = 0; frame <= 60; frame++) {
          mixer.setTime(clip.duration * frame / 61);
          gltf.scene.updateMatrixWorld(true);
          const centre = knee.getWorldPosition(new T.Vector3());
          const radiusRatios = crest.map(i => {
            const vertex = new T.Vector3().fromBufferAttribute(positions, i);
            const rest = vertex.distanceTo(pivot);
            return mesh.localToWorld(mesh.applyBoneTransform(i, vertex)).distanceTo(centre) / rest;
          });
          expect(Math.max(...radiusRatios)).toBeGreaterThan(.95);
        }
        mixer.stopAllAction();
      }
    }
    const athlete = createFootballer(figurePal);
    athlete.pose({ phase: 1.4, stride: .6, action: "shoot", actionProgress: .72 });
    for (const side of ["L", "R"]) {
      const knee = athlete.root.getObjectByName("knee" + side)!.quaternion;
      const cap = athlete.root.getObjectByName("patella" + side)!.quaternion;
      expect(cap.angleTo(new T.Quaternion().slerp(knee, .5))).toBeLessThan(.000001);
    }
  });
  it("articulates ankle, shoulder and head independently with a repeatable planted posture", () => {
    const { root, pose } = createFootballer(figurePal),
      ankle = root.getObjectByName("ankleR")!,
      hand = root.getObjectByName("handR")!;
    const read = (object: T.Object3D) => object.getWorldPosition(new T.Vector3());
    const start = read(ankle),
      startHand = read(hand);
    pose({ phase: 1.7, stride: 0.05, action: "shoot", actionProgress: 0.64, side: 1 });
    expect(read(ankle).distanceTo(start)).toBeGreaterThan(0.22);
    pose({ phase: 1.7, stride: 0.05, action: "throw", actionProgress: 0.64, side: 1 });
    expect(read(hand).distanceTo(startHand)).toBeGreaterThan(0.22);
    pose({ phase: 0, stride: 0 });
    expect(read(ankle).distanceTo(start)).toBeLessThan(0.00001);
    pose({ phase: 0, stride: 0, look: 0.6 });
    expect(root.getObjectByName("head")!.rotation.y).toBeGreaterThan(0.4);
    expect(read(ankle).distanceTo(start)).toBeLessThan(0.00001);
    for (const turn of [-0.72, 0, 0.72]) {
      pose({ phase: 0.5, stride: 0, action: "scan", actionProgress: 0.5, look: turn });
      expect(root.getObjectByName("head")!.rotation.y).toBeCloseTo(turn);
    }
    const other = createFootballer({ ...figurePal, identity: "prospect-b" });
    expect(other.root.getObjectByName("matchKit")!.scale.toArray()).not.toEqual(
      root.getObjectByName("matchKit")!.scale.toArray(),
    );
  });
  it("builds materially different geometry for every pitch layout within a bounded draw-call budget", () => {
    const layouts = new Set<string>();
    for (const [category, pitches] of Object.entries(GROUND_LAYOUTS)) {
      const setting = (
        category === "festival" ? "tournament" : category === "stadium" ? "academy" : category
      ) as GroundSetting;
      const base = resolveGroundBooking({
        setting,
        country: "england",
        subRegionName: "London",
        seed: 12,
        season: 1,
        week: 12,
      });
      for (const pitch of pitches) {
        // Deliberately reuse identical IDs and conditions to isolate authored geometric differences.
        const { signature, drawCalls } = liveSignature({ ...base, ...pitch, layout: pitch.id });
        expect(drawCalls).toBeLessThan(16);
        expect(layouts.has(signature)).toBe(false);
        layouts.add(signature);
      }
    }
    expect(layouts.size).toBe(Object.values(GROUND_LAYOUTS).flat().length);
    expect(layouts.size).toBeGreaterThanOrEqual(21);
  }, 30000);
  it("reconstructs a saved ground identically and uses separate locations and ball dimensions", () => {
    const input = {
      setting: "street" as const,
      country: "england",
      subRegionName: "London",
      season: 3,
      week: 12,
      seed: 515,
    };
    const ground = resolveGroundBooking(input);
    expect(liveSignature(JSON.parse(JSON.stringify(ground)))).toEqual(liveSignature(ground));
    const brasil = resolveGroundBooking({ ...input, subRegionName: "São Paulo", country: "brazil" });
    expect(liveSignature(brasil).signature).not.toEqual(liveSignature(ground).signature);
    expect(new T.Box3().setFromObject(createMatchBall(true)).getSize(new T.Vector3()).x).toBeLessThan(
      new T.Box3().setFromObject(createMatchBall()).getSize(new T.Vector3()).x,
    );
  });
});
