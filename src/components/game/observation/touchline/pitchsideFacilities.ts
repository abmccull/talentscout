import { observationPitchGeometry } from "@/engine/world/observationPitchGeometry";
import type { GroundSnapshot } from "@/engine/world/observationGroundTypes";
import type { GroundScenery } from "./groundScenery";

/** North-light glazing, continuous eaves and alternating work bays give the
 * recorded mill sites their actual roof profile in a low touchline view. */
export function workshopFront(s: GroundScenery, x: number, z: number, mooca: boolean) {
  const brick = mooca ? 0xb37659 : 0x966c5c;
  const lintel = mooca ? 0xc39873 : 0xb9a392;
  const iron = mooca ? 0x6b6659 : 0x4e5b5c;
  const glazing = mooca ? 0x9aa69b : 0xa4b4b2;
  const span = mooca ? 5.5 : 4.6;
  const ridge = mooca ? 4.7 : 5.3;
  const eaves = 3.55;
  for (let bay = -3; bay <= 3; bay++) {
    const px = x + bay * span;
    s.solid("brick", brick, px, eaves / 2, z, span, eaves, 4.8);
    const rise = ridge - eaves, slope = Math.atan2(rise, span - .45);
    s.box(iron, px - .22, eaves + rise / 2, z, Math.hypot(span - .45, rise), .14, 5.12, 0, 0, slope);
    s.box(glazing, px + (span - .45) / 2, eaves + rise / 2, z, Math.hypot(.45, rise), .09, 4.99, 0, 0, -Math.atan2(rise, .45));
    // The end of the roof faces the pitch. The raking light strip is visible
    // even when the playing-size camera crops most of the sloping roof.
    for (let i = 0; i < 4; i++) {
      const h = rise * ((i + .5) / 4);
      s.box(i % 2 ? glazing : 0x84938f, px - span / 2 + (i + .5) * (span - .45) / 4,
        eaves + h / 2, z + 2.38, (span - .45) / 4 - .06, h, .11);
    }
    if (bay === 0 || (mooca && bay === 2)) {
      s.box(0x424747, px, 1.49, z + 2.42, span * .74, 2.98, .09);
      s.box(iron, px, 2.58, z + 2.50, span * .72, .76, .09);
      s.box(lintel, px, 3.04, z + 2.49, span * .82, .14, .23);
      continue;
    }
    const w = span * .77;
    s.box(0x5b7577, px, 1.86, z + 2.42, w, 1.70, .085);
    s.box(lintel, px, 1.00, z + 2.46, w + .18, .11, .15);
    for (const dx of [-1, 0, 1]) s.box(iron, px + dx * w / 4, 1.85, z + 2.49, .055, 1.69, .064);
    s.box(iron, px, 1.86, z + 2.49, w, .06, .065);
  }
}

/** The camera faces the active sideline. Fixtures stay behind its actual enclosure. */
export function pitchsideFacilities(s: GroundScenery, g: GroundSnapshot) {
  const barrier = observationPitchGeometry(g).barrier;
  const z = -(barrier?.halfWidth ?? g.widthM / 2) - 2.7;
  const iron = 0x596661;
  if (g.setting === "training" && g.layout === "training-grid") {
    // Small wheeled practice goals are stored sideways, with the back struts nested.
    for (let i = 0; i < 2; i++) {
      const x = -g.lengthM * .26 + i * .74;
      for (const side of [-1, 1]) {
        const end = z - 2.5 + side * 1.48;
        s.rod(0xb6bdb0, [x, .12, end], [x, 1.97, end], .085);
        s.rod(0x878f84, [x, 1.97, end], [x-1.4, .2, end], .067);
        s.box(0x565b50, x-1.35, .13, end, .29, .26, .18);
      }
      s.rod(0xb6bdb0, [x, 1.97, z-3.98], [x, 1.97, z-1.02], .085);
    }
  } else if (g.setting === "tournament" && g.layout === "festival-corridor") {
    // Finish the open tents as working check-in bays. Trestle tables, stacked
    // score boxes and tied-back side curtains face the festival circulation lane.
    for (const bay of [-1, 0, 1]) {
      const x = bay * 6.2, depth = -g.widthM / 2 - 5.36;
      s.box(bay ? 0x8d9f90 : 0xb8ac91, x, 1.08, depth-.72, 3.78, 2.12, .06);
      s.box(0xa89776, x, .79, depth+.41, 2.76, .09, .66);
      for (const side of [-1, 1]) {
        s.rod(iron, [x+side, .76, depth+.4], [x+side*1.17, .02, depth+.2], .05);
        s.box(0xb8bea8, x+side*.96, 1.04, depth+.39, .37, .36, .28);
      }
    }
  } else if (g.setting === "grassroots" && g.groundId === "ground/england/fen/common") {
    // Sleepers hold the low earth bank at the drainage cut beside the common.
    for (let bay = -2; bay <= 2; bay++) {
      const x = bay * 3.52, depth = z-3.3;
      s.box(0x839069, x, .25, depth-1.12, 3.55, .58, 2.4);
      for (let course = 0; course < 3; course++)
        s.box(course % 2 ? 0x81715a : 0x8d7e62, x, .10 + course*.18, depth+.12, 3.49, .17, .23);
      s.box(0x665d4b, x-1.61, .31, depth+.25, .13, .65, .15);
    }
  } else if (g.setting === "park" && g.groundId === "ground/england/peckham/common") {
    // A public path and staggered timber cycle chicane cross the cropped midline.
    s.box(0x9c9788, 0, -.013, z-2.2, g.lengthM*.78, .047, 1.9);
    for (const run of [-1, 1]) {
      const x = run * 1.68, depth = z - 2.15 + run * .71;
      for (const edge of [-1, 1])
        s.box(0x82725a, x+edge*1.42, .54, depth, .15, 1.08, .15);
      for (const y of [.47, .91]) s.box(0xa29477, x, y, depth, 2.95, .14, .11);
    }
  }
  switch (g.groundId) {
    case "ground/england/bow/court": {
      // A service opening in the low viaduct wall interrupts the brick plinth.
      for (const side of [-1, 1]) {
        s.solid("brick", 0x986d58, side * 5.75, .51, z, 8.5, 1.02, .39);
        s.box(0xb39a7c, side * 5.75, 1.06, z, 8.62, .11, .46);
        s.solid("brick", 0x92654f, side * 1.62, .79, z, .57, 1.58, .61);
        s.box(0xc0a991, side * 1.62, 1.61, z, .65, .12, .70);
      }
      break;
    }
    case "ground/england/peckham/court": {
      // Long split bays of the residents' old open-front drying yard.
      for (let bay = -2; bay <= 2; bay++) {
        const x = bay * 3.55;
        s.solid("brick", 0x998775, x - 1.74, 1.10, z - .48, .22, 2.20, 1.24);
        s.box(0x515d63, x, 2.21, z - .49, 3.58, .14, 1.56, -.10);
        s.rod(iron, [x-1.53, 1.77, z-.3], [x+1.48, 1.72, z-.3], .025);
        if (bay % 2 === 0) s.box(bay === 0 ? 0xb1a597 : 0x839197, x+.14, 1.35, z-.32, 1.03, .76, .045, -.09);
      }
      break;
    }
    case "ground/brazil/mooca/court":
      // Low dock at the roll-up doors. Its step and wheel stops sit outside the wall.
      s.box(0x9d8871, 0, .22, z-.32, 13.6, .44, 1.45);
      for (const x of [-5.8, -2.4, 2.5, 5.7]) {
        s.box(0x524f46, x, .31, z+.43, .54, .47, .17);
        s.box(0xc8aa66, x, .55, z+.35, .52, .06, .31);
      }
      break;
    case "ground/brazil/jardim/court":
      // Tiled retaining steps follow the public ramp along the cut hillside.
      for (let step = 0; step < 3; step++) {
        const height = .43 + step * .42, depth = z - step * .86;
        s.box(step % 2 ? 0x8bbaac : 0xb1c9ac, 1.5, height / 2, depth, 16, height, .90);
        s.box(0xbd986d, 1.5, height, depth + .04, 16.1, .09, .96);
        for (let joint = -3; joint <= 3; joint++)
          s.box(0x748d80, 1.5 + joint * 2, height / 2, depth + .454, .025, height, .014);
      }
      break;
  }
}
