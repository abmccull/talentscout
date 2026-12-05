import { describe, expect, it, vi } from "vitest";
import { Raycaster, Vector3 } from "three";
import { listObservationGrounds } from "@/engine/world/observationGrounds";
import type { GroundSetting, GroundSnapshot } from "@/engine/world/observationGroundTypes";
import { recordEyeTestFilm } from "@/engine/observation/eyeTestPossessions";
import { createSession } from "@/engine/observation/session";
import { createRNG } from "@/engine/rng";
import { directSideline } from "@/components/game/observation/touchline/sidelineDirection";
import { GroundScenery, groundRandom } from "@/components/game/observation/touchline/groundScenery";
import { dressBookedTouchline } from "@/components/game/observation/touchline/bookedTouchline";
import { pitchsideFacilities } from "@/components/game/observation/touchline/pitchsideFacilities";
import { dressVenue } from "@/components/game/observation/touchline/venueDressing";
import { isFerryCommunityField, isIsarbogenBowl, isTimberStand } from "@/components/game/observation/touchline/sidelinePlaces";

const settings: GroundSetting[] = ["training", "academy", "tournament", "grassroots", "park", "street", "futsal"];
const publicRoles = new Set(["supporter", "onlooker", "parent"]);

function bookablePitches(setting: GroundSetting) {
  const pitches = ["england", "brazil", "germany"].flatMap(country =>
    listObservationGrounds({ setting, country, seed: "calendar-cast", season: 2, week: 8, day: 2 }));
  const byLayout = new Map<string, GroundSnapshot>();
  for (const pitch of pitches) {
    if (!isFerryCommunityField(pitch) && !isIsarbogenBowl(pitch)) byLayout.set(pitch.layout + (isTimberStand(pitch) ? "/timber" : ""), pitch);
  }
  return [...byLayout.values()];
}

const session = createSession({
  activityType: "schoolMatch", specialization: "youth", seed: "calendar-cast", week: 8, season: 2,
  playerPool: [{ playerId: "known", position: "CM", name: "J. Green" }],
}, createRNG("calendar-cast"));

describe("facility-bound ordinary career sidelines", () => {
  it.each(settings)("keeps the cast of a booked %s visit and assigns only real supports", setting => {
    const pitches = bookablePitches(setting);
    expect(pitches.length).toBeGreaterThanOrEqual(2);
    let changed = 0;
    for (const ground of pitches) {
      const film = recordEyeTestFilm(session, ground, undefined, [], undefined, 3).recordedFilm![0];
      expect(film).toMatchObject({ v: 3, sidelineRevision: 1, ground });
      const archive = { ...film, sidelineRevision: undefined };
      const legacy = directSideline(archive);
      const cast = directSideline(film);
      expect(cast.map(p => [p.id, p.role, p.cue])).toEqual(legacy.map(p => [p.id, p.role, p.cue]));
      expect(directSideline(JSON.parse(JSON.stringify(film)))).toEqual(cast);
      expect(recordEyeTestFilm(session, ground, undefined, [archive], undefined, 3).recordedFilm![0].sidelineRevision).toBeUndefined();
      expect(cast.filter(p => publicRoles.has(p.role))).toHaveLength(Math.min(ground.crowd, legacy.filter(p => publicRoles.has(p.role)).length));
      expect(directSideline({ ...film, ground: { ...ground, crowd: 0 } }).every(p => !publicRoles.has(p.role))).toBe(true);
      if (JSON.stringify(legacy) !== JSON.stringify(cast)) changed++;
      const seated = cast.filter(p => p.seatTop !== undefined);
      if (!seated.length) continue;
      // Downward ray from the pelvis must meet a real rendered bench or terrace chair.
      const scene = new GroundScenery();
      dressVenue(scene, { ...ground, crowd: 0 }, groundRandom(ground.pitchId), [], true, true, true);
      dressBookedTouchline(scene, ground);
      pitchsideFacilities(scene, ground);
      const mesh = scene.finish().getObjectByName("Scenery box")!;
      mesh.updateMatrixWorld(true);
      for (const actor of seated) {
        const y = actor.seatTop!;
        const ray = new Raycaster(new Vector3(actor.x, y + .02, actor.z), new Vector3(0, -1, 0), 0, .04);
        const top = ray.intersectObject(mesh)[0]?.point.y;
        expect(top, ground.pitchId + " " + actor.role).toBeDefined();
        expect(top!).toBeCloseTo(y, 4);
        const above = new Raycaster(new Vector3(actor.x, y + .89, actor.z), new Vector3(0, -1, 0), 0, .84);
        expect(above.intersectObject(mesh), ground.pitchId + " occupied seat").toHaveLength(0);
        expect(cast.every(other => other.id === actor.id || Math.hypot(actor.x - other.x, actor.z - other.z) > .70)).toBe(true);
      }
    }
    expect(changed).toBeGreaterThan(0);
  });
  it("reserves a far-side seat and an attendance budget at each registered first-team stadium", () => {
    const grounds = new Map<string, GroundSnapshot>();
    for (const clubId of ["club-brentfield-fc", "club-red-vale-united", "club-northford-city", "club-wigan-latics",
      "club-burnton-fc", "club-gillingham-gills", "club-sutton-united-fc", "club-wolves-run", "club-merseyton-fc"]) {
      const [ground] = listObservationGrounds({ setting: "academy", clubId, country: "england", seed: "league",
        season: 2, week: 8, seniorFixture: true, format: "elevenAside", attendance: 251 });
      grounds.set(ground.layout, ground);
    }
    expect(grounds.size).toBe(3);
    for (const ground of grounds.values()) {
      const clip = recordEyeTestFilm(session, ground, undefined, [], undefined, 3).recordedFilm![0];
      const cast = directSideline(clip);
      const witness = cast.find(person => publicRoles.has(person.role))!;
      expect(witness.seatTop).toBeCloseTo(.585);
      expect(directSideline({ ...clip, sidelineRevision: undefined }).every(p => p.seatTop === undefined)).toBe(true);
      const scene = new GroundScenery();
      const shapes = vi.spyOn(scene, "solid");
      dressVenue(scene, ground, groundRandom(ground.pitchId), cast, true, true, true);
      const coarse = shapes.mock.calls.filter(([shape, color]) => shape === "oval" && color === 0xb79c82).length;
      const detailed = shapes.mock.calls.filter(([shape]) => shape === "coat").length;
      expect(detailed).toBeGreaterThan(80);
      expect(coarse + detailed + cast.filter(person => publicRoles.has(person.role)).length).toBeLessThanOrEqual(ground.crowd);
      const mesh = scene.finish().getObjectByName("Scenery box")!;
      const ray = new Raycaster(new Vector3(witness.x, .605, witness.z), new Vector3(0, -1, 0), 0, .04);
      expect(ray.intersectObject(mesh)[0]?.point.y).toBeCloseTo(witness.seatTop!, 4);
    }
  });
});
