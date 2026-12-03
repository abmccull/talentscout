import { describe, expect, it } from "vitest";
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
});
