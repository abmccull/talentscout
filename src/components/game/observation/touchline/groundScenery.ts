import * as T from "three";
import { masonryMaterial } from "./masonry";
import { broadleafMaterial, broadleafTexture } from "./broadleaf";

type Shape = "box" | "post" | "cone" | "crown" | "oval" | "leaves" | "brick" | "coat" | "treeView" | "hedgeView" | "lamp";
type Batch = { matrices: T.Matrix4[]; colors: T.Color[] };
type Point = [x: number, y: number, z: number];
export function venueHash(id: string) {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return hash >>> 0;
}
export function groundRandom(seed: string) {
  let state = venueHash(seed);
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** All perimeter props, pitch paint and people are submitted in a few instanced draws. */
export class GroundScenery {
  private batches = new Map<Shape, Batch>();
  private segments: number[] = [];
  private lineColors: number[] = [];
  private contactShades: T.Matrix4[] = [];
  private transform = new T.Object3D();
  private origin = new T.Vector3(0, 1, 0);
  group = new T.Group();
  constructor(readonly atlas?: HTMLImageElement, private readonly dusk = false) {}

  shade(x: number, z: number, width: number, depth: number, y = 0.024) {
    this.transform.position.set(x, y, z);
    this.transform.rotation.set(-Math.PI / 2, 0, 0);
    this.transform.scale.set(width, depth, 1);
    this.transform.updateMatrix();
    this.contactShades.push(this.transform.matrix.clone());
  }

  solid(
    shape: Shape,
    color: number,
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) {
    this.transform.position.set(x, y, z);
    this.transform.scale.set(width, height, depth);
    this.transform.rotation.set(rx, ry, rz);
    this.transform.updateMatrix();
    if (this.atlas && shape === "leaves") {
      this.append("hedgeView", 0xecf1e3);
    } else this.append(shape, color);
  }
  private append(shape: Shape, color: number) {
    let batch = this.batches.get(shape);
    if (!batch) {
      batch = { matrices: [], colors: [] };
      this.batches.set(shape, batch);
    }
    batch.matrices.push(this.transform.matrix.clone());
    batch.colors.push(new T.Color(color));
  }
  box(color: number, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0) {
    this.solid("box", color, x, y, z, w, h, d, rx, ry, rz);
  }
  rod(color: number, from: Point, to: Point, diameter: number) {
    const d = new T.Vector3(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    this.transform.position.set((to[0] + from[0]) / 2, (to[1] + from[1]) / 2, (to[2] + from[2]) / 2);
    this.transform.scale.set(diameter, d.length(), diameter);
    this.transform.quaternion.setFromUnitVectors(this.origin, d.normalize());
    this.transform.updateMatrix();
    this.append("post", color);
  }
  line(color: number, from: Point, to: Point) {
    this.segments.push(...from, ...to);
    const c = new T.Color(color);
    this.lineColors.push(c.r, c.g, c.b, c.r, c.g, c.b);
  }
  arc(color: number, x: number, z: number, r: number, begin: number, end: number, thickness = 0.095, y = 0.022) {
    const slices = Math.max(8, Math.ceil((Math.abs(end - begin) * Math.max(7, r)) / 0.79));
    for (let j = 0; j < slices; j++) {
      const a = begin + ((end - begin) * j) / slices,
        b = begin + ((end - begin) * (j + 1)) / slices;
      const x1 = x + r * Math.cos(a),
        x2 = x + r * Math.cos(b),
        z1 = z + r * Math.sin(a),
        z2 = z + r * Math.sin(b);
      this.box(
        color,
        (x1 + x2) / 2,
        y,
        (z1 + z2) / 2,
        Math.hypot(x2 - x1, z2 - z1) + 0.01,
        0.009,
        thickness,
        0,
        -Math.atan2(z2 - z1, x2 - x1),
      );
    }
  }
  finish() {
    const geometries: Record<Shape, () => T.BufferGeometry> = {
      box: () => new T.BoxGeometry(1, 1, 1),
      lamp: () => new T.BoxGeometry(1, 1, 1),
      post: () => new T.CylinderGeometry(0.5, 0.5, 1, 8),
      cone: () => new T.ConeGeometry(0.55, 1, 8),
      crown: () => new T.DodecahedronGeometry(0.54, 0),
      oval: () => new T.SphereGeometry(0.5, 9, 6),
      leaves: () => new T.IcosahedronGeometry(.49,1),
      brick: () => new T.BoxGeometry(1, 1, 1),
      treeView: () => new T.PlaneGeometry(1,1),
      hedgeView: () => new T.PlaneGeometry(1,1),
      coat: () => new T.LatheGeometry([
        new T.Vector2(.36,-.5),new T.Vector2(.46,-.46),new T.Vector2(.43,-.1),new T.Vector2(.5,.27),
        new T.Vector2(.46,.38),new T.Vector2(.21,.49),new T.Vector2(.13,.5),
      ],10),
    };
    const canopy = this.atlas && broadleafTexture(this.atlas);
    for (const [shape, batch] of this.batches) {
      const draw = new T.InstancedMesh(
        geometries[shape](),
        shape === "treeView" || shape === "hedgeView" ? broadleafMaterial(canopy!,shape === "hedgeView",this.dusk) :
          shape === "brick" ? masonryMaterial() :
          shape === "lamp" ? new T.MeshBasicMaterial({ fog: true, toneMapped: false }) :
          new T.MeshStandardMaterial({ roughness: 0.95, metalness: 0.015 }),
        batch.matrices.length,
      );
      draw.name = "Scenery " + shape;
      batch.matrices.forEach((matrix, i) => {
        draw.setMatrixAt(i, matrix);
        draw.setColorAt(i, batch.colors[i]);
      });
      draw.receiveShadow = true;
      this.group.add(draw);
    }
    if (this.segments.length) {
      const geometry = new T.BufferGeometry();
      geometry.setAttribute("position", new T.Float32BufferAttribute(this.segments, 3));
      geometry.setAttribute("color", new T.Float32BufferAttribute(this.lineColors, 3));
      const lines = new T.LineSegments(
        geometry,
        new T.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false }),
      );
      lines.name = "Nets and fine steelwork";
      this.group.add(lines);
    }
    if (this.contactShades.length) {
      const size = 32,
        pixels = new Uint8Array(size * size * 4);
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const i = 4 * (y * size + x),
            d = Math.hypot((x + 0.5 - size / 2) / (size / 2), (y + 0.5 - size / 2) / (size / 2));
          pixels.set([39, 45, 39, Math.round(Math.max(0, 1 - d * d) ** 2 * 119)], i);
        }
      const texture = new T.DataTexture(pixels, size, size, T.RGBAFormat);
      texture.magFilter = T.LinearFilter;
      texture.minFilter = T.LinearFilter;
      texture.colorSpace = T.SRGBColorSpace;
      texture.needsUpdate = true;
      const draw = new T.InstancedMesh(
        new T.PlaneGeometry(1, 1),
        new T.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
        this.contactShades.length,
      );
      draw.name = "Contact shadows";
      this.contactShades.forEach((m, i) => draw.setMatrixAt(i, m));
      this.group.add(draw);
    }
    return this.group;
  }
}
