import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { footballerBuffers, joints, parts } from "./footballerMesh.mjs";
type RigBuffers = ReturnType<typeof footballerBuffers>;

export interface FootballerPose {
  phase: number;
  stride: number;
  action?:
    | "idle"
    | "scan"
    | "receive"
    | "pass"
    | "shoot"
    | "tackle"
    | "jump"
    | "catch"
    | "throw"
    | "dive"
    | "turn"
    | "run"
    | "shield";
  actionProgress?: number;
  look?: number;
  side?: -1 | 1;
}
export interface FootballerOptions {
  shirt: number;
  shorts: number;
  skin: number;
  hair?: number;
  socks?: number;
  keeper?: boolean;
  identity?: string;
  number?: number;
}

let canonical: RigBuffers | undefined;
let loading: Promise<void> | undefined;
/** CPU buffers remain local to this module. Every mounted match owns its disposable GPU resources. */
export function loadFootballerModel(): Promise<void> {
  if (loading) return loading;
  loading = new GLTFLoader()
    .loadAsync("/models/touchline/footballer-v1.glb")
    .then(({ scene }) => {
      const mesh = scene.getObjectByName("TouchlineKit") as T.SkinnedMesh;
      const geometry = mesh.geometry;
      const zones = geometry.getAttribute("_zone");
      try {
        if (mesh.skeleton.bones.length !== joints.length || !zones || !geometry.index)
          throw new Error("Unsupported touchline rig");
        canonical = {
          positions: new Float32Array(geometry.getAttribute("position").array),
          normals: new Float32Array(geometry.getAttribute("normal").array),
          joints: new Uint8Array(geometry.getAttribute("skinIndex").array),
          weights: new Float32Array(geometry.getAttribute("skinWeight").array),
          zones: Uint8Array.from({ length: zones.count }, (_, i) => zones.getX(i)),
          indices: new Uint16Array(geometry.index.array),
        };
      } finally {
        geometry.dispose();
        mesh.skeleton.dispose();
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose();
      }
    })
    .catch(() => {
      // Offline previews can open before the packaged model is available. Its original
      // construction generates the same surfaces, palette zones and joint ordering.
      canonical ??= footballerBuffers();
    });
  return loading;
}

function jerseyNumber(number: number, shirt: T.Color): T.Mesh | undefined {
  if (typeof document === "undefined") return;
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const luminance = 0.2126 * shirt.r + 0.7152 * shirt.g + 0.0722 * shirt.b;
  ctx.fillStyle = luminance > 0.47 ? "#253430" : "#fff1d6";
  ctx.font = "bold 81px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(number), 48, 52, 88);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const print = new T.Mesh(
    new T.PlaneGeometry(0.175, 0.184),
    new T.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );
  print.rotation.y = Math.PI;
  print.position.set(0, 0.137, -0.115);
  print.name = "jerseyNumber";
  return print;
}

export function createFootballer(options: FootballerOptions) {
  canonical ??= footballerBuffers();
  const data = canonical;
  const root = new T.Group();
  root.name = "footballer";
  const palette = [
    options.shirt,
    options.shorts,
    options.skin,
    options.hair ?? 0x332923,
    options.socks ?? options.shirt,
    0x292f2d,
    0xdfcfac,
    0x464c44,
    0xaacabe,
    0x382e2b,
  ].map((v) => new T.Color(v));
  const h = Array.from(options.identity ?? String(options.number ?? 5)).reduce(
    (n, c) => Math.imul(n ^ c.charCodeAt(0), 16777619) >>> 0,
    2166136261,
  );
  const build = (h % 83) / 82,
    stanceSide = h % 2 === 0 ? -1 : 1,
    style = (h >>> 9) % 4;
  if (palette[0].getHSL({ h: 0, s: 0, l: 0 }).l > 0.45) palette[6].set(0x5a716a);
  const handIds = joints.flatMap(([name], i) => (name.startsWith("hand") ? [i] : []));
  const colors = new Float32Array(data.zones.length * 3);
  const verts = new Float32Array(data.positions);
  for (let i = 0; i < data.zones.length; i++) {
    const zone =
      options.keeper && data.zones[i] === 2 && handIds.includes(data.joints[i * 4])
        ? parts.indexOf("glove")
        : data.zones[i];
    palette[zone].toArray(colors, i * 3);
    const j = i * 3,
      x = verts[j],
      y = verts[j + 1],
      z = verts[j + 2];
    if (zone === 3 && y > 1.68) {
      const top = T.MathUtils.smoothstep(y, 1.68, 1.772);
      if (style === 0) {
        verts[j + 1] -= 0.018 * top;
        verts[j + 2] += 0.006 * top;
      }
      if (style === 1) {
        verts[j] += 0.024 * top;
        verts[j + 1] += (0.023 - x * 0.24) * top;
      }
      if (style === 2) {
        const texture = Math.sin(x * 120 + z * 80) * 0.004;
        verts[j] *= 1 + 0.13 * top;
        verts[j + 1] += (0.039 + texture) * top;
        verts[j + 2] += z * 0.1 * top;
      }
      if (style === 3) {
        verts[j + 1] += 0.012 * top;
        verts[j + 2] -= 0.038 * top;
      }
    }
    // Drape a shallow tonal panel along the sides of the cloth; faces and boots remain clear at distance.
    if (zone === 0 || zone === 1) {
      const shade = Math.abs(x) > (zone === 0 ? 0.128 : 0.17) && z < 0.062 ? 0.84 : 1;
      colors[j] *= shade;
      colors[j + 1] *= shade;
      colors[j + 2] *= shade;
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(verts, 3));
  geometry.setAttribute("normal", new T.BufferAttribute(data.normals, 3));
  geometry.setAttribute("skinIndex", new T.Uint8BufferAttribute(data.joints, 4));
  geometry.setAttribute("skinWeight", new T.BufferAttribute(data.weights, 4));
  geometry.setAttribute("color", new T.BufferAttribute(colors, 3));
  geometry.setIndex(new T.BufferAttribute(data.indices, 1));
  const mesh = new T.SkinnedMesh(
    geometry,
    new T.MeshStandardMaterial({ roughness: 0.92, metalness: 0, vertexColors: true }),
  );
  mesh.name = "matchKit";
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  const bones: T.Bone[] = [],
    byName: Record<string, T.Bone> = {};
  joints.forEach(([name, parent, x, y, z]) => {
    const bone = new T.Bone();
    bone.name = name;
    bones.push(bone);
    byName[name] = bone;
    const p = joints.find(([n]) => n === parent);
    bone.position.set(x - (p?.[2] ?? 0), y - (p?.[3] ?? 0), z - (p?.[4] ?? 0));
    if (parent) byName[parent].add(bone);
    else mesh.add(bone);
  });
  const skeleton = new T.Skeleton(bones);
  mesh.bind(skeleton);
  if (options.number !== undefined) {
    const print = jerseyNumber(options.number, palette[0]);
    if (print) byName.chest.add(print);
  }
  mesh.scale.set(0.94 + build * 0.13, 0.946 + ((h >>> 17) % 64) * 0.0016, 0.96 + build * 0.095);
  root.add(mesh);
  function pose({ phase, stride, action = "idle", actionProgress = 0, look = 0, side = 1 }: FootballerPose) {
    const t = T.MathUtils.clamp(actionProgress, 0, 1),
      pace = T.MathUtils.clamp(stride, 0, 1),
      beat = Math.sin(Math.PI * t);
    const kick = action === "shoot" || action === "pass",
      protect = action === "shield",
      slide = action === "tackle",
      gather = action === "catch",
      leap = action === "jump",
      dive = action === "dive";
    const compress = (gather ? 0.19 : slide ? 0.25 : protect ? 0.09 : 0) * beat;
    const swing = Math.sin(phase),
      ready = 1 - pace,
      settle = ready * (0.017 + build * 0.024);
    byName.pelvis.position.set(
      stanceSide * (0.012 + build * 0.013) * ready,
      0.938 - 0.019 * pace * Math.cos(phase * 2) - compress - settle + (leap ? 0.29 : dive ? 0.09 : 0) * beat,
      0,
    );
    byName.pelvis.rotation.set(
      0.065 + pace * 0.09,
      0.09 * swing * pace + 0.15 * ready * stanceSide + (kick ? 0.25 : action === "turn" ? 0.38 : 0) * beat * side,
      swing * 0.024 * pace + ready * stanceSide * 0.037 + (dive ? side * 1.23 * beat : 0),
    );
    byName.chest.rotation.set(
      0.07 + pace * 0.055 + (gather ? 0.26 : protect ? 0.11 : kick ? -0.065 : 0) * beat,
      -swing * 0.13 * pace - 0.11 * ready * stanceSide - 0.26 * beat * side * (kick ? 1 : 0),
      (protect ? 0.15 : 0) * beat * side,
    );
    byName.head.rotation.set(
      -0.09 * pace - 0.09 * ready + (gather ? 0.33 : leap ? -0.25 : 0) * beat,
      T.MathUtils.clamp(look, -1.25, 1.25) +
        0.14 * stanceSide * ready +
        (action === "scan" ? -0.68 * beat * side : 0),
      -0.045 * swing * pace,
    );
    for (const direction of [-1, 1]) {
      const suffix = direction < 0 ? "L" : "R",
        s = phase + (direction === 1 ? 0 : Math.PI);
      const wave = Math.sin(s),
        lift = Math.max(0, Math.cos(s));
      // Sagittal two-link solve supports a flat planted boot and a flexed recovery leg.
      let footZ = wave * 0.257 * pace + direction * stanceSide * ready * (0.067 + 0.051 * build),
        footY = 0.01 + 0.125 * lift * lift * pace + compress + settle;
      if (direction === side) {
        if (kick) {
          footZ += Math.sin((t - 0.3) * Math.PI * 1.6) * beat * (action === "shoot" ? 0.49 : 0.3);
          footY += 0.18 * beat;
        }
        if (action === "receive") {
          footZ += 0.22 * beat;
          footY += 0.035 * beat;
        }
        if (slide) {
          footZ += 0.48 * beat;
          footY += 0.035 * beat;
        }
      } else if (kick) footZ += 0.085 * beat;
      if (leap) footY += beat * (direction === side ? 0.15 : 0.065);
      const a = 0.398,
        b = 0.42,
        vertical = 0.813 - footY,
        d = T.MathUtils.clamp(Math.hypot(footZ, vertical), 0.14, a + b - 0.001);
      const hip =
        -Math.atan2(footZ, vertical) - Math.acos(T.MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1));
      const knee = Math.PI - Math.acos(T.MathUtils.clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1));
      byName["hip" + suffix].rotation.set(
        hip,
        action === "receive" && direction === side ? side * 0.43 * beat : direction * 0.07 * ready,
        direction * (0.026 + ready * 0.055 + (protect ? 0.15 : 0) * beat),
      );
      byName["knee" + suffix].rotation.x = knee;
      byName["ankle" + suffix].rotation.set(-hip - knee - 0.07 * lift * pace, 0, direction * 0.013);
      const reach = gather || dive ? 1 : 0;
      byName["shoulder" + suffix].rotation.set(
        wave * 0.57 * pace -
          0.08 +
          direction * stanceSide * 0.2 * ready -
          beat * (0.91 * reach + (leap ? 0.83 : 0)),
        direction * 0.06,
        direction *
          (0.12 +
            ready * (0.09 + 0.08 * build) +
            beat * (dive ? 0.95 : protect ? 0.53 : kick ? 0.45 : leap ? 0.45 : 0.05)),
      );
      byName["elbow" + suffix].rotation.x =
        -0.28 -
        0.67 * pace +
        wave * 0.15 * pace -
        (direction === stanceSide ? 0.27 : 0.08) * ready -
        (gather ? 0.62 : 0) * beat;
      if (action === "throw" && direction === side) {
        byName["shoulder" + suffix].rotation.x += (t < 0.4 ? 0.8 : -1.65) * beat;
        byName["shoulder" + suffix].rotation.z += direction * 0.92 * beat;
        byName["elbow" + suffix].rotation.x -= 0.82 * Math.sin(Math.min(1, t / 0.7) * Math.PI);
      }
    }
  }
  pose({ phase: 0, stride: 0 });
  return { root, pose };
}
