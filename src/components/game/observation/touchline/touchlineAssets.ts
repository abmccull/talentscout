import * as T from "three";
import type { GroundSnapshot } from "@/engine/world/observationGroundTypes";
import { GroundScenery, groundRandom } from "./groundScenery";
import { civicLandmark, perimeterLights } from "./groundArchitecture";
import { dressBookedTouchline } from "./bookedTouchline";
import { pitchsideFacilities } from "./pitchsideFacilities";
import { paintPitch } from "./pitchSurface";
import { settleLandscape } from "./landscape";
import { dressVenue, enclosePitch, groundNameplate } from "./venueDressing";
import type { SidelineActor } from "./sidelineDirection";
export { createMatchBall } from "./matchBall";

export { createFootballer, loadFootballerModel, type FootballerOptions, type FootballerPose } from "./footballer";

export function createGroundScene(ground: GroundSnapshot, sideline: readonly SidelineActor[] = [], grass?: HTMLImageElement,
  trees?: HTMLImageElement, documentary = false, localFacilities = false, directed = false, bookedSideline = false): T.Group {
  const scenery = new GroundScenery(trees,ground.light === "floodlights"),
    random = groundRandom(ground.groundId + ":" + ground.pitchId);
  scenery.group.name = ground.groundName + " · " + ground.pitchName;
  scenery.group.userData = {
    groundId: ground.groundId,
    pitchId: ground.pitchId,
    layout: ground.layout,
    landmarkKind: ground.landmarkKind,
  };
  settleLandscape(scenery, ground);
  paintPitch(scenery, ground, grass, documentary);
  civicLandmark(scenery, ground, random, localFacilities);
  enclosePitch(scenery, ground);
  dressVenue(scenery, ground, random, sideline, localFacilities, directed, bookedSideline);
  if (documentary) dressBookedTouchline(scenery, ground);
  if (localFacilities) pitchsideFacilities(scenery, ground);
  for (const person of sideline) scenery.shade(person.x, person.z, 0.65, 0.39, person.y + 0.024);
  if (!ground.indoor) perimeterLights(scenery, ground);
  const sign = groundNameplate(ground);
  if (sign) scenery.group.add(sign);
  return scenery.finish();
}
