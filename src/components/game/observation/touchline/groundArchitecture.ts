import type { GroundPalette, GroundSnapshot } from "@/engine/world/observationGroundTypes";
import { GroundScenery } from "./groundScenery";
import { floodlightMasts } from "./groundLighting";
import { workshopFront } from "./pitchsideFacilities";

const palette: Record<GroundPalette, [wall: number, roof: number, paint: number, leaf: number]> = {
  brick: [0x9c7160, 0x555856, 0x7e9983, 0x748565],
  slate: [0x939895, 0x4b585e, 0x849a9e, 0x6d806d],
  ochre: [0xc39b67, 0x8a6f53, 0x759796, 0x849363],
  terracotta: [0xcb9983, 0x9c6554, 0x83a393, 0x69865f],
  teal: [0xafa58c, 0x587d7a, 0x578a85, 0x728963],
  concrete: [0xa7a69b, 0x737977, 0x9b7869, 0x708569],
  timber: [0xa78c6c, 0x697266, 0x678879, 0x73845b],
  sand: [0xccb58d, 0x94846e, 0x7a9a93, 0x899568],
};
export const siteColors = (g: GroundSnapshot) => palette[g.palette];
const steel = 0x63746b,
  window = 0x677e79;
export function tree(s: GroundScenery, x: number, z: number, h: number, leaf: number, lean = 0) {
  s.shade(x + 0.18 * h, z - 0.15 * h, 0.85 * h, 0.58 * h);
  if (s.atlas) {
    const width = h * (.94 + .14 * Math.sin(x * .71 + z));
    const tint = Math.sin(x * .48 + z) > .48 ? 0xe3e9ce : 0xf6f3dd;
    s.solid("treeView",tint,x,h * .469,z,width,h,width,0,x*.34 + z*.17);
    return;
  }
  const spread = h * (.23 + .06 * Math.sin(x + z));
  s.rod(0x685c4d, [x, 0, z], [x + lean, h * .52, z + .1], Math.max(.13, h * .044));
  s.rod(0x776953, [x + lean, h * .52, z + .1], [x + lean * 1.5, h * .88, z], h * .021);
  for (let b = 0; b < 5; b++) {
    const angle = b * 2.4 + x * .61;
    const bx = x + lean + spread * Math.cos(angle), bz = z + spread * Math.sin(angle);
    const by = h * (.54 + .075 * b);
    s.rod(0x72634f, [x + lean, by - .22 * h, z + .1], [bx, by, bz], h * (.021 - b * .0019));
    s.rod(0x82735b, [bx,by,bz], [bx + .05 * h, by + .13 * h, bz - .04 * h], h * .013);
    s.solid("leaves", leaf, bx, by + h * .09, bz, h * .45, h * .43, h * .4, 0, angle);
  }
  s.solid("leaves", leaf, x + 1.5 * lean, h * .88, z, h * .48, h * .54, h * .45, 0, x * .4);
}
function windows(
  s: GroundScenery,
  x: number,
  z: number,
  width: number,
  height: number,
  rows: number,
  shade = window,
) {
  const cols = Math.max(2, Math.floor(width / 2.05));
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const wx = x - width / 2 + ((i + 0.5) * width) / cols,
        wy = 0.6 + ((j + 0.62) * (height - 0.7)) / rows;
      s.box(0x706f63, wx, wy, z, 1.17, 1.04, 0.065);
      s.box(shade, wx, wy, z + 0.043, 1, 0.87, 0.055);
      s.box(0x9caca0, wx, wy + 0.225, z + 0.081, 0.94, 0.36, 0.017);
      s.box(0xb2b4a4, wx - 0.09, wy, z + 0.095, 0.045, 0.84, 0.032);
      s.box(0x989b89, wx, wy + 0.035, z + 0.087, 1, 0.04, 0.042);
      s.box(0xb9b4a0, wx, wy - 0.47, z + 0.055, 1.22, 0.08, 0.16);
    }
}
export function hallBlock(
  s: GroundScenery,
  x: number,
  z: number,
  w: number,
  d: number,
  h: number,
  wall: number,
  roof: number,
  pitched = true,
) {
  s.shade(x + 0.35, z + 0.12, w + 3.8, d + 3.8);
  s.solid("brick", wall, x, h / 2, z, w, h, d);
  s.box(0x817f6d, x, 0.17, z, w + 0.2, 0.33, d + 0.2);
  if (pitched) {
    const rise = d * 0.14,
      slant = Math.atan2(rise, d * 0.5);
    for (const dir of [-1, 1])
      s.box(
        roof,
        x,
        h + rise / 2,
        z + dir * d * 0.25,
        w + 0.45,
        0.18,
        (d * 0.5) / Math.cos(slant) + 0.22,
        dir * slant,
      );
  } else s.box(roof, x, h + 0.1, z, w + 0.3, 0.25, d + 0.35);
  s.box(0x777a6e, x, h - 0.12, z + d / 2 + 0.07, w + 0.15, 0.095, 0.12);
  s.box(0xc7b99a, x, h - 0.21, z + d / 2 + 0.025, w, 0.11, 0.08);
  s.rod(0x706e61, [x - w * 0.45, 0.04, z + d / 2 + 0.095], [x - w * 0.45, h - 0.13, z + d / 2 + 0.095], 0.082);
  // Broken courses and overflow stains are deliberately sparse at touchline distance.
  for (let i = 0; i < Math.floor(w * 1.5); i++) {
    const u = ((((i * 73 + Math.floor(x * 17)) % 101) + 101) % 101) / 101;
    const v = ((((i * 53 + Math.floor(z * 31)) % 97) + 97) % 97) / 97;
    const px = x + (u - 0.5) * (w - 0.75),
      py = 0.39 + Math.floor((v * (h - 0.65)) / 0.21) * 0.21,
      front = z + d / 2 + 0.008;
    s.line(0xb6a58e, [px, py, front], [px + 0.33, py, front]);
    s.line(0x958879, [px + 0.12, py, front], [px + 0.12, py + 0.13, front]);
  }
}
export function perimeterLights(s: GroundScenery, g: GroundSnapshot) {
  if (g.indoor || !(g.light === "floodlights" || g.setting === "academy" || g.setting === "tournament")) return;
  for (const [x, h, z] of floodlightMasts(g)) {
    const towards = -Math.sign(z);
    s.rod(steel, [x, 0, z], [x, h, z], .15);
    s.box(steel, x, h - .16, z, 1.72, .11, .21);
    for (const lamp of [-.54, 0, .54]) {
      s.box(0x4c585c, x + lamp, h, z, .49, .39, .26, towards * .37);
      s.solid(g.light === "floodlights" ? "lamp" : "box", 0xfff1d6,
        x + lamp, h - .055, z + towards * .127, .43, .315, .024, towards * .37);
    }
  }
}
export function civicLandmark(s: GroundScenery, g: GroundSnapshot, random: () => number, localFacilities = false) {
  const [wall, roof, paint, leaf] = siteColors(g),
    W = g.widthM / 2,
    L = g.lengthM / 2;
  const x = (random() - 0.5) * L * 0.8,
    z = -W - (g.indoor ? 15 : 11),
    span = Math.max(18, L * 0.78);
  switch (g.landmarkKind) {
    case "arches": {
      // Open, ringed masonry spans leave sky and trees visible through the railway viaduct.
      s.shade(x, z, 33, 5.9);
      s.box(0xa7a18b, x + 0.35, -0.014, z + 1.4, 33, 0.056, 5.2);
      for (let i = -2; i <= 2; i++) {
        const cx = x + i * 5.4;
        s.solid("brick",wall, cx - 2.7, 1.55, z, 1.05, 3.1, 2.3);
        for (let k = 0; k < 11; k++) {
          const angle = ((k + 0.5) * Math.PI) / 11;
          s.box(
            k % 2 ? wall : 0xaf927a,
            cx + 2.7 * Math.cos(angle),
            2.25 + 2.05 * Math.sin(angle),
            z,
            0.84,
            0.59,
            2.4,
            0,
            0,
            angle + Math.PI / 2,
          );
        }
        s.solid("brick",wall, cx, 4.72, z, 5.42, 0.95, 2.38);
      }
      s.solid("brick",wall, x + 13.5, 1.55, z, 1.05, 3.1, 2.3);
      s.box(roof, x, 5.28, z, 28, 0.2, 2.65);
      s.box(steel, x, 5.87, z + 1.1, 28, 0.09, 0.085);
      for (let i = 0; i < 22; i++) s.box(steel, x - 13.6 + i * 1.3, 5.59, z + 1.1, 0.055, 0.65, 0.055);
      break;
    }
    case "bridge": {
      s.box(roof, x, 3.7, z, span + 11, 0.65, 3.2);
      for (const k of [-1, 1]) s.box(wall, x + k * span * 0.38, 1.8, z, 1.4, 3.6, 2.7);
      for (const depth of [z - 1.4, z + 1.4])
        for (let i = 0; i < 6; i++) {
          const a = x - span / 2 + (span * i) / 6,
            b = a + span / 6,
            m = (a + b) / 2;
          s.rod(paint, [a, 4, depth], [m, 6.35, depth], 0.22);
          s.rod(paint, [m, 6.35, depth], [b, 4, depth], 0.22);
          s.rod(paint, [a, 6.35, depth], [b, 6.35, depth], 0.18);
        }
      break;
    }
    case "tower": {
      const h = 11;
      s.box(wall, x, h * 0.46, z, 3.5, h * 0.92, 3.6);
      s.box(roof, x, h - 0.45, z, 4.1, 0.4, 4.1);
      s.solid("cone", roof, x, h + 0.55, z, 4.8, 2.1, 4.8, 0, Math.PI / 4);
      for (let k = 0; k < 3; k++) s.box(window, x, 3 + k * 2.3, z + 1.82, 0.67, 1.3, 0.07);
      break;
    }
    case "sheds": {
      if (localFacilities && (g.groundId.startsWith("ground/england/irwell/") || g.groundId.startsWith("ground/brazil/mooca/"))) {
        workshopFront(s, x, z, g.country === "brazil");
        break;
      }
      for (let i = -2; i <= 2; i++) {
        const px = x + i * 5.9;
        hallBlock(s, px, z, 5.65, 5, 2.7 + (i % 2) * 0.2, wall, roof);
        s.box(paint, px, 1.08, z + 2.53, 2.75, 2.15, 0.16);
        for (let slat = 0; slat < 9; slat++) s.box(roof, px, 0.27 + slat * 0.2, z + 2.62, 2.45, 0.04, 0.055);
        s.box(0xb6b5a2, px - 0.3, 3.16, z, 5.64, 0.19, 2.45, -0.3);
        s.box(0x94a59c, px - 0.3, 3.03, z + 1.09, 5.55, 0.43, 0.12);
        if (i % 2 === 0) {
          s.rod(roof, [px + 1.7, 2.7, z - 0.7], [px + 1.7, 4.15, z - 0.7], 0.24);
          s.box(0x757c72, px + 1.7, 4.18, z - 0.7, 0.42, 0.1, 0.42);
        }
      }
      break;
    }
    case "trees":
      for (let i = -5; i <= 5; i++) tree(s, x + i * 3.5, z - random() * 5, 6 + random() * 5, leaf, random() - 0.5);
      break;
    case "flats":
      for (let i = -1; i <= 1; i++) {
        const px = x + i * 9.1,
          h = 7 + random() * 4;
        hallBlock(s, px, z, 8, 6, h, wall, roof, false);
        windows(s, px, z + 3.03, 7.7, h, 3);
        for (let storey = 1; storey <= 3; storey++)
          s.box(paint, px + 2.7, storey * (h / 3) - 1.5, z + 3.6, 2.1, 0.21, 1.2);
        s.solid("post", roof, px - 2.1, h + 0.72, z + 0.4, 1.05, 1.25, 1.05);
      }
      break;
    case "ridge":
      for (let i = -2; i <= 2; i++)
        s.solid(
          "crown",
          i % 2 ? 0x7f937d : 0x859980,
          x + i * 20,
          0,
          z - 20 - random() * 7,
          45,
          12 + random() * 12,
          17,
          0,
          random() * 0.3,
        );
      break;
    case "courtyard":
      for (const i of [-1, 0, 1]) {
        const px = x + i * 9;
        hallBlock(s, px, z - (i === 0 ? 3 : 0), 8.8, 4, 4.6, wall, roof);
        for (let j = -1; j <= 1; j++)
          s.box(
            j === 0 ? paint : window,
            px + j * 2.3,
            1.42,
            z - (i === 0 ? 3 : 0) + 2.03,
            1.28,
            j === 0 ? 2.8 : 1.2,
            0.08,
          );
        s.box(paint, px, 3, z - (i === 0 ? 3 : 0) + 2.6, 7, 0.12, 1.2, -0.16);
      }
      break;
    case "pavilion":
      hallBlock(s, x, z, 12, 6, 3.6, wall, roof);
      windows(s, x, z + 3.04, 9, 3.45, 1);
      s.box(roof, x, 2.8, z + 4.35, 13, 0.19, 2.8, 0.07);
      for (const k of [-1, 0, 1]) s.rod(steel, [x + k * 5.85, 0, z + 5.45], [x + k * 5.85, 2.68, z + 5.45], 0.14);
      break;
    case "cranes":
      for (const k of [-1, 1]) {
        const px = x + k * 7,
          h = 9.8 + 2 * k;
        s.rod(roof, [px, 0, z], [px, h, z], 0.57);
        s.rod(wall, [px - 4, h - 1, z], [px + 9, h + 0.5, z], 0.45);
        s.rod(roof, [px, h + 1.4, z], [px + 8, h + 0.4, z], 0.1);
        s.box(paint, px - 0.65, h - 0.45, z, 0.95, 0.87, 1.1);
        s.line(steel, [px + 7, h + 0.1, z], [px + 7, h - 2.7, z]);
      }
      break;
    case "steps":
      for (let i = 0; i < 7; i++)
        s.box(i % 2 ? wall : 0xa5a395, x, (i + 1) * 0.25, z - i * 0.79, span, (i + 1) * 0.5, 1.01);
      for (const dir of [-1, 1])
        s.rod(steel, [x + dir * span * 0.41, 0.8, z + 1], [x + dir * span * 0.41, 4.45, z - 5], 0.09);
      break;
    case "louvres":
      hallBlock(s, x, z, 17, 5, 5.5, wall, roof, false);
      for (let i = 0; i < 32; i++) s.box(paint, x - 8 + i * 0.51, 3.5, z + 2.86, 0.27, 3.2, 0.53, 0, -0.42);
      break;
  }
  if (!g.indoor && g.landmarkKind !== "ridge") {
    for (const dir of [-1, 1]) {
      const px = dir * (L * 0.87 + 6),
        far = -W - 17 - random() * 4;
      if (g.setting === "street" || g.setting === "academy") {
        hallBlock(s, px, far, 9.2, 5, 4.5, wall, roof, g.palette !== "concrete");
        windows(s, px, far + 2.53, 8.1, 4.4, 2);
        s.rod(steel, [px + 1, 4.6, far], [px + 1, 6.2, far], 0.06);
      } else tree(s, px, far, 6.5 + random() * 3, leaf);
    }
  }
}
