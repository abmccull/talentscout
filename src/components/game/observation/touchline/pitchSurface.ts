import * as T from "three";
import type { GroundSnapshot, GroundSurface } from "@/engine/world/observationGroundTypes";
import { GroundScenery, groundRandom } from "./groundScenery";

const surfaces: Record<GroundSurface, [number, number, number]> = {
  grass: [85, 119, 72],
  artificial: [62, 114, 88],
  concrete: [148, 145, 127],
  asphalt: [99, 108, 102],
  clay: [166, 107, 75],
  wood: [189, 147, 98],
  resin: [83, 139, 140],
};

/** Physical pitch layers and markings are derived from the archived dimensions and actual playing format. */
export function paintPitch(scene: GroundScenery, g: GroundSnapshot) {
  const L = g.lengthM / 2,
    W = g.widthM / 2;
  const grass = g.surface === "grass" || g.surface === "artificial",
    hall = g.indoor;
  const line = hall ? 0xf9ead3 : grass ? 0xe1deba : 0xe6d5b1;
  const random = groundRandom(g.pitchId);
  const base = surfaces[g.surface];
  const size = 256,
    pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4,
        coarse = Math.sin(y * 0.061 + Math.sin(x * 0.039) * 1.3) + Math.cos(x * 0.048 + y * 0.025);
      let texture = (random() - 0.5) * (grass ? 20 : 11) + coarse * 2;
      if (g.surface === "wood")
        texture += (x % 32 < 1 ? -28 : Math.sin(x * 1.4 + Math.sin(y * 0.1)) * 3) + (Math.floor(x / 32) % 3) * 3;
      const light = g.condition === "frost" ? 24 : g.condition === "damp" ? -8 : g.condition === "soft" ? -6 : 0;
      for (let c = 0; c < 3; c++) pixels[i + c] = Math.max(0, Math.min(255, base[c] + texture + light));
      pixels[i + 3] = 255;
    }
  const tex = new T.DataTexture(pixels, size, size, T.RGBAFormat);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = T.SRGBColorSpace;
  tex.repeat.set((g.lengthM + 4) / 7.5, (g.widthM + 4) / 7.5);
  tex.needsUpdate = true;
  const fieldGeo = new T.PlaneGeometry(g.lengthM + 4, g.widthM + 4, Math.ceil(g.lengthM / 1.3), 3);
  const fieldPositions = fieldGeo.getAttribute("position"),
    shades: number[] = [];
  for (let i = 0; i < fieldPositions.count; i++) {
    const x = fieldPositions.getX(i),
      z = fieldPositions.getY(i);
    // Mowing bands follow the whole pitch, allowing the tiled blade texture to stay fine.
    const value = grass
      ? 0.95 + 0.037 * Math.tanh(Math.sin(((x + L) * Math.PI) / 7.6) * 5) + 0.01 * Math.sin(z * 0.13 + x * 0.09)
      : 1;
    shades.push(value, value, value);
  }
  fieldGeo.setAttribute("color", new T.Float32BufferAttribute(shades, 3));
  const plane = new T.Mesh(
    fieldGeo,
    new T.MeshStandardMaterial({
      map: tex,
      vertexColors: true,
      roughness: g.condition === "damp" ? 0.66 : g.surface === "wood" ? 0.6 : 1,
    }),
  );
  plane.name = "Playing surface";
  plane.rotation.x = -Math.PI / 2;
  plane.receiveShadow = true;
  scene.group.add(plane);
  // Worn goalmouths and short repaired seams stay grounded beneath the white paint.
  if (g.surface === "grass") {
    for (const end of [-1, 1])
      for (let i = 0; i < 95; i++) {
        const z = (random() - 0.5) * (g.goalWidthM + 4),
          distance = random() ** 2 * 5.5;
        scene.solid(
          "oval",
          i % 3 === 0 ? 0x908562 : 0x87905e,
          end * (L - distance),
          0.004,
          z,
          random() * 0.95 + 0.1,
          0.009,
          random() * 0.32 + 0.09,
        );
      }
    for (let i = 0; i < 240; i++) {
      const x = (random() - 0.5) * g.lengthM,
        z = (random() - 0.5) * g.widthM;
      scene.line(i % 2 === 0 ? 0x88a46e : 0x678665, [x, 0.02, z], [x + 0.09 + random() * 0.08, 0.057, z + 0.026]);
    }
  }
  if (g.surface === "concrete" || g.surface === "asphalt")
    for (let i = 0; i < 8; i++) {
      const x = (random() - 0.5) * g.lengthM,
        z = (random() - 0.5) * g.widthM;
      scene.line(0x787b70, [x, 0.012, z], [x + 1.1, 0.012, z + 0.13]);
      scene.line(0x787b70, [x + 1.1, 0.012, z + 0.13], [x + 2.2, 0.012, z - 0.15]);
    }
  for (const side of [-1, 1]) {
    scene.box(line, 0, 0.022, side * W, g.lengthM, 0.012, 0.095);
    scene.box(line, side * L, 0.022, 0, 0.095, 0.012, g.widthM);
  }
  scene.box(line, 0, 0.025, 0, 0.105, 0.012, g.widthM);
  const circleR = hall ? 3 : Math.min(9.15, W * 0.3);
  scene.arc(line, 0, 0, circleR, 0, Math.PI * 2);
  scene.solid("post", line, 0, 0.025, 0, 0.23, 0.01, 0.23);
  for (const side of [-1, 1]) {
    const mouth = g.goalWidthM / 2;
    if (hall) {
      // A futsal penalty area is two six-metre quarter circles joined in front of the goal.
      for (const flank of [-1, 1]) {
        const a = side === 1 ? (flank === 1 ? Math.PI / 2 : Math.PI) : flank === 1 ? 0 : -Math.PI / 2;
        scene.arc(line, side * L, flank * mouth, 6, a, a + Math.PI / 2);
      }
      scene.box(line, side * (L - 6), 0.025, 0, 0.09, 0.01, mouth * 2);
      for (const dist of [6, 10]) scene.solid("post", line, side * (L - dist), 0.024, 0, 0.18, 0.01, 0.18);
    } else if (g.playersPerSide >= 7) {
      const depth = Math.min(16.5, L * 0.35),
        half = Math.min(20.16, W * 0.63),
        small = depth / 3;
      for (const [dx, dz] of [
        [depth, half],
        [small, mouth + small],
      ]) {
        for (const k of [-1, 1]) scene.box(line, side * (L - dx / 2), 0.023, k * dz, dx, 0.01, 0.095);
        scene.box(line, side * (L - dx), 0.023, 0, 0.095, 0.01, dz * 2);
      }
      const spot = (depth * 2) / 3;
      scene.solid("post", line, side * (L - spot), 0.025, 0, 0.19, 0.01, 0.19);
      const r = Math.min(9.15, 0.6 * depth),
        delta = Math.acos((depth - spot) / r),
        direction = side > 0 ? Math.PI : 0;
      scene.arc(line, side * (L - spot), 0, r, direction - delta, direction + delta);
      for (const flank of [-1, 1]) {
        scene.rod(0xb4ad82, [side * L, 0.02, flank * W], [side * L, 1.4, flank * W], 0.035);
        scene.box(0xc99b57, side * L + 0.16, 1.26, flank * W, 0.3, 0.22, 0.025);
      }
    } else {
      const boxW = Math.min(W * 0.64, mouth + 2),
        depth = Math.min(4, g.lengthM * 0.13);
      scene.arc(
        line,
        side * L,
        0,
        Math.min(boxW, depth),
        side === 1 ? Math.PI / 2 : -Math.PI / 2,
        side === 1 ? Math.PI * 1.5 : Math.PI / 2,
      );
    }
    const gx = side * L,
      back = gx + side * Math.min(2.25, 0.8 + g.goalHeightM * 0.4),
      height = g.goalHeightM;
    for (const k of [-1, 1]) {
      const z = k * mouth;
      scene.rod(0xe9e4c9, [gx, 0.012, z], [gx, height, z], 0.09);
      scene.rod(0xb1b7a3, [gx, height, z], [back, height * 0.57, z], 0.055);
      scene.rod(0x96a08a, [back, 0.01, z], [back, height * 0.57, z], 0.06);
      scene.rod(0xb8bca8, [gx, 0.04, z], [back, 0.04, z], 0.05);
    }
    scene.rod(0xf4ecd4, [gx, height, -mouth], [gx, height, mouth], 0.095);
    for (let z = -mouth; z <= mouth + 0.001; z += 0.28) {
      scene.line(0xc8c8b3, [gx, height, z], [back, height * 0.57, z]);
      scene.line(0xc8c8b3, [back, height * 0.57, z], [back, 0.045, z]);
    }
    for (let y = 0.16; y <= height * 0.57; y += 0.22) scene.line(0xc8c8b3, [back, y, -mouth], [back, y, mouth]);
    if (hall)
      for (const flank of [-1, 1])
        for (let y = 0.13; y < height - 0.03; y += 0.43)
          scene.rod(0xac4940, [gx, y, flank * mouth], [gx, Math.min(y + 0.205, height), flank * mouth], 0.098);
  }
}
