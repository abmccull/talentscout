import * as T from "three";
import { GroundScenery, groundRandom } from "./groundScenery";
import { hallBlock, siteColors, tree } from "./groundArchitecture";
import type { GroundSnapshot } from "@/engine/world/observationGroundTypes";

/** Outside the playing enclosure, low-frequency terrain and receding silhouettes tie every site to its neighbourhood. */
export function settleLandscape(s: GroundScenery, g: GroundSnapshot) {
  const rnd = groundRandom(g.groundId + "/district");
  const L = g.lengthM / 2,
    W = g.widthM / 2,
    [wall, roof, paint, leaf] = siteColors(g);
  const urban =
    g.setting === "street" ||
    g.setting === "futsal" ||
    g.landmarkKind === "flats" ||
    g.landmarkKind === "arches" ||
    g.landmarkKind === "cranes";
  const hills = g.landmarkKind === "ridge",
    dry = g.palette === "sand" || g.palette === "ochre",
    atmosphere = new T.Color(0xa6b7a3);
  const floor = new T.PlaneGeometry(850, 850, 88, 88);
  floor.rotateX(-Math.PI / 2);
  const p = floor.getAttribute("position"),
    colors: number[] = [];
  const inner = new T.Color(urban ? 0x878b77 : dry ? 0xa79969 : 0x75855a),
    outer = new T.Color(dry ? 0xad9f83 : 0x8f9e87);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i),
      outside = Math.max(Math.abs(x) - L, Math.abs(z) - W);
    // The facility, service road and far houses are on level ground. The
    // district terrain rises only behind them so foundations meet the earth.
    const rise = T.MathUtils.smoothstep(outside, 50, 140);
    const ripple = (Math.sin(x * 0.025 + z * 0.013) + Math.cos(z * 0.028 - x * 0.019)) * 0.48;
    const distance = Math.hypot(x, z),
      azimuth = Math.atan2(z, x);
    const shoulder =
      Math.exp(-(((distance - 116) / 26) ** 2)) *
      (hills ? 15 : 7) *
      (1 + 0.31 * Math.cos(azimuth * 5) + 0.23 * Math.sin(azimuth * 8));
    const ridge =
      Math.exp(-(((distance - 174) / 29) ** 2)) * (hills ? 20 : 11) * (1 + 0.41 * Math.sin(azimuth * 4 - 0.7));
    p.setY(i, -0.047 + rise * (2.5 + ripple * 2.9 + shoulder + ridge));
    const color = inner
      .clone()
      .lerp(outer, 0.45 + rise * 0.22 + ripple * 0.2)
      .offsetHSL(0, 0, (rnd() - 0.5) * 0.015);
    color.lerp(atmosphere, Math.min(0.54, rise * 0.42));
    colors.push(color.r, color.g, color.b);
  }
  floor.computeVertexNormals();
  floor.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const pixels = new Uint8Array(128 * 128 * 4);
  for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) {
    const u = i * Math.PI / 64, v = j * Math.PI / 64;
    const grain = 225 + 9 * Math.sin(2*u + Math.sin(3*v)) + 8 * Math.sin(v-u) + 5 * Math.cos(7*u+4*v) + 20 * (rnd()-.5);
    pixels.set([grain+3,grain,grain-5,255], (j * 128 + i)*4);
  }
  const sod = new T.DataTexture(pixels,128,128);
  sod.colorSpace = T.SRGBColorSpace;
  sod.wrapS = sod.wrapT = T.RepeatWrapping;
  sod.repeat.set(138,138);
  sod.generateMipmaps = true;
  sod.magFilter = T.LinearFilter;
  sod.minFilter = T.LinearMipmapLinearFilter;
  sod.needsUpdate = true;
  material.map = sod;
  const terrain = new T.Mesh(floor, material);
  terrain.name = "District terrain";
  terrain.receiveShadow = true;
  s.group.add(terrain);
  if (g.indoor) return;
  // Gravel, kerbs, verges and access paths provide a scale reference between site and streets.
  // The path continues behind both goals. There is no floating diagonal edge
  // as a pass pans the camera past a corner flag.
  s.box(urban ? 0xaaa393 : 0xa59c82, 0, -0.018, -W - 3.7, g.lengthM + 20, 0.05, 4.4);
  for (const end of [-1,1]) s.box(urban ? 0xa49f90 : 0x9e987d, end * (L + 8.7), -.02, 3,
    2.6, .05, g.widthM + 17.6);
  s.box(urban ? 0x9c998b : 0xa89b81, -L - 3.9, -0.025, -2, 2.2, 0.05, g.widthM + 10);
  if (urban) {
    s.box(0x858781, 0, -0.008, -W - 14.9, g.lengthM + 80, 0.055, 4.8);
    for (const dz of [-1, 1]) s.box(0xb4af9d, 0, 0.016, -W - 14.9 + dz * 2.4, g.lengthM + 80, 0.085, 0.16);
  }
  const farZ = -W - 33;
  for (let i = -9; i <= 9; i++) {
    const x = i * 8.2 + 2 * (rnd() - 0.5),
      z = farZ - rnd() * 12;
    if (urban && i % 3 !== 0) {
      const w = 5 + rnd() * 3.5,
        h = 3.4 + rnd() * (g.landmarkKind === "flats" ? 6 : 3.4),
        d = 4 + rnd() * 3;
      hallBlock(s, x, z, w, d, h, i % 2 ? wall : 0xa4a18e, i % 2 ? roof : 0x777e72, i % 3 !== 1);
      for (const wing of [-1, 1])
        for (let j = 1; j <= 2; j++)
          s.box(
            i % 3 ? 0x818f85 : 0x9da797,
            x + wing * w * 0.24,
            j * h * 0.32,
            z + d / 2 + 0.031,
            1.07,
            0.82,
            0.07,
          );
      if (i % 3 === 1) s.box(paint, x, -0.007, z + d / 2 + 0.69, w + 1.2, 0.04, 1.4);
    } else {
      for (let j = 0; j < 2; j++) tree(s, x + j * 2.55, z + rnd() * 4, 4.5 + rnd() * 3, leaf, rnd() * 0.7 - 0.35);
    }
  }
  // Place a winding hedge around the facility with openings at its pedestrian entrances.
  if (!urban || g.setting === "academy" || g.setting === "park") plantVerge(s, g, rnd, leaf);
  if (!urban || g.setting === "park") for (const end of [-1,1]) {
    const boundary = end * (L + 17 + rnd() * 4);
    for (let j = 0; j < 6; j++) {
      const z = -W-11 + j * (g.widthM + 22) / 5 + rnd() * 3, x = boundary + rnd() * 6;
      if (j !== 3) tree(s,x,z,4.5 + rnd() * 4,leaf,rnd()-.5);
      const depth = 3.8 + rnd() * 3;
      for (let k = 0; k < 3; k++) s.solid("leaves",k === 2 ? 0x617454 : leaf,x + rnd() * 2.5,.48 + rnd() * .38,
        z + rnd() * 4.8,2.4 + rnd()*2.2,1.6 + rnd()*1.45,depth,0,rnd());
      s.shade(x,z+1,5.8,depth);
    }
  }
}

/** Uneven earth, shaded understory and occasional openings form a boundary
 * behind the public path. The open gate is placed on the same plan as the hedge. */
function plantVerge(s: GroundScenery, g: GroundSnapshot, rnd: () => number, leaf: number) {
  const length = g.lengthM + 23, far = -g.widthM / 2 - 12, gate = (rnd() - .5) * length * .54;
  const crest = (x: number) => .26 + .19 * Math.sin(x * .26) + .08 * Math.cos(x * .63);
  const line = (x: number) => far + .7 * Math.sin(.23 * x) + .46 * Math.cos(.11 * x);
  const gap = (x: number) => T.MathUtils.smoothstep(Math.abs(x-gate),1.3,3.7);
  const verts: number[] = [], tints: number[] = [], indices: number[] = [];
  const moss = new T.Color(0x556744), shadow = new T.Color(0x394b3b), straw = new T.Color(0x9a9568);
  const rows = Math.ceil(length);
  for (let row = 0; row <= rows; row++) {
    const x = length * (row / rows - .5);
    const tint = moss.clone().lerp(straw, .21 + .12 * Math.sin(.32 * x)).lerp(shadow, .16 * Math.cos(x * .5) + .19);
    for (const [dz, height] of [[-3.8,0],[-1.4,crest(x) + .31],[.6,crest(x)],[2.4,0]]) {
      verts.push(x, .012 + gap(x) * height, line(x) + dz);
      const color = tint.clone().multiplyScalar(height ? .86 : 1.14);
      tints.push(color.r,color.g,color.b);
    }
    if (row < rows) for (let j = 0; j < 3; j++) {
      const a = 4 * row + j;
      indices.push(a,a+1,a+4, a+1,a+5,a+4);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(verts,3));
  geometry.setAttribute("color", new T.Float32BufferAttribute(tints,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const bank = new T.Mesh(geometry,new T.MeshLambertMaterial({vertexColors: true}));
  bank.name = "Public path planting bank";
  bank.receiveShadow = true;
  s.group.add(bank);
  // Irregular thickets interlock. Leave space around the gate and occasional low patches.
  for (let x = -length / 2 + 1.9; x < length / 2; ) {
    const spread = 1.7 + rnd() * 3, height = .78 + (1 + Math.sin(.31 * x)) * .42 + rnd() * .69;
    if (gap(x) > .65) for (let j = 0; j < 3; j++) {
      const px = x + (rnd() - .5) * spread, z = line(px) + rnd() - .75;
      const size = .76 + rnd() * .37, top = height * size;
      s.solid("leaves",j === 1 ? leaf : j === 2 ? 0x6b805b : 0x71815b, px, crest(px) + top * .36,
        z, spread * size, top, 1.6 + rnd(), .07 * rnd(), Math.PI * 2 * rnd());
      s.shade(px, z + .35, spread * .98, 2.2);
    }
    x += spread * (.59 + rnd() * .56);
  }
}
