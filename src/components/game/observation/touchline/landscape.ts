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
  const inner = new T.Color(urban ? 0x9a9887 : dry ? 0xa99c75 : 0x879273),
    outer = new T.Color(dry ? 0xad9f83 : 0x8f9e87);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i),
      outside = Math.max(Math.abs(x) - L, Math.abs(z) - W);
    const rise = T.MathUtils.smoothstep(outside, 23, 140);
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
  const terrain = new T.Mesh(floor, new T.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  terrain.name = "District terrain";
  terrain.receiveShadow = true;
  s.group.add(terrain);
  if (g.indoor) return;
  // Gravel, kerbs, verges and access paths provide a scale reference between site and streets.
  s.box(urban ? 0xaaa393 : 0xa59c82, 0, -0.018, -W - 3.7, g.lengthM + 15, 0.05, 4.4);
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
  if (!urban || g.setting === "academy") {
    for (let i = 0; i < 34; i++) {
      const t = i / 33,
        x = -L - 11 + t * (2 * L + 22),
        z = -W - 10.4 - 0.91 * Math.sin(t * 15);
      if (t > 0.46 && t < 0.53) continue;
      s.solid("crown", i % 3 ? 0x718462 : leaf, x, 0.45, z, 4.25, 1.5 + rnd() * 0.9, 2.2, 0, rnd() * 2);
    }
  }
}
