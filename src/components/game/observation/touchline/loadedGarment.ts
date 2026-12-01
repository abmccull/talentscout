import { Float32BufferAttribute, MathUtils, type BufferGeometry } from "three";

/** Small pose-space corrections on the original kit. Skinning still carries each hem and sleeve
 * with its limb. The front hem lifts over a bending thigh and the armhole keeps its cap volume. */
export function fitLoadedGarment(geometry: BufferGeometry, zones: Uint8Array) {
  const vertices = geometry.getAttribute("position");
  const targets = Array.from({ length: 4 }, () => new Float32Array(vertices.count * 3));
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), y = vertices.getY(i), z = vertices.getZ(i);
    const side = x < 0 ? 0 : 1, sign = x < 0 ? -1 : 1;
    const band = (centre: number, width: number) => Math.max(0, 1 - Math.abs(y - centre) / width);
    if (zones[i] === 1) {
      const front = MathUtils.smoothstep(z, -.025, .08);
      const hem = band(.768, .10), crease = band(.857, .048);
      targets[side][3 * i] = sign * (.005 * hem - .004 * crease);
      targets[side][3 * i + 1] = .017 * front * hem;
      targets[side][3 * i + 2] = front * (.012 * hem - .009 * crease);
    } else if ((zones[i] === 0 || zones[i] === 10 || zones[i] === 6) && Math.abs(x) > .135) {
      const cap = band(1.408, .09) * MathUtils.smoothstep(Math.abs(x), .135, .205);
      targets[side + 2][3 * i] = sign * .012 * cap;
      targets[side + 2][3 * i + 1] = .011 * cap;
    }
  }
  geometry.morphTargetsRelative = true;
  geometry.morphAttributes.position = targets.map(target => new Float32BufferAttribute(target, 3));
}
