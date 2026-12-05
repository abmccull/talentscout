import { Vector3 } from "three";

/** Local metres on the boot mesh, relative to its ankle joint. */
export const bootMarkers = {
  heel: new Vector3(0, -.077, -.043),
  sole: new Vector3(0, -.080, .035),
  toe: new Vector3(-.009, -.037, .176),
  instep: new Vector3(-.0423, -.02065, .14114),
  inside: new Vector3(-.05181, -.02456, .11854),
};

/** Position of the centre when the ball's shell meets a specified boot surface.
 * Outward normals are in rig space. The ball radius is in pitch metres. */
export function bootBallOffset(target: Vector3, side: number, radius: number, surface: "instep" | "inside" | "toe") {
  if (surface === "toe") {
    target.copy(bootMarkers.toe);
    target.x *= side;
    return target.addScaledVector(toeNormal, radius);
  }
  target.copy(bootMarkers[surface]);
  target.x *= side;
  const normal = surface === "inside" ? insideNormal : instepNormal;
  target.x += side * normal.x * radius;
  target.y += normal.y * radius;
  target.z += normal.z * radius;
  return target;
}
export function bootSurfaceNormal(target: Vector3, side: number, surface: "instep" | "inside" | "toe") {
  target.copy(surface === "toe" ? toeNormal : surface === "inside" ? insideNormal : instepNormal);
  target.x *= side;
  return target;
}
const toeNormal = new Vector3(0, .24, .97).normalize();
const instepNormal = new Vector3(-.73, .53, .43).normalize();
const insideNormal = new Vector3(-.89, .34, .31).normalize();
