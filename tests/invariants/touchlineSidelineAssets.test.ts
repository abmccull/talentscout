import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AnimationMixer, SkinnedMesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

const path = "public/models/touchline/sideline-v1.glb";

describe("the touchline coat and captured gestures", () => {
  it("binds the credited asset to the digest and samples its named gestures on a standing, clothed character", async () => {
    const bytes = readFileSync(path);
    const provenance = JSON.parse(readFileSync("docs/asset-provenance.json", "utf8"));
    const group = provenance.assetGroups.find((entry: { paths: string[] }) => entry.paths.includes(path));
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(group?.sha256[path]);
    const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), "");
    const mesh = gltf.scene.getObjectByName("SidelineCoat");
    expect(mesh).toBeInstanceOf(SkinnedMesh);
    if (!(mesh instanceof SkinnedMesh)) throw new Error("Missing skinned sideline coat");
    expect(mesh.skeleton.bones).toHaveLength(16);
    expect(mesh.geometry.getAttribute("_zone")).toBeDefined();
    expect(mesh.geometry.index!.count / 3).toBeLessThan(3200);
    expect(bytes.length).toBeLessThan(320 * 1024);
    expect(gltf.animations.map(clip => clip.name).sort()).toEqual(["applaud", "film", "point", "watch"]);
    const mixer = new AnimationMixer(gltf.scene);
    const wrists = ["handL", "handR"].map(name => mesh.skeleton.getBoneByName(name)!);
    for (const clip of gltf.animations) {
      expect(clip.tracks).toHaveLength(17);
      const action = mixer.clipAction(clip).play();
      const positions = Array.from({ length: 17 }, (_, i) => {
        mixer.setTime((i + 0.1) / 18 * clip.duration);
        gltf.scene.updateMatrixWorld(true);
        return wrists.map(hand => hand.getWorldPosition(new Vector3()));
      });
      const heights = positions.flat().map(p => p.y);
      expect(Math.min(...heights)).toBeGreaterThan(0.65);
      expect(Math.max(...heights)).toBeLessThan(2.2);
      const ankles = ["ankleL", "ankleR"].map(name => mesh.skeleton.getBoneByName(name)!.getWorldPosition(new Vector3()).y);
      expect(Math.min(...ankles)).toBeGreaterThan(0.02);
      expect(Math.max(...ankles)).toBeLessThan(0.28);
      if (clip.name === "applaud") {
        const separation = positions.map(([l, r]) => l.distanceTo(r));
        expect(Math.min(...separation)).toBeLessThan(0.24);
        expect(Math.max(...separation) - Math.min(...separation)).toBeGreaterThan(0.10);
      }
      if (clip.name === "film" || clip.name === "point") {
        expect(Math.max(...heights)).toBeGreaterThan(1.14);
      }
      action.stop();
    }
  });
});
