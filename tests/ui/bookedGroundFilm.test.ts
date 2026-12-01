import { Bone, CircleGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";
import { createBootShadows } from "@/components/game/observation/touchline/bootShadows";
import { createGroundScene } from "@/components/game/observation/touchline/touchlineAssets";
import { listObservationGrounds, resolveGroundBooking } from "@/engine/world/observationGrounds";
import { observationPitchGeometry } from "@/engine/world/observationPitchGeometry";

const booking = { country: "england", setting: "street" as const, seed: 107, season: 1, week: 5 };

describe("booked ground on film", () => {
  it("binds both London and both São Paulo court coats to the saved pitch, including an unlabelled return visit", () => {
    const courts = [
      ...listObservationGrounds({ ...booking, subRegionName: "London" }),
      ...listObservationGrounds({ ...booking, country: "brazil", subRegionName: "São Paulo" }),
    ];
    const centralCoats = courts.map(ground => {
      const revisit = resolveGroundBooking({ ...booking, country: ground.country, pitchId: ground.pitchId, seed: 678, week: 28 });
      expect(revisit.pitchId).toBe(ground.pitchId);
      const scene = createGroundScene(ground, [], undefined, undefined, true);
      const pitch = scene.getObjectByName("Playing surface") as Mesh;
      const colors = pitch.geometry.getAttribute("color"), mid = Math.floor(colors.count / 2);
      // Channel ratios characterise the pigment independently of illuminance.
      return [colors.getX(mid) / colors.getY(mid), colors.getZ(mid) / colors.getY(mid)]
        .map(channel => channel.toFixed(2)).join(",");
    });
    expect(new Set(centralCoats).size).toBe(4);
  });

  it("places the solid hall end wall at the recorded distance and opens the boards only at the goalmouth", () => {
    const hall = resolveGroundBooking({ ...booking, setting: "futsal" });
    const bounds = observationPitchGeometry(hall);
    const shell = createGroundScene(hall, [], undefined, undefined, true).getObjectByName("Indoor hall enclosure") as Mesh;
    const pos = shell.geometry.getAttribute("position");
    const xs = Array.from({ length: pos.count }, (_, index) => pos.getX(index));
    expect(xs.some(x => Math.abs(x - bounds.barrier!.halfLength) < .0001)).toBe(true);
    expect(bounds.barrier!.goalOpening).toBe(false);
    expect(bounds.halfLength + bounds.goalDepth).toBeLessThan(bounds.barrier!.halfLength);
    const cage = resolveGroundBooking({ ...booking, groundId: "ground/england/bow/court" });
    const board = observationPitchGeometry(cage).barrier!;
    expect(board.goalOpening).toBe(true);
    const boxes = createGroundScene(cage, [], undefined, undefined, true).getObjectByName("Scenery box") as InstancedMesh;
    const matrix = new Matrix4();
    const ends: number[] = [];
    for (let i = 0; i < boxes.count; i++) {
      boxes.getMatrixAt(i, matrix);
      const [thickness, height, span, x, z] = [0,5,10,12,14].map(j => matrix.elements[j]);
      if (Math.abs(x - thickness / 2 - board.halfLength) < .0001 && Math.abs(height - board.height) < .0001) {
        ends.push(Math.abs(z) - span / 2);
      }
    }
    expect(ends).toHaveLength(2);
    for (const opening of ends) expect(opening).toBeCloseTo(cage.goalWidthM / 2, 4);
  });

  it("follows each loaded sole independently and drops the lifted boot from the instanced draw", () => {
    const body = new Group();
    const left = new Bone(), right = new Bone();
    left.name = "ankleL"; right.name = "ankleR";
    left.position.set(-.15,.08,0); right.position.set(.2,.08,0);
    body.add(left, right); body.position.set(4,0,-3);
    const shadow = createBootShadows([body], new Mesh(new CircleGeometry(), new MeshBasicMaterial()));
    shadow.begin(); shadow.pose(0); shadow.end();
    expect(shadow.mesh.count).toBe(2);
    right.position.y = .45;
    shadow.begin(); shadow.pose(0); shadow.end();
    expect(shadow.mesh.count).toBe(1);
    const sole = new Matrix4();
    shadow.mesh.getMatrixAt(0, sole);
    expect(sole.elements[12]).toBeCloseTo(3.85);
  });
});
