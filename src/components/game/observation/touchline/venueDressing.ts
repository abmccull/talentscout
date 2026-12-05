import * as T from "three";
import type { GroundSnapshot } from "@/engine/world/observationGroundTypes";
import { observationPitchGeometry } from "@/engine/world/observationPitchGeometry";
import { GroundScenery } from "./groundScenery";
import { hallRoofHeight } from "./groundLighting";
import { hallBlock, siteColors, tree } from "./groundArchitecture";
import { academyBench, isFerryCommunityField, isIsarbogenBowl, standDimensions, audienceSeats, standingPlaces, hasSidelineGrandstand, isTimberStand, stadiumAudienceSeats } from "./sidelinePlaces";
import type { SidelineActor } from "./sidelineDirection";

const metal = 0x6a746d,
  wood = 0x9c896a,
  pale = 0xc1c0a9;
function bench(s: GroundScenery, x: number, z: number, w = 2.5) {
  s.shade(x + 0.1, z + 0.02, w + 0.75, 1.1);
  for (const d of [-1, 1]) s.box(metal, x + d * w * 0.37, 0.21, z, 0.12, 0.42, 0.48);
  s.box(wood, x, 0.46, z, w, 0.11, 0.48);
  s.box(wood, x, 0.81, z - 0.24, w, 0.27, 0.07);
}
function rail(s: GroundScenery, x: number, z: number, w: number, h = 1) {
  s.rod(metal, [x - w / 2, h, z], [x + w / 2, h, z], 0.065);
  const count = Math.ceil(w / 2.5);
  for (let i = 0; i <= count; i++)
    s.rod(metal, [x - w / 2 + (w * i) / count, 0.015, z], [x - w / 2 + (w * i) / count, h, z], 0.068);
}
function dugout(s: GroundScenery, x: number, z: number, w: number, paint: number) {
  bench(s, x, z, w - 0.5);
  s.box(paint, x, 1.08, z - 0.68, w, 0.89, 0.12);
  for (const side of [-1, 1])
    s.rod(metal, [x + side * w * 0.48, 0.02, z + 0.45], [x + side * w * 0.48, 2, z + 0.45], 0.078);
  s.box(paint, x, 1.97, z - 0.07, w + 0.2, 0.14, 1.45, 0.08);
}
function tent(s: GroundScenery, x: number, z: number, w: number, color: number) {
  s.shade(x + 0.2, z, w * 1.35, w * 1.3);
  for (const dx of [-1, 1])
    for (const dz of [-1, 1])
      s.rod(
        metal,
        [x + dx * w * 0.43, 0.03, z + dz * w * 0.43],
        [x + dx * w * 0.43, 2.08, z + dz * w * 0.43],
        0.071,
      );
  s.solid("cone", color, x, 2.5, z, w * 1.35, 0.95, w * 1.35, 0, Math.PI / 4);
  s.box(color, x, 2.02, z, w, 0.2, w);
}
function trainingGate(s: GroundScenery, x: number, z: number, w: number) {
  for (const side of [-1, 1]) s.rod(pale, [x + (side * w) / 2, 0.1, z], [x + (side * w) / 2, 0.85, z], 0.07);
  s.rod(pale, [x - w / 2, 0.85, z], [x + w / 2, 0.85, z], 0.07);
}
function meshFence(s: GroundScenery, start: [number, number], end: [number, number], h: number, base: number) {
  const [ax, az] = start,
    [bx, bz] = end,
    d = Math.hypot(bx - ax, bz - az),
    dx = (bx - ax) / d,
    dz = (bz - az) / d;
  for (let u = 0; u <= d; u += 2.8)
    s.rod(metal, [ax + u * dx, base, az + u * dz], [ax + u * dx, h, az + u * dz], 0.068);
  s.rod(metal, [ax, h, az], [bx, h, bz], 0.055);
  for (let u = -(h - base); u < d; u += 0.64) {
    const a = Math.max(0, u),
      b = Math.min(d, u + h - base);
    for (const mirror of [false, true]) {
      const ay = mirror ? h - (a - u) : base + (a - u),
        by = mirror ? h - (b - u) : base + (b - u);
      s.line(0x778779, [ax + a * dx, ay, az + a * dz], [ax + b * dx, by, az + b * dz]);
    }
  }
}
export function enclosePitch(s: GroundScenery, g: GroundSnapshot) {
  if (g.enclosure === "open" || g.enclosure === "hall") return;
  const { halfLength, halfWidth, barrier, goalHalfWidth } = observationPitchGeometry(g);
  const bz = -(barrier ? barrier.halfWidth + .075 : halfWidth + 2.2);
  const ex = barrier ? barrier.halfLength + .075 : halfLength + 2.2;
  const [wall, , paint] = siteColors(g),
    base = barrier?.height ?? 0;
  if (base) {
    // The low board on the camera side shows the return wall without covering the players.
    for (const sign of [-1, 1])
      s.box(g.enclosure === "boards" ? paint : wall, 0, base / 2, sign * bz, 2 * ex, base, 0.15);
    // End-wall opening is always the actual goal mouth, including street courts with rebound boards.
    for (const side of [-1, 1])
      for (const flank of [-1, 1]) {
        const segment = -bz - goalHalfWidth;
        s.box(wall, side * ex, base / 2, flank * (goalHalfWidth + segment / 2), 0.15, base, segment);
      }
  }
  if (g.enclosure === "mesh" || g.enclosure === "boards") {
    meshFence(s, [-ex, bz], [ex, bz], g.setting === "street" ? 3.25 : 2.4, base);
    for (const end of [-1, 1])
      meshFence(s, [end * (ex + 1.7), bz], [end * (ex + 1.7), -bz], g.setting === "street" ? 3.25 : 2.4, base);
  }
}
function hallInterior(s: GroundScenery, g: GroundSnapshot, h: number, paint: number, localFacilities: boolean) {
  type Point = [number, number, number];
  const { barrier } = observationPitchGeometry(g);
  if (!barrier) return;
  const L = barrier.halfLength, W = barrier.halfWidth;
  const positions: number[] = [],
    colors: number[] = [];
  const quad = (a: Point, b: Point, c: Point, d: Point, hex: number) => {
    const color = new T.Color(hex);
    for (const v of [a, b, c, a, c, d]) {
      positions.push(...v);
      colors.push(color.r, color.g, color.b);
    }
  };
  for (const sign of [-1, 1]) {
    // Inward faces remain visible across the hall. Cameras behind a wall see through its back.
    const wall = (x1: number, x2: number, y1: number, y2: number, inset: number, color: number) => {
      const z = sign * (W - inset),
        a: Point = [x1, y1, z],
        b: Point = [x2, y1, z],
        c: Point = [x2, y2, z],
        d: Point = [x1, y2, z];
      if (sign < 0) quad(a, b, c, d, color);
      else quad(b, a, d, c, color);
    };
    const end = (z1: number, z2: number, y1: number, y2: number, inset: number, color: number) => {
      const x = sign * (L - inset),
        a: Point = [x, y1, z1],
        b: Point = [x, y1, z2],
        c: Point = [x, y2, z2],
        d: Point = [x, y2, z1];
      if (sign > 0) quad(a, b, c, d, color);
      else quad(b, a, d, c, color);
    };
    wall(-L, L, 0, h, -.002, 0xcfc6b2);
    wall(-L, L, 0.04, 1.51, 0, paint);
    const timber = g.groundId === "ground/england/bow/hall";
    if (localFacilities && sign < 0 && (timber || g.groundId === "ground/brazil/jardim/hall")) {
      // Flush perforated panels in Bow, contrasting horizontal ventilators at the Jardim school.
      // Directly colour the interior wall so the hall's rebound plane stays exact.
      for (let bay = -3; bay <= 3; bay++) {
        const x = bay * g.lengthM / 8, w = g.lengthM / 8 - .19;
        wall(x - w / 2, x + w / 2, 2.86, 3.73, 0, timber ? 0xbc9b70 : 0x799c99);
        if (timber) {
          for (const side of [-1, 1]) {
            const joint = x + side * w * .24;
            wall(joint - .035, joint + .035, 2.86, 3.73, .001, 0x806950);
          }
        } else {
          for (let row = -1; row <= 1; row++) {
            const lower = 3.23 + row * .23;
            wall(x - w / 2, x + w / 2, lower, lower + .105, .001, 0xc8d6c1);
          }
        }
      }
    }
    end(-W, W, 0, h, -.002, 0xcac2b1);
    end(-W, W, 0.04, 1.51, 0, paint);
    for (let x = -L + 1.5; x < L - 1; x += 3.6) {
      wall(x, x + 0.13, 1.54, h, 0.059, 0xb4b6a3);
      wall(x + 0.18, Math.min(x + 3.08, L - 0.08), h * 0.67, h * 0.87, 0.068, 0x8f9f99);
      wall(x + 0.26, Math.min(x + 3, L - 0.1), h * 0.7, h * 0.85, 0.085, 0xd6dbca);
    }
    for (let z = -W + 1.1; z < W - 0.9; z += 3.5) {
      end(z, z + 0.085, 1.56, h - 0.18, 0.085, 0xb2b4a3);
      end(z + 0.18, Math.min(z + 2.8, W - 0.2), h * 0.71, h * 0.86, 0.11, 0xc6caba);
    }
  }
  // The roof liner also uses inward-facing polys; there is no outdoor horizon in a futsal clip.
  quad([-L, h + 0.8, -W], [L, h + 0.8, -W], [L, h + 0.8, W], [-L, h + 0.8, W], 0xbbbcad);
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const shell = new T.Mesh(geo, new T.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  shell.name = "Indoor hall enclosure";
  s.group.add(shell);
}
function indoorHall(s: GroundScenery, g: GroundSnapshot, paint: number, localFacilities: boolean) {
  const L = g.lengthM / 2,
    W = g.widthM / 2,
    z = -W - 3,
    h = hallRoofHeight(g);
  hallInterior(s, g, h, paint, localFacilities);
  // Rails and structural bays clear the runoff, goals and touchlines.
  s.box(0xbbc4bd, 0, h - 0.45, z, g.lengthM + 7, 0.85, 0.26);
  for (const side of [-1, 1]) {
    for (const flank of [-1, 1])
      s.rod(metal, [side * (L + 3.48), 0.04, flank * (W + 2.8)], [side * (L + 3.48), h, flank * (W + 2.8)], 0.14);
  }
  for (let x = -L - 2.5; x < L + 3; x += 4.2) {
    s.box(0x84968b, x, h * 0.68, z, 4.03, 1.87, 0.12);
    s.box(0xd8d8c2, x, h * 0.68, z + 0.075, 3.87, 1.45, 0.03);
    s.rod(metal, [x, -0.025, z + 0.16], [x, h, z + 0.16], 0.155);
    const ridge = h + (g.layout === "futsal-truss" ? 1.15 : 0.65);
    for (const side of [-1, 1]) {
      const edge = side * (W + 3);
      s.rod(metal, [x, h, edge], [x, ridge, 0], 0.18);
      if (g.layout === "futsal-truss") {
        s.rod(metal, [x, h - 0.6, edge], [x, h - 0.6, 0], 0.11);
        for (let j = 0; j < 4; j++)
          s.rod(
            metal,
            [x, h - 0.6, (edge * j) / 4],
            [x, ridge - ((ridge - h) * (j + 1)) / 4, (edge * (j + 1)) / 4],
            0.068,
          );
      }
    }
    for (const flank of [-1,1]) {
      const lane = flank * W * .5;
      s.box(0x808b87, x, h - .24, lane, 1.68, .12, .43);
      s.solid("lamp", 0xfff7e3, x, h - .31, lane, 1.55, .035, .33);
    }
  }
  if (g.layout === "futsal-balcony") {
    s.box(0xbcb7a3, 0, 2.7, z + 0.95, g.lengthM + 5, 0.32, 1.94);
    rail(s, 0, z + 1.94, g.lengthM + 5, 3.71);
  } else if (g.layout === "futsal-school") {
    for (let j = 0; j < 4; j++) {
      const x = -5 + j * 2.1;
      s.box(wood, x - 0.7, 1.26, z + 0.23, 0.11, 2.52, 0.18);
      s.box(wood, x + 0.7, 1.26, z + 0.23, 0.11, 2.52, 0.18);
      for (let r = 0; r < 8; r++) s.box(wood, x, 0.3 + r * 0.28, z + 0.28, 1.4, 0.08, 0.12);
    }
    for (const x of [-L * 0.7, L * 0.7]) bench(s, x, z + 1);
  } else for (const side of [-1, 1]) dugout(s, side * L * 0.57, z + 1.18, 3.6, paint);
  for (const side of [-1, 1]) {
    s.box(0x637a72, side * (L - 1), 1.15, z + 0.21, 1.6, 2.3, 0.12);
    s.box(0xc9d0bf, side * (L - 1), 1.55, z + 0.29, 0.79, 0.48, 0.03);
  }
}
function grandstand(s: GroundScenery, g: GroundSnapshot, x: number, z: number, paint: number, localFacilities: boolean) {
  const len = standDimensions(g).length;
  const timber = localFacilities && isTimberStand(g);
  const brick = localFacilities && g.setting === "academy" && g.groundId === "ground/england/bow/campus";
  s.shade(x + 0.22, z - 0.9, len + 5, 8);
  for (let row = 0; row < 4; row++) {
    const y = 0.27 + row * 0.36,
      bz = z - row * 0.75;
    s.box(0x9a9c8e, x, y / 2, bz, len, y, 0.82);
    if (timber) {
      for (const bank of [-1, 1])
        s.box(0xbf956a, x + bank * len * .27, y + .12, bz, len * .43, .14, .49);
    } else {
      for (let i = 0; i < Math.floor(len / 1.15); i++)
        s.box(paint, x - len / 2 + 0.55 + i * 1.15, y + 0.12, bz, 0.74, 0.13, 0.43);
    }
  }
  if (timber) {
    for (const bay of [-1, -.5, 0, .5, 1]) {
      const px = x + bay * len * .46;
      s.box(0x86694f, px, 1.75, z-2.84, .21, 3.5, .20);
      s.rod(0xa18460, [px, 2.09, z-2.84], [px, 3.40, z-.52], .16);
    }
    s.box(0x647365, x, 3.50, z-1.05, len+1, .19, 4.08, .09);
    s.box(0xac855e, x, 3.21, z+.92, len+1, .30, .14);
    return;
  }
  if (brick) {
    s.solid("brick", 0x986953, x, 1.17, z-2.94, len+.12, 2.34, .35);
    for (const bay of [-1, -.5, 0, .5, 1]) {
      const px = x + bay * len * .46;
      s.box(0x65777a, px, 2.35, z-2.78, .12, 2.20, .15);
      s.rod(0x526366, [px, 2.55, z-2.78], [px, 3.33, z+.84], .10);
    }
    s.box(0x7c8682, x, 3.43, z-1.03, len+.6, .14, 3.92, -.055);
    return;
  }
  if (g.stand === "covered") {
    s.box(0x63786d, x, 3.5, z - 1.18, len + 1.2, 0.18, 4.1, -0.09);
    for (const dx of [-1, 0, 1])
      s.rod(metal, [x + dx * len * 0.46, 0, z - 2.9], [x + dx * len * 0.46, 3.8, z - 2.9], 0.16);
  }
}
function leagueGround(s: GroundScenery, g: GroundSnapshot, paint: number, random: () => number, crowdBudget = Infinity) {
  const L = g.lengthM / 2,
    W = g.widthM / 2,
    large = g.layout === "stadium-bowl",
    covered = g.layout !== "stadium-touchline";
  const rows = large ? 12 : covered ? 8 : 5,
    deck = large ? 2 : 1;
  // End stands turn the corner onto the touchline. A near-side break is the camera gantry.
  for (const orientation of ["far", "left", "right", "near"] as const) {
    const end = orientation === "left" || orientation === "right",
      near = orientation === "near";
    if (!covered && end) continue;
    const half = end ? W : L,
      extent = near ? 0.43 : 1,
      offSign = orientation === "left" ? -1 : 1;
    const sections = large ? 6 : 4;
    for (let section = 0; section < sections; section++) {
      if (near && (section === sections / 2 || section === sections / 2 - 1)) continue;
      const cent = -half + (2 * half * (section + 0.5)) / sections,
        len = (half * 2) / sections - 1.25;
      for (let tier = 0; tier < deck; tier++)
        for (let r = 0; r < rows; r++) {
          const offset = 4.5 + tier * (rows * 0.79 + 1.9) + r * 0.79,
            height = 0.42 + tier * (rows * 0.34 + 2.15) + r * 0.34;
          const x = end ? offSign * (L + offset) : cent,
            z = end ? cent : (near ? 1 : -1) * (W + offset);
          s.box(0x9d9f92, x, height * 0.5, z, end ? 0.85 : len, height, end ? len : 0.85);
          if (r % 2 === 0)
            s.box(paint, x, height + 0.085, z, end ? 0.4 : len - 0.29, 0.16, end ? len - 0.29 : 0.4);
          if (g.crowd > 250 && !near && (section + tier + r) % 2 === 0) {
            const people = Math.min(crowdBudget, 9, Math.round((len / 1.6) * Math.min(1, g.crowd / 1900)));
            crowdBudget -= people;
            for (let j = 0; j < people; j++) {
              const along = (j / (people || 1) - 0.43) * len,
                px = x + (end ? 0 : along),
                pz = z + (end ? along : 0),
                body = 0.48 + random() * 0.12;
              s.solid(
                "oval",
                [0x627371, 0x8d7d67, 0x8f8e81, 0x53666c][Math.floor(random() * 4)],
                px,
                height + 0.43,
                pz,
                0.43,
                body,
                0.33,
              );
              s.solid("oval", 0xb79c82, px, height + 0.79, pz, 0.2, 0.21, 0.2);
            }
          }
        }
      if (covered) {
        const edge = 4.5 + rows * 0.79 * deck + 2.4,
          top = rows * 0.34 * deck + deck * 2.1 + 1.2,
          cx = end ? offSign * (L + edge - 3.3) : cent,
          cz = end ? cent : (near ? 1 : -1) * (W + edge - 3.3);
        s.box(0x637371, cx, top, cz, end ? 8.8 : len + 0.42, 0.25, end ? len + 0.42 : 8.8);
        for (const k of [-1, 1]) {
          const dx = end ? offSign * 3.7 : k * (len * 0.45),
            dz = end ? k * (len * 0.45) : (near ? 1 : -1) * 3.7;
          s.rod(metal, [cx + dx, 0, cz + dz], [cx + dx, top, cz + dz], 0.24);
        }
      }
      if (near && extent < 1) s.shade(cent, W + 7, len + 1, 8);
    }
  }
}
/** Activities live outside the runoff. The touchline reads differently even in the
 * tight lens, and the existing instanced geometry keeps these small details cheap. */
function dressTouchline(s: GroundScenery, g: GroundSnapshot, paint: number, random: () => number) {
  const edge = -g.widthM / 2;
  const flank = random() < .5 ? 1 : -1;
  const x = flank * g.lengthM * .18;
  const z = edge - 1.55;
  const bag = (at: number, depth: number, color: number) => {
    s.shade(at, depth, .75, .43);
    s.solid("oval", color, at, .16, depth, .62, .32, .31);
    for (const side of [-1, 1]) s.rod(0x454b45, [at + side * .15, .27, depth], [at, .37, depth], .026);
  };
  if (g.setting === "academy" || g.setting === "training") {
    if (g.setting === "academy") {
      // Two dugout technical areas face the same touchline, clear of the assistants' run.
      for (const side of [-1, 1]) {
        const centre = side * g.lengthM * .19;
        for (let dx = -3; dx <= 3; dx += .84) s.box(0xdcdaca, centre + dx, .024, edge - 1.12, .36, .008, .067);
        for (const end of [-1, 1]) s.box(0xdcdaca, centre + end * 3.32, .024, z, .065, .008, .72);
      }
    } else {
      // Spare stacked marker saucers and the waiting group’s ball rack.
      for (let i = 0; i < 5; i++) s.solid("cone", 0xde8c41, x, .045 + i * .039, z, .35, .105, .35);
      for (let i = 0; i < 3; i++) s.solid("oval", 0xe4dac4, x + .65 + i * .23, .15, z - .15, .23, .23, .23);
    }
    bag(x + 1.86, z - .4, 0x323f4c);
    return;
  }
  if (g.setting === "futsal" || g.setting === "tournament") {
    // Timekeeper's table and two folding seats, front clear for substitutions.
    const away = g.indoor ? z - .25 : z - 1.2;
    s.box(0xa69a7e, x, .74, away, 1.62, .072, .63);
    for (const end of [-1, 1]) {
      s.rod(0x65665e, [x + .56 * end, .03, away - .22], [x + .56 * end, .7, away + .23], .045);
      s.rod(0x65665e, [x + .56 * end, .03, away + .25], [x + .56 * end, .7, away - .22], .045);
      s.box(paint, x + end * .45, .41, away - .65, .41, .09, .4);
      s.box(paint, x + end * .45, .64, away - .83, .42, .35, .065);
    }
    s.box(0xeee9d6, x + .39, .79, away + .035, .3, .02, .2, 0, .18);
    s.box(0x4a5651, x - .21, .87, away, .45, .19, .12, -.18);
    return;
  }
  if (g.setting === "street" && g.subRegionName === "São Paulo") {
    // A tiled court entrance and the shaded gallery outside the gate.
    const depth = edge - 3.85;
    for (let i = 0; i < 3; i++) s.box(i === 2 ? paint : 0xac9c82, x, .12 + i * .18, depth - i * .38, 5, .24 + i * .36, .67);
    for (const end of [-1, 1]) s.rod(metal, [x + end * 2.45, .48, depth - .55], [x + end * 2.45, 3.1, depth - .55], .069);
    s.box(0xb79570, x, 3.1, depth - .8, 5.35, .075, 1.7, -.15);
    s.box(paint, x, 2.9, depth + .03, 5.35, .28, .043);
  } else if (g.setting === "street" && g.subRegionName === "London") {
    // A pedestrian cut-through by the cage; cycle hoops sit on the paved apron.
    const depth = edge - 3.65;
    s.box(0x85827a, x, -.022, depth, 6.1, .055, 1.42);
    for (let i = 0; i < 3; i++) {
      const px = x - 1.55 + i * 1.35;
      for (const end of [-1, 1]) s.rod(metal, [px + end * .34, 0, depth], [px + end * .34, .64, depth], .055);
      s.rod(metal, [px - .34, .64, depth], [px - .26, .74, depth], .055);
      s.rod(metal, [px -.26, .74, depth], [px + .26, .74, depth], .055);
      s.rod(metal, [px + .26, .74, depth], [px + .34, .64, depth], .055);
    }
  } else if (g.setting === "grassroots" || g.setting === "park") {
    bag(x, z, 0x5c5751);
    bag(x + .94, z - .33, 0x344b55);
    if (g.setting === "grassroots") {
      s.box(0x879c98, x - .83, .23, z, .47, .45, .34);
      s.box(0xddd9c9, x - .83, .46, z, .5, .06, .37);
    }
  }
}

export function dressVenue(s: GroundScenery, g: GroundSnapshot, random: () => number,
  foreground: readonly SidelineActor[] = [], localFacilities = false, directed = false, bookedSideline = false) {
  const L = g.lengthM / 2,
    W = g.widthM / 2,
    z = -W - 3.5,
    [wall, roof, paint, leaf] = siteColors(g);
  if (g.indoor) {
    indoorHall(s, g, paint, localFacilities);
  } else {
    if (g.layout.startsWith("stadium-")) leagueGround(s, g, paint, random, bookedSideline ? Math.max(0, g.crowd - 112) : Infinity);
    else if (g.stand === "covered" || g.stand === "terrace") grandstand(s, g, standDimensions(g).x, standDimensions(g).z, paint, localFacilities);
    else if (g.stand === "rail") rail(s, 0, z, g.lengthM * 0.8);
    switch (g.layout) {
      case "academy-bowl":
        if (directed && isIsarbogenBowl(g)) {
          const awayBench = academyBench(g, true);
          bench(s, awayBench.x, awayBench.z, 5.3);
        }
        dugout(s, academyBench(g).x, academyBench(g).z, 7, paint);
        hallBlock(s, -L * 0.6, z - 5.3, 10.4, 4.5, 3.3, wall, roof, false);
        break;
      case "academy-terrace":
        for (const k of [-1, 1]) dugout(s, k * L * 0.71, z - 1.5, 4.2, paint);
        break;
      case "academy-rail":
        hallBlock(s, -L * 0.45, z - 2.4, 12, 4, 2.7, wall, roof, true);
        bench(s, L * 0.42, z - 1, 5);
        break;
      case "training-grid":
        for (let i = 0; i < 8; i++) {
          const x = -8 + i * 1.9;
          s.solid("cone", 0xd7894d, x, 0.13, z, 0.32, 0.27, 0.32);
          if (i % 3 === 0) trainingGate(s, x, z - 2, 1.65);
        }
        dugout(s, L * 0.62, z, 3.7, paint);
        break;
      case "training-lane":
        for (let i = 0; i < 6; i++) {
          const x = -L * 0.63 + i * 2.4;
          s.rod(0xe5b15b, [x, 0.025, z - 1.5], [x, 1.54, z - 1.5], 0.052);
          s.box(metal, x, 0.04, z - 1.5, 0.34, 0.08, 0.34);
        }
        trainingGate(s, L * 0.55, z - 1, 2.2);
        break;
      case "training-bank":
        s.solid("crown", 0x86956b, -L * 0.24, -1.25, z - 4, 25, 5, 9);
        trainingGate(s, L * 0.51, z, 2.7);
        tree(s, -L * 0.72, z - 4.1, 5.2, leaf);
        break;
      case "festival-corridor":
        for (let i = -1; i <= 1; i++) tent(s, i * 6.2, z - 1.25, 4.15, i % 2 ? paint : 0xd9cdb1);
        break;
      case "festival-overflow":
        tent(s, -L * 0.57, z - 1.15, 4, paint);
        for (let i = 0; i < 3; i++) bench(s, i * 3.1, z - 1.3);
        break;
      case "festival-final":
        tent(s, -L * 0.61, z, 4.7, paint);
        tent(s, -L * 0.84, z - 1.2, 4.25, 0xc9bc9f);
        for (const side of [-1, 1]) {
          s.rod(metal, [side * L * 0.68, 0, z], [side * L * 0.68, 4.7, z], 0.075);
          s.box(0xd4a35c, side * L * 0.68 + 0.29, 3.59, z, 0.56, 2, 0.04);
        }
        break;
      case "street-cage":
        for (const end of [-1, 1]) {
          bench(s, end * L * 0.71, z - 1);
          s.box(paint, end * L * 0.78, 0.28, z - 2.3, 1.4, 0.56, 0.81);
        }
        break;
      case "street-square":
        for (let i = 0; i < 4; i++)
          s.box(i % 2 ? wall : paint, -L * 0.62 + 0.16 * i, 1.6 + i * 0.22, z - 1, 3.35 - 0.38 * i, 0.3, 0.21);
        bench(s, L * 0.65, z);
        break;
      case "street-lane":
        for (const side of [-1, 1]) {
          hallBlock(s, side * L * 0.52, z - 2, 8.2, 3.1, 2.9, wall, roof, false);
          for (let j = -1; j <= 1; j++)
            s.box(0x7c8980, side * L * 0.52 + j * 2.5, 1.1, z - 0.41, 1.69, 2.2, 0.085);
        }
        break;
      case "park-meadow":
        for (let i = -2; i <= 2; i++) tree(s, i * 5, z - 3 - random() * 3, 4 + random() * 2.5, leaf);
        bench(s, -L * 0.7, z);
        break;
      case "park-crossfield":
        s.box(0xb4aa8d, 0, -0.003, z - 1.55, g.lengthM + 15, 0.035, 1.55, 0, 0.085);
        for (const end of [-1, 1]) {
          bench(s, end * L * 0.49, z - 2.5);
          tree(s, end * L * 0.71, z - 5, 5, leaf);
        }
        break;
      case "park-oval":
        for (let i = 0; i < 4; i++) s.arc(0xac9e85, 0, 0, W + 3.1 + i * 0.66, Math.PI, 2 * Math.PI, 0.17);
        tree(s, -L * 0.67, z - 4, 6.5, leaf);
        break;
      case "grassroots-rope":
        for (let x = -L * 0.83; x < L * 0.84; x += 2.5) {
          s.box(wood, x, 0.56, z, 0.09, 1.12, 0.09);
          s.line(pale, [x, 0.96, z], [x + 1.25, 0.82, z]);
          s.line(pale, [x + 1.25, 0.82, z], [x + 2.5, 0.96, z]);
        }
        hallBlock(s, -L * 0.47, z - 3.3, 6.7, 3.6, 2.3, wall, roof);
        break;
      case "grassroots-bank":
        s.solid("crown", 0x81915e, -L * 0.48, -0.9, z - 2, 21, 4.6, 8);
        bench(s, -L * 0.62, z, 3.5);
        break;
      case "grassroots-yard":
        dugout(s, -L * 0.49, z - 2.45, 4.4, paint);
        hallBlock(s, -L * 0.74, z - 4.3, 4.6, 3, 2.1, wall, roof);
        break;
    }
  }
  dressTouchline(s, g, paint, random);
  const jackets = [0x606f66, 0x937965, 0x697d82, 0xc4b495, 0x84665a, 0x757686];
  const skins = [0xd0aa86, 0xb08366, 0x8d6655, 0x77584b];
  const publicCast = foreground.filter(person => ["parent", "supporter", "onlooker"].includes(person.role)).length;
  const pilotStand = directed && (isIsarbogenBowl(g) || isFerryCommunityField(g));
  const assignedStand = bookedSideline && hasSidelineGrandstand(g);
  const audienceCount = Math.min(112, g.crowd) - publicCast;
  const stadium = bookedSideline && g.layout.startsWith("stadium-");
  const bookedSeats = stadium && audienceCount > 0 ? stadiumAudienceSeats(g, foreground, audienceCount)
    : pilotStand || assignedStand ? audienceSeats(g, foreground) : undefined;
  const standing = pilotStand && bookedSeats && audienceCount > bookedSeats.length ? standingPlaces(g, foreground) : undefined;
  for (let i = 0; i < audienceCount; i++) {
    const x = (random() - 0.5) * g.lengthM * 0.83,
      row = Math.floor(random() * 3);
    const balcony = g.layout === "futsal-balcony";
    const inside = g.indoor ? (balcony ? z + 2.25 : z + 0.84) : z - 0.63;
    const bz = inside - (g.indoor ? random() * 0.55 : row * 0.69 + random() * 0.35);
    const standSeat =
      !g.indoor &&
      (g.stand === "terrace" || g.stand === "covered") &&
      Math.abs(x - L * 0.22) < Math.min(34, g.lengthM * 0.42) / 2;
    const base = balcony ? 2.88 : standSeat ? (row + 1) * 0.32 : 0,
      height = (0.81 + random() * 0.2) * (standSeat ? 1.28 : 1.67);
    const jacket = jackets[i % jackets.length],
      skin = skins[Math.floor(random() * skins.length)];
    const seat = bookedSeats?.[i];
    if (seat) {
      staticSpectator(s, seat.x, seat.y, seat.z, 1.62 + .09 * (i % 3), jacket, skin, i % 3 !== 0, seat.seatTop);
      continue;
    }
    const place = bookedSeats && standing?.[i - bookedSeats.length];
    if (place) {
      s.shade(place.x + .04, place.z + .06, .83, .52);
      staticSpectator(s, place.x, place.y, place.z, 1.61 + .07 * (i % 3), jacket, skin, i % 3 !== 0);
      continue;
    }
    // An occupied terrace cannot seat another person. Keep entrances and the court apron clear.
    if (stadium || (assignedStand && !pilotStand)) continue;
    if (foreground.some(person => Math.abs(person.y - base) < 1.8 &&
      Math.hypot(x - person.x, bz - person.z) < 1.05)) continue;
    if (base === 0) s.shade(x + 0.04, bz + 0.06, 0.83, 0.52);
    staticSpectator(s, x, base, bz, height, jacket, skin, i % 3 !== 0);
  }
}

function staticSpectator(s: GroundScenery, x: number, base: number, z: number, height: number,
  jacket: number, skin: number, hair: boolean, seatTop?: number) {
  const turn = .29 * Math.sin(x * 1.7 + z), posture = Math.floor(Math.abs(x * 7.91 + z)) % 3;
  const sin = Math.sin(turn), cos = Math.cos(turn);
  const at = (across: number, up: number, ahead: number): [number,number,number] =>
    [x + across * cos + ahead * sin, base + up * height, z + ahead * cos - across * sin];
  if (seatTop !== undefined) {
    const seated = (side: number, dy: number, forward: number): [number, number, number] =>
      [x + side * cos + forward * sin, seatTop + dy * height, z + forward * cos - side * sin];
    for (const side of [-1, 1]) {
      const knee = seated(side * .12, .035, .36), ankle = seated(side * .14, -.215, .40 + side * .035);
      s.rod(0x484e4c, seated(side * .085, .049, -.035), knee, .155);
      s.rod(0x484e4c, knee, ankle, .112);
      s.solid("oval", 0x393c39, ankle[0], ankle[1] - .027, ankle[2]+.058, .13,.102,.22,0,turn);
      const elbow = seated(side * .202, .115, .16), hand = seated(side * .111, .089, .29);
      s.rod(jacket, seated(side*.17,.342,.055), elbow,.106);
      s.rod(jacket, elbow, hand,.087);
      s.solid("oval",skin,...hand,.083,.09,.069,0,turn);
    }
    s.solid("coat",jacket,...seated(0,.202,.021),.445,.38*height,.306,.12,turn);
    s.solid("oval",skin,...seated(0,.492,.087),.202,.152*height,.21,0,turn);
    if (hair) s.solid("oval",0x50463d,...seated(0,.535,.069),.219,.097*height,.209,0,turn);
    return;
  }
  const clothing = hair ? 0x414a48 : 0x4a5261;
  for (const side of [-1,1]) {
    const ahead = .053 * side, knee = at(side * .099,.265,ahead + .033);
    s.rod(clothing,at(side*.076,.494,0),knee,.15);
    s.rod(clothing,knee,at(side*.115,.06,ahead),.115);
    s.solid("oval",0x373b38,...at(side*.115,.049,ahead + .049),.135,.098,.248,0,turn);
    const elbow = at(side * (posture === 2 ? .258 : .225),.58,posture === 1 ? .092 : .02);
    const hand = posture === 1 ? at(side*.065,.66,.167) :
      posture === 2 ? at(side*.17,.53,.063) : at(side*.207,.445,.052);
    s.rod(jacket,at(side*.178,.762,.004),elbow,.111);
    s.rod(jacket,elbow,hand,.09);
    s.solid("oval",skin,...hand,.081,.105,.068,0,turn);
  }
  s.solid("coat",jacket,...at(0,.632,0),.464,.424*height,.294,0,turn,.025);
  s.solid("post",skin,...at(0,.822,.007),.117,.115,.117);
  s.solid("oval",skin,...at(0,.91,.003),.203,.151*height,.207,0,turn);
  if (hair) s.solid("oval",0x52473f,...at(0,.952,-.015),.218,.105*height,.204,0,turn);
}

/** Keep a complete field-side scene even while the optional civilian model is missing or still loading. */
export function buildStaticSideline(actors: readonly SidelineActor[]) {
  const scenery = new GroundScenery();
  actors.forEach((actor, i) => {
    staticSpectator(scenery, actor.x, actor.y, actor.z, 1.72, i % 2 ? 0x58665b : 0x8d7966,
      i % 2 ? 0xa77659 : 0xbd9273, true, actor.seatTop);
  });
  return scenery.finish();
}

export function groundNameplate(g: GroundSnapshot): T.Mesh | undefined {
  if (typeof document === "undefined") return;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#394d46";
  ctx.fillRect(0, 0, 512, 96);
  ctx.strokeStyle = "#b7b79e";
  ctx.lineWidth = 2;
  ctx.strokeRect(6, 6, 500, 84);
  ctx.fillStyle = "#e9e2c5";
  ctx.textAlign = "center";
  ctx.font = "bold 32px sans-serif";
  ctx.fillText(g.groundName, 256, 43, 478);
  ctx.font = "20px sans-serif";
  ctx.fillText(g.pitchName, 256, 73, 470);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const mesh = new T.Mesh(
    new T.BoxGeometry(4.9, 0.94, 0.08),
    new T.MeshStandardMaterial({ map: texture, roughness: 1 }),
  );
  mesh.name = "Ground nameplate";
  mesh.position.set(-g.lengthM * 0.27, 1.12, -g.widthM / 2 - (g.indoor ? 2.72 : 2.65));
  return mesh;
}
