import {
  BufferGeometry, Color, Float32BufferAttribute, IcosahedronGeometry, Mesh, MeshStandardMaterial, Vector3,
} from "three";
import { matchBallRadius } from "./matchBallRoll";

/** Truncate an icosahedron at each edge's thirds to sew twelve five-sided and twenty
 * six-sided panels. The seams and colour share one curved surface, so a fast-spinning
 * panel cannot flicker through a second mesh underneath it. */
export function createMatchBall(lowBounce = false) {
  const hull = new IcosahedronGeometry(1, 0);
  const base = hull.getAttribute("position");
  const radius = matchBallRadius(lowBounce);
  const vertices: Vector3[] = [];
  const neighbours: Set<number>[] = [];
  const panels: Vector3[][] = [];
  function identify(point: Vector3) {
    const index = vertices.findIndex(v => v.distanceToSquared(point) < 1e-8);
    if (index !== -1) return index;
    neighbours.push(new Set());
    return vertices.push(point) - 1;
  }
  const cut = (from: number, to: number) => vertices[from].clone().lerp(vertices[to], 1 / 3).normalize();
  for (let i = 0; i < base.count; i += 3) {
    const [a, b, c] = [i, i + 1, i + 2].map(j => identify(new Vector3().fromBufferAttribute(base, j)));
    for (const [from, to] of [[a,b], [b,c], [c,a]]) {
      neighbours[from].add(to);
      neighbours[to].add(from);
    }
    panels.push([cut(a,b), cut(b,a), cut(b,c), cut(c,b), cut(c,a), cut(a,c)]);
  }
  hull.dispose();
  for (const [i, normal] of vertices.entries()) {
    const ring = [...neighbours[i]].map(next => cut(i, next));
    const tangent = ring[0].clone().addScaledVector(normal, -ring[0].dot(normal)).normalize();
    const bitangent = new Vector3().crossVectors(normal, tangent);
    const angle = (n: Vector3) => Math.atan2(n.dot(bitangent), n.dot(tangent));
    panels.push(ring.sort((p, q) => angle(p) - angle(q)));
  }

  const leather = new Color(lowBounce ? 0xffdf9a : 0xfff9e9);
  const accent = new Color(lowBounce ? 0x254554 : 0x263941);
  const stitch = new Color(0x71807d);
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], indices: number[] = [];
  function vertex(normal: Vector3, color: Color) {
    normals.push(normal.x, normal.y, normal.z);
    positions.push(normal.x * radius, normal.y * radius, normal.z * radius);
    colors.push(color.r, color.g, color.b);
    return positions.length / 3 - 1;
  }
  for (const panel of panels) {
    const centre = panel.reduce((sum, point) => sum.add(point), new Vector3()).normalize();
    const face = panel.length === 5 ? accent : leather;
    const pole = vertex(centre, face);
    const edge = panel.flatMap((p, i) => [p, p.clone().lerp(panel[(i + 1) % panel.length], 0.5).normalize()]);
    const outer = edge.map(point => vertex(point, stitch));
    const inner = edge.map(point => vertex(centre.clone().lerp(point, 0.965).normalize(), face));
    for (let i = 0; i < edge.length; i++) {
      const j = (i + 1) % edge.length;
      indices.push(pole, inner[i], inner[j], inner[i], outer[i], outer[j], inner[i], outer[j], inner[j]);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  const ball = new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 0.67 }));
  ball.name = "Match ball";
  ball.castShadow = true;
  return ball;
}
