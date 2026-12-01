import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { SkinnedMesh, Triangle, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { createTrainingFilm, playEyeTestClip, sampleTouchlineFilm, TOUCHLINE_FAMILIES } from "@/engine/observation/eyeTestPossessions";
import { loadFootballerModel } from "@/components/game/observation/touchline/footballer";
import { createFilmPoseSampler } from "@/components/game/observation/touchline/filmFootballer";
import { createRecordedFootballer } from "@/components/game/observation/touchline/touchlineScene";

it("redirects on the fitted brow with a compact airborne stance and a clean exit on either side", async () => {
  const bytes = readFileSync("public/models/touchline/footballer-v1.glb");
  const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, "");
  const loader = vi.spyOn(GLTFLoader.prototype, "loadAsync").mockResolvedValueOnce(gltf);
  try { await loadFootballerModel(); } finally { loader.mockRestore(); }
  const zones = (gltf.scene.getObjectByName("TouchlineKit") as SkinnedMesh).geometry.getAttribute("_zone");
  const sides = new Set<string>();
  for (let seed = 0; seed < 24 && sides.size < 2; seed++) {
    const clip = createTrainingFilm("heading-technique-" + seed, TOUCHLINE_FAMILIES.indexOf("aerialDuel"), 3);
    const contact = clip.contacts.find(c => c.motion === "header");
    if (!contact?.header || sides.has(contact.header.side)) continue;
    sides.add(contact.header.side);
    const film = playEyeTestClip(clip), pose = createFilmPoseSampler(film);
    const model = createRecordedFootballer(clip.actors.find(a => a.id === contact.actorId)!, true);
    const mesh = model.root.getObjectByName("matchKit") as SkinnedMesh;
    const head = mesh.skeleton.getBoneByName("head")!, bone = mesh.skeleton.bones.indexOf(head);
    const joints = mesh.geometry.getAttribute("skinIndex"), indices = mesh.geometry.index!;
    const skin = [];
    for (let i = 0; i < indices.count; i += 3) {
      const ids = [indices.getX(i), indices.getX(i+1), indices.getX(i+2)];
      if (ids.every(k => k < zones.count && zones.getX(k) === 2 && joints.getX(k) === bone)) skin.push(ids);
    }
    const triangle = new Triangle(), closest = new Vector3(), nearest = new Vector3();
    for (const offset of [-1/60, 0, 1/60, 2/60, 0]) {
      const t = contact.at + offset, sample = sampleTouchlineFilm(film, t);
      pose(model, contact.actorId, sample.actors[contact.actorId], t, sample);
      model.root.updateMatrixWorld(true);
      const ball = new Vector3(sample.ball.x, sample.ball.y, sample.ball.z);
      let distance = Infinity;
      for (const [a,b,c] of skin) {
        mesh.getVertexPosition(a,triangle.a).applyMatrix4(mesh.matrixWorld);
        mesh.getVertexPosition(b,triangle.b).applyMatrix4(mesh.matrixWorld);
        mesh.getVertexPosition(c,triangle.c).applyMatrix4(mesh.matrixWorld);
        const d = triangle.closestPointToPoint(ball,closest).distanceTo(ball);
        if (d < distance) { distance = d; nearest.copy(closest); }
      }
      const gap = distance - (clip.ground.ball === "lowBounce" ? .10 : .11);
      if (offset) { expect(gap).toBeGreaterThan(.005); continue; }
      expect(Math.abs(gap)).toBeLessThan(.01);
      const brow = head.worldToLocal(nearest);
      expect(brow.y).toBeGreaterThan(.11);
      expect(brow.y).toBeLessThan(.18);
      expect(Math.abs(brow.x)).toBeLessThan(.055);
      // Chest yaw can turn the balancing arm toward the camera. Compare
      // fore-aft separation in the parent's frame for either stance.
      const depth = (name: string, reference: string) => {
        const joint = model.root.getObjectByName(name)!;
        return model.root.getObjectByName(reference)!.worldToLocal(joint.getWorldPosition(new Vector3())).z;
      };
      expect(Math.abs(depth("handL", "chest") - depth("handR", "chest"))).toBeGreaterThan(.15);
      expect(Math.abs(depth("ankleL", "pelvis") - depth("ankleR", "pelvis"))).toBeLessThan(.30);
    }
  }
  expect([...sides].sort()).toEqual(["left","right"]);
});
