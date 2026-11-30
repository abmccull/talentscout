import * as T from "three";
import type { GroundSnapshot } from "@/engine/world/observationGroundTypes";
import { GroundScenery, groundRandom } from "./groundScenery";
import { civicLandmark, perimeterLights } from "./groundArchitecture";
import { paintPitch } from "./pitchSurface";
import { settleLandscape } from "./landscape";
import { dressVenue, enclosePitch, groundNameplate } from "./venueDressing";
import type { SidelineActor } from "./sidelineDirection";

export { createFootballer, loadFootballerModel, type FootballerOptions, type FootballerPose } from "./footballer";

export function createGroundScene(ground: GroundSnapshot, sideline: readonly SidelineActor[] = []): T.Group {
  const scenery = new GroundScenery(),
    random = groundRandom(ground.groundId + ":" + ground.pitchId);
  scenery.group.name = ground.groundName + " · " + ground.pitchName;
  scenery.group.userData = {
    groundId: ground.groundId,
    pitchId: ground.pitchId,
    layout: ground.layout,
    landmarkKind: ground.landmarkKind,
  };
  settleLandscape(scenery, ground);
  paintPitch(scenery, ground);
  civicLandmark(scenery, ground, random);
  enclosePitch(scenery, ground);
  dressVenue(scenery, ground, random, sideline);
  for (const person of sideline) scenery.shade(person.x, person.z, 0.65, 0.39, person.y + 0.024);
  if (!ground.indoor) perimeterLights(scenery, ground);
  const sign = groundNameplate(ground);
  if (sign) scenery.group.add(sign);
  return scenery.finish();
}

/** Twelve dark pentagons on a solid cream ball keep its spin legible at match-camera scale. */
export function createMatchBall(lowBounce = false): T.Group {
  const ball = new T.Group(),
    radius = lowBounce ? 0.1 : 0.11;
  ball.name = "Match ball";
  const hull = new T.Mesh(
    new T.IcosahedronGeometry(radius, 2),
    new T.MeshStandardMaterial({ color: lowBounce ? 0xf7daad : 0xf9f2d9, roughness: 0.79 }),
  );
  hull.castShadow = true;
  ball.add(hull);
  const golden = (1 + Math.sqrt(5)) / 2,
    centres: T.Vector3[] = [];
  for (const a of [-1, 1])
    for (const b of [-1, 1]) {
      centres.push(
        new T.Vector3(0, a, b * golden),
        new T.Vector3(a, b * golden, 0),
        new T.Vector3(b * golden, 0, a),
      );
    }
  const points: number[] = [];
  for (const n of centres) {
    n.normalize();
    const u = new T.Vector3()
      .crossVectors(n, Math.abs(n.y) > 0.8 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0))
      .normalize();
    const v = new T.Vector3().crossVectors(n, u).normalize(),
      mid = n.clone().multiplyScalar(radius * 1.008);
    const edge = Array.from({ length: 5 }, (_, i) =>
      n
        .clone()
        .addScaledVector(u, 0.31 * Math.cos((i * Math.PI * 2) / 5))
        .addScaledVector(v, 0.31 * Math.sin((i * Math.PI * 2) / 5))
        .normalize()
        .multiplyScalar(radius * 1.009),
    );
    for (let i = 0; i < 5; i++)
      points.push(...mid.toArray(), ...edge[i].toArray(), ...edge[(i + 1) % 5].toArray());
  }
  const faces = new T.BufferGeometry();
  faces.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  faces.computeVertexNormals();
  ball.add(
    new T.Mesh(
      faces,
      new T.MeshStandardMaterial({
        color: 0x344a47,
        roughness: 0.79,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    ),
  );
  return ball;
}
