import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { footballerBuffers, joints as captureJoints, matchJoints, parts } from "../src/components/game/observation/touchline/footballerMesh.mjs";
import { sidelineClothes, sidelineParts } from "./art/sideline-clothes.mjs";

const sideline = process.argv.includes("--sideline");
const joints = sideline ? captureJoints : matchJoints;
const athlete = sideline ? undefined : JSON.parse(gunzipSync(await readFile(
  new URL("./art/touchline-athlete-surfaces.json.gz", import.meta.url),
)));
const source = footballerBuffers(sideline ? sidelineClothes : undefined, athlete);
const views = [],
  accessors = [],
  chunks = [];
let length = 0;
function append(bytes, type, componentType, arity, extras = {}) {
  const pad = (4 - (length % 4)) % 4;
  if (pad) {
    chunks.push(Buffer.alloc(pad));
    length += pad;
  }
  views.push({ buffer: 0, byteOffset: length, byteLength: bytes.byteLength });
  accessors.push({ bufferView: views.length - 1, componentType, count: bytes.length / arity, type, ...extras });
  chunks.push(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  length += bytes.byteLength;
  return accessors.length - 1;
}
const min = [0, 1, 2].map((k) => Math.min(...source.positions.filter((_, i) => i % 3 === k)));
const max = [0, 1, 2].map((k) => Math.max(...source.positions.filter((_, i) => i % 3 === k)));
const colors = sideline ? [
  0x747969, 0x333f49, 0xb68165, 0x3b2e28, 0x565d52, 0x3c423e, 0x979989, 0x6c7066, 0xadad9a, 0x433832,
] : [
  0x29584c, 0x233a39, 0xb68165, 0x3b2e28, 0xe4dcc5, 0x252d2b, 0xb6b7a4, 0x313837, 0xadad9a, 0x433832, 0x416856, 0xa1ab9e, 0xbba99b, 0x9b604c, 0x515952,
];
const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const rgb = Float32Array.from(
  Array.from(source.zones).flatMap((z, i) => [16, 8, 0].map((shift) => linear(((colors[z] >> shift) & 255) / 255) * source.tones[i] / 255)),
);
const attrs = {
  POSITION: append(source.positions, "VEC3", 5126, 3, { min, max }),
  NORMAL: append(source.normals, "VEC3", 5126, 3),
  JOINTS_0: append(source.joints, "VEC4", 5121, 4),
  WEIGHTS_0: append(source.weights, "VEC4", 5126, 4),
  COLOR_0: append(rgb, "VEC3", 5126, 3),
  _ZONE: append(
    Uint16Array.from(source.zones, (zone) => zone),
    "SCALAR",
    5123,
    1,
  ),
};
// A glTF vertex attribute uses four-byte aligned elements, including custom channels.
const zoneView = views[accessors[attrs._ZONE].bufferView];
chunks[chunks.length - 1] = Buffer.from(
  Uint16Array.from(Array.from(source.zones).flatMap((zone) => [zone, 0])).buffer,
);
length += zoneView.byteLength;
zoneView.byteLength *= 2;
zoneView.byteStride = 4;
if (!sideline) attrs._TONE = append(Float32Array.from(source.tones, (tone) => tone / 255), "SCALAR", 5126, 1);
const indices = append(source.indices, "SCALAR", 5123, 1);
for (const attribute of Object.values(attrs)) views[accessors[attribute].bufferView].target = 34962;
views[accessors[indices].bufferView].target = 34963;
const ibm = new Float32Array(joints.length * 16);
const nodes = joints.map(([name, parent, x, y, z], i) => {
  ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1], i * 16);
  const p = joints.find((j) => j[0] === parent);
  const children = joints.flatMap(([_, pa], index) => (pa === name ? [index] : []));
  return {
    name,
    translation: [x - (p?.[2] ?? 0), y - (p?.[3] ?? 0), z - (p?.[4] ?? 0)],
    ...(children.length ? { children } : {}),
  };
});
const inverseBindMatrices = append(ibm, "MAT4", 5126, 16);
nodes.push({ name: sideline ? "SidelineCoat" : "TouchlineKit", mesh: 0, skin: 0 });
const times = !sideline && append(new Float32Array([0, 0.38, 0.72, 0.94, 1.35]), "SCALAR", 5126, 1, { min: [0], max: [1.35] });
const rotations = !sideline && append(
  Float32Array.from([0, -0.23, -0.78, -0.72, 0].flatMap((yaw) => [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)])),
  "VEC4",
  5126,
  4,
);
// The checked-in, character-specific bake keeps the normal build independent
// of Blender and the private source captures. Missing tracks fail the build.
const library = JSON.parse(
  gunzipSync(await readFile(new URL(sideline ? "./art/sideline-motion-library.json.gz" : "./art/touchline-motion-library.json.gz", import.meta.url))).toString("utf8"),
);
const required = sideline ? ["watch", "applaud", "film", "point"] : [
  "pass", "shoot", "dribble", "receive", "cutTouch", "reachingTouch", "pressLunge", "defend", "dive", "catch", "jog", "walk",
];
if (library.version !== 1 || library.clips.length !== required.length ||
    !required.every((name) => library.clips.some((clip) => clip.name === name))) {
  throw new Error("Incomplete touchline motion library");
}
const capturedAnimations = library.clips.map((clip) => {
  const count = clip.times.length;
  const input = append(Float32Array.from(clip.times), "SCALAR", 5126, 1, { min: [0], max: [Math.fround(clip.times.at(-1))] });
  const samplers = [], channels = [];
  function track(node, path, type, arity, packed, scale) {
    if (packed?.length !== count * arity) throw new Error(`Invalid ${clip.name} ${path} on ${joints[node][0]}`);
    const values = Float32Array.from(packed, (n) => n / scale);
    if (path === "rotation") {
      for (let i = 0; i < values.length; i += 4) {
        const norm = Math.hypot(values[i], values[i+1], values[i+2], values[i+3]);
        if (norm < 0.999 || norm > 1.001) throw new Error(`Non-unit quaternion on ${clip.name}`);
        for (let k = 0; k < 4; k++) values[i+k] /= norm;
      }
    }
    channels.push({ sampler: samplers.length, target: { node, path } });
    samplers.push({ input, output: append(values, type, 5126, arity), interpolation: "LINEAR" });
  }
  track(0, "translation", "VEC3", 3, clip.translation, 10000);
  captureJoints.forEach(([name], node) => track(node, "rotation", "VEC4", 4, clip.rotations[name], 32767));
  if (!sideline) {
    for (const side of ["L", "R"]) {
      const knee = clip.rotations["knee" + side], half = [];
      for (let i = 0; i < knee.length; i += 4) {
        // The normalized midpoint between identity and a unit quaternion
        // is its shortest-arc half rotation. The parent supplies hip twist.
        const sign = knee[i+3] < 0 ? -1 : 1;
        const q = [knee[i]*sign, knee[i+1]*sign, knee[i+2]*sign, 32767+knee[i+3]*sign];
        const norm = Math.hypot(...q);
        half.push(...q.map(v => v/norm));
      }
      const node = joints.findIndex(([name]) => name === "patella" + side);
      track(node, "rotation", "VEC4", 4, half, 1);
    }
  }
  return { name: clip.name, extras: clip.extras, channels, samplers };
});
const gltf = {
  asset: {
    version: "2.0",
    generator: "Talent Scout / build-touchline-footballer",
    copyright: sideline
      ? "Character: Talent Scout. Sideline motion capture: Anderson Rohr."
      : "Character and match kit: Talent Scout, with anatomy derived from the CC0 MakeHuman base mesh. Football motion capture: Anderson Rohr. Locomotion: CMU Graphics Lab Motion Capture Database, funded by NSF EIA-0196217.",
  },
  scene: 0,
  scenes: [{ nodes: [0, joints.length] }],
  nodes,
  skins: [{ name: "TouchlineSkeleton", skeleton: 0, inverseBindMatrices, joints: joints.map((_, i) => i) }],
  meshes: [
    {
      name: sideline ? "Touchline spectator" : "Match footballer",
      primitives: [{ attributes: attrs, indices, material: 0 }],
      extras: { zones: sideline ? sidelineParts : parts },
    },
  ],
  materials: [{ name: sideline ? "Matte woven coat and trousers" : "Matte knitted kit", pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.94 } }],
  animations: sideline ? capturedAnimations : [
    {
      name: "Shoulder check",
      samplers: [{ input: times, output: rotations, interpolation: "LINEAR" }],
      channels: [{ sampler: 0, target: { node: 3, path: "rotation" } }],
    },
    ...capturedAnimations,
  ],
  accessors,
  bufferViews: views,
  buffers: [{ byteLength: length }],
};
const json = Buffer.from(JSON.stringify(gltf));
const jsonPad = Buffer.alloc((4 - (json.length % 4)) % 4, 32),
  binaryPad = Buffer.alloc((4 - (length % 4)) % 4);
function header(words) {
  const buffer = Buffer.alloc(words.length * 4);
  words.forEach((word, i) => buffer.writeUInt32LE(word, i * 4));
  return buffer;
}
const bin = Buffer.concat([...chunks, binaryPad]);
const size = 12 + 8 + json.length + jsonPad.length + 8 + bin.length;
const glb = Buffer.concat([
  header([0x46546c67, 2, size]),
  header([json.length + jsonPad.length, 0x4e4f534a]),
  json,
  jsonPad,
  header([bin.length, 0x004e4942]),
  bin,
]);
const directory = new URL("../public/models/touchline/", import.meta.url);
await mkdir(directory, { recursive: true });
const output = new URL(sideline ? "sideline-v1.glb" : "footballer-v1.glb", directory);
await writeFile(output, glb);
console.info(
  "Authored",
  fileURLToPath(output),
  glb.length,
  "bytes,",
  source.indices.length / 3,
  "triangles,",
  joints.length,
  "joints.",
);
