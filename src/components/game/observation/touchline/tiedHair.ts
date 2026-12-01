import type { footballerBuffers } from "./footballerMesh.mjs";

type RigBuffers = Omit<ReturnType<typeof footballerBuffers>, "normals">;
const styled = new WeakMap<RigBuffers, RigBuffers>();

/** A small gathered knot is part of the same skinned draw as the cap. The neck
 * of the knot sits inside the scalp so the hairline remains closed in motion. */
export function withTiedHair(source: RigBuffers, headBone: number, hairZone: number): RigBuffers {
  const cached = styled.get(source);
  if (cached) return cached;
  const sides = 14;
  // Cross-sections along the back of the head. The narrow second ring is the tie.
  const rings = [
    [-.085, .026, 1.695], [-.105, .020, 1.697], [-.122, .039, 1.701],
    [-.146, .053, 1.710], [-.168, .046, 1.715], [-.187, .030, 1.717],
    [-.198, .002, 1.717],
  ];
  const vertexCount = sides * rings.length, start = source.zones.length;
  const positions = new Float32Array(source.positions.length + vertexCount * 3);
  const joints = new Uint8Array(source.joints.length + vertexCount * 4);
  const weights = new Float32Array(source.weights.length + vertexCount * 4);
  const zones = new Uint8Array(start + vertexCount), tones = new Uint8Array(zones.length);
  const indices = new Uint16Array(source.indices.length + (rings.length - 1) * sides * 6);
  positions.set(source.positions); joints.set(source.joints); weights.set(source.weights);
  zones.set(source.zones); tones.set(source.tones); indices.set(source.indices);
  let index = source.indices.length;
  rings.forEach(([z, radius, y], row) => {
    for (let col = 0; col < sides; col++) {
      const a = col * Math.PI * 2 / sides, vertex = start + row * sides + col;
      const folded = radius * (1 + .085 * Math.cos(5 * a + row * .82));
      positions.set([.008 + folded * Math.cos(a), y + folded * .93 * Math.sin(a), z], vertex * 3);
      joints[vertex * 4] = headBone;
      weights[vertex * 4] = 1;
      zones[vertex] = hairZone;
      tones[vertex] = Math.round(row === 1 ? 102 : 211 + 36 * Math.cos(5 * a + row * .82));
      if (row < rings.length - 1) {
        const next = start + row * sides + (col + 1) % sides;
        indices.set([vertex,vertex+sides,next, next,vertex+sides,next+sides], index);
        index += 6;
      }
    }
  });
  const result = { positions, joints, weights, zones, tones, indices };
  styled.set(source, result);
  return result;
}
