import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { InstancedMesh, MeshBasicMaterial } from "three";
import { framePossession } from "@/components/game/observation/touchline/filmCamera";
import { createGroundScene } from "@/components/game/observation/touchline/touchlineAssets";
import { makeSurfaceTile } from "@/components/game/observation/touchline/surfaceFinish";
import { groundRandom } from "@/components/game/observation/touchline/groundScenery";
import { resolveGroundBooking } from "@/engine/world/observationGrounds";

describe("touchline photography and framing", () => {
  it("binds the shipped turf and all three light conditions to their provenance records", () => {
    const manifest = JSON.parse(readFileSync("docs/asset-provenance.json","utf8")) as {
      assetGroups: { sha256?: Record<string,string> }[];
    };
    const paths = ["public/images/backgrounds/touchline-grass.webp","public/images/backgrounds/touchline-broadleaf.webp",
      ...["daylight","overcast","dusk"].map(sky => "public/models/touchline/skies/" + sky + ".webp")];
    for (const path of paths) {
      const declared = manifest.assetGroups.flatMap(group => group.sha256?.[path] ?? []);
      const bytes = readFileSync(path);
      expect(bytes.subarray(8,12).toString()).toBe("WEBP");
      expect(declared).toEqual([createHash("sha256").update(bytes).digest("hex")]);
    }
  });

  it("keeps the photographed tile at its known ground scale and the indoor court independent", () => {
    const booked = resolveGroundBooking({ country: "england", seed: 55, season: 1, week: 10, setting: "park" });
    const photo = {} as HTMLImageElement;
    const grass = makeSurfaceTile({ ...booked, surface: "grass" }, groundRandom("turf"), photo);
    const wood = makeSurfaceTile({ ...booked, surface: "wood" }, groundRandom("hall"), photo);
    expect(grass.image).toBe(photo);
    expect(grass.repeat.x).toBeCloseTo((booked.lengthM + 4) / 2.51);
    expect(wood.image).not.toBe(photo);
    expect(wood.repeat.x).toBeCloseTo((booked.lengthM + 4) / 1.5);
    grass.dispose();
    wood.dispose();
  });

  it("shares one canopy texture and uses two triangles per tree from every camera seat", () => {
    const park = resolveGroundBooking({country: "england", setting: "park", seed: 91, season: 1, week: 9});
    const scene = createGroundScene(park, [], undefined, {} as HTMLImageElement);
    const trees = scene.getObjectByName("Scenery treeView") as InstancedMesh;
    const hedges = scene.getObjectByName("Scenery hedgeView") as InstancedMesh;
    expect(trees.count).toBeGreaterThan(5);
    expect(trees.geometry.index!.count).toBe(6);
    expect((trees.material as MeshBasicMaterial).map).toBe((hedges.material as MeshBasicMaterial).map);
    expect(scene.children.length).toBeLessThan(16);
  });

  it("gives nearby support and pressure room in the shot while ignoring the distant keeper", () => {
    const sides = new Map([["carrier","home"],["defender","away"],["outlet","home"],["keeper","away"]]);
    const actors = { carrier: {x: 0, z: 0}, defender: {x: 2, z: 2}, outlet: {x: 5, z: -2}, keeper: {x: -40, z: 5} };
    const sample = { ball: actors.carrier, ownerId: "carrier", actors };
    const centre = framePossession(sample,sides);
    expect(centre.x).toBeGreaterThan(1);
    expect(centre.x).toBeLessThan(2);
    expect(Math.abs(centre.z)).toBeLessThan(.15);
    expect(framePossession({ ...sample,actors: {carrier: actors.carrier,keeper: actors.keeper} },sides)).toEqual(sample.ball);
  });
});
