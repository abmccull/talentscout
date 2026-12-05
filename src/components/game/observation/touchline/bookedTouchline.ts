import type { GroundSnapshot } from "@/engine/world/observationGroundTypes";
import { observationPitchGeometry } from "@/engine/world/observationPitchGeometry";
import { GroundScenery, venueHash } from "./groundScenery";
import { siteColors } from "./groundArchitecture";

const steel = 0x546661;
const timber = 0xa68e6f;

// The coats are rubbed back to the concrete or asphalt at the two goalmouths.
// Values multiply linear-light diffuse colour; even the painted courts retain their mineral grain.
const courtCoats: Record<string, { field: readonly number[]; apron: readonly number[] }> = {
  "ground/england/bow/court": { field: [.52, .81, .61], apron: [.65, .67, .66] },
  "ground/england/peckham/court": { field: [.92, .9, .86], apron: [.48, .52, .56] },
  "ground/brazil/mooca/court": { field: [1.15, .67, .42], apron: [.94, .86, .67] },
  "ground/brazil/jardim/court": { field: [.38, .79, .71], apron: [1.04, .54, .39] },
};

export function streetCoat(g: GroundSnapshot) {
  return g.setting === "street" ? courtCoats[g.groundId] : undefined;
}

function cycleEntrance(s: GroundScenery, x: number, z: number) {
  // Galvanised staggered barriers at the pedestrian entrance below the viaduct.
  for (const k of [-1, 1]) {
    const at = x + k * 1.25;
    for (const end of [-1, 1]) s.rod(steel, [at + end, 0, z + k * .4], [at + end, 1.05, z + k * .4], .09);
    s.rod(steel, [at - 1, 1.05, z + k * .4], [at + 1, 1.05, z + k * .4], .09);
  }
}

function courtApron(s: GroundScenery, g: GroundSnapshot) {
  const edge = g.widthM / 2, at = g.lengthM * .25;
  // Pavement, drains and repairs sit below the football markings. No additional line is in play.
  switch (g.groundId) {
    case "ground/england/bow/court":
      cycleEntrance(s, -at, -edge - 2.1);
      for (const flank of [-1, 1]) {
        s.box(0x424947, flank * at, .007, edge - .48, 4.2, .008, .14);
        for (let i = -7; i <= 7; i++) s.box(0x7d8175, flank * at + i * .26, .012, edge - .48, .035, .004, .135);
      }
      break;
    case "ground/england/peckham/court":
      // Concrete pours and the tarmac repairs at the entrance of the housing yard.
      for (let x = -g.lengthM / 2 + 4.3; x < g.lengthM / 2; x += 4.3)
        s.line(0x6e736e, [x, .009, -edge], [x, .009, edge + 1.4]);
      s.box(0x838781, at, .008, edge + .69, 3.7, .008, .74, 0, -.025);
      for (let j = -2; j <= 2; j++) s.solid("brick", 0xad8468, at + j * 2.1, .41, -edge - 3.35, 1.98, .82, .64);
      break;
    case "ground/brazil/mooca/court":
      // Long industrial court: the rolling shutters open onto a loading apron.
      for (const end of [-1, 1]) {
        const x = end * at;
        s.box(0xc0a482, x, .18, -edge - 2.95, 5.6, .36, 1.25);
        s.box(0x74584b, x, 1.55, -edge - 3.64, 5.5, 2.75, .16);
        for (let row = 0; row < 12; row++) s.box(0xa6a397, x, .44 + row * .204, -edge - 3.52, 5.12, .146, .08);
        s.box(0x987154, x, 3.03, -edge - 3.05, 5.9, .10, 1.44, -.10);
      }
      break;
    case "ground/brazil/jardim/court": {
      // The long tiled ramp and its sloping handrail connect the two street levels.
      const x = -at, z = -edge - 3.07;
      const run = Math.min(10.2, g.lengthM * .39), rise = 1.24;
      s.box(0xba946e, x, rise * .50, z, Math.hypot(run, rise), .16, 1.64, 0, 0, Math.atan2(rise, run));
      for (const side of [-1, 1]) {
        const depth = z + side * .73;
        s.rod(0x3e655f, [x-run/2, .99, depth], [x+run/2, rise+.99, depth], .062);
        for (let bay = 0; bay <= 4; bay++) {
          const px = x + run * (bay/4-.5), y = rise * bay/4;
          s.rod(0x3e655f, [px, y+.06, depth], [px, y+.98, depth], .052);
        }
      }
      break;
    }
  }
}

export function dressBookedTouchline(s: GroundScenery, g: GroundSnapshot) {
  const bay = venueHash(g.pitchId + "/touchline");
  const alternate = (bay & 1) !== 0;
  const side = (bay & 2) ? 1 : -1;
  const x = side * g.lengthM * .32, z = -g.widthM / 2 - (g.indoor ? 1.8 : 2.4);
  const [wall, roof, paint] = siteColors(g);
  if (g.setting === "street") {
    courtApron(s, g);
  } else if (g.setting === "training") {
    // Off-field warm-up lane: solid slalom poles or flat step-over hurdles.
    for (let i = 0; i < 6; i++) {
      const px = x - 4.5 + 1.8 * i;
      if (alternate) {
        s.solid("post", 0x3e4844, px, .04, z - (i % 2) * .65, .35, .08, .35);
        s.rod(0xf1b34e, [px,.06,z-(i%2)*.65], [px,1.52,z-(i%2)*.65], .063);
      } else {
        s.rod(0xd78d40, [px - .37,.31,z], [px+.37,.31,z], .06);
        for (const d of [-1,1]) s.rod(0xd78d40, [px + d*.37,.31,z], [px + d*.37,.03,z+.35], .059);
      }
    }
  } else if (g.setting === "academy" && !g.layout.startsWith("stadium-")) {
    // A brick analyst bay in English grounds and timber windscreens at the Isar.
    if (g.groundId.startsWith("ground/germany/isar/")) {
      for (let i = -6; i <= 6; i++) s.box(i % 2 ? timber : 0x8d7960, x + i * .49, .88, z-1.7, .42, 1.76, .13);
      s.box(roof, x, 2.47, z-1.0, 7.15,.18,2.05,-.13);
      for (const d of [-1,1]) s.rod(timber,[x+d*3.1,0,z-.23], [x+d*3.1,2.27,z-.23], .14);
    } else {
      s.solid("brick",wall, x, .76, z-1.35, 5.7,1.52,.28);
      s.box(roof, x, 2.43,z-.94, 6.1,.12,1.55,-.08);
      for (const d of [-1,1]) {
        s.box(wall,x+d*2.74,1.15,z-.94,.24,2.3,1.13);
        s.box(0x79928c,x+d*1.38,1.95,z-1.35,2.57,.75,.08);
      }
    }
  } else if (g.setting === "tournament") {
    // Officials keep spare match balls and a registration canopy between field exits.
    for (const d of [-1,1]) {
      s.rod(steel, [x+d*1.95,.02,z-1.5], [x+d*1.95,2.68,z-1.5], .081);
      s.rod(steel, [x+d*1.95,.02,z+.48], [x+d*1.95,2.32,z+.48], .081);
    }
    s.box(alternate ? 0xa86745 : 0x527b82,x,2.52,z-.51,4.36,.11,2.35,-.18);
    s.box(0xc8bea2,x, .81,z-.73,2.58,.1,.71);
    for (const d of [-1,1]) s.rod(steel,[x+d,0,z-.7],[x+d,.76,z-.7],.064);
  } else if (g.setting === "park") {
    // A municipal path crosses the camera-side apron, outside the touchline.
    const near = g.widthM / 2 + 2.5;
    s.box(alternate ? 0xb5a38d : 0x92908a,0,-.018,near,g.lengthM+10,.05,1.01);
    for (let i = -2; i <= 2; i++) s.solid("post", timber, x + i*1.35,.29,z-.64,.15,.58,.15);
  } else if (g.setting === "grassroots") {
    // A small service hatch and lean-to by the roped community field.
    s.solid("brick",wall,x,1.18,z-1.8,3.78,2.36,2.06);
    s.box(0x4a5249,x,1.45,z-.75,2.58,.83,.06);
    s.box(alternate ? roof : paint,x,1.91,z-.45,2.82,.075,.74,-.09);
    s.box(timber,x,1.04,z-.51,2.84,.11,.57);
    s.box(roof,x,2.42,z-1.8,4.09,.18,2.52,-.05);
  } else if (g.setting === "futsal") {
    if (g.groundId === "ground/brazil/jardim/hall") {
      // The hillside school's older multi-sport markings show through the refinished varnish.
      const faintBlue = 0x7c9293;
      const keyLength = Math.min(4.2, g.lengthM * .14);
      for (const end of [-1, 1]) {
        const key = end * (g.lengthM / 2 - keyLength);
        for (const flank of [-1, 1]) {
          s.box(faintBlue, end * (g.lengthM / 2 - keyLength / 2), .008, flank * 1.7, keyLength, .005, .046);
        }
        s.arc(faintBlue, key, 0, 1.7, end > 0 ? Math.PI / 2 : -Math.PI / 2,
          end > 0 ? 1.5 * Math.PI : Math.PI / 2, .046, .009);
      }
      // High ventilators run the length of the far side; the runway under them stays clear.
      for (let column = 0; column < 8; column++) {
        const at = g.lengthM * ((column + .5) / 8 - .5);
        s.box(0x6b837b, at, 2.34, -g.widthM / 2 - 2.88, g.lengthM / 8 - .18, 1.18, .085);
        for (let louvre = 0; louvre < 4; louvre++) {
          s.box(0xd3c8a6, at, 1.98 + louvre * .23, -g.widthM / 2 - 2.81, g.lengthM / 8 - .28, .115, .09, -.20);
        }
      }
    } else if (g.groundId === "ground/england/bow/hall") {
      // Timber acoustic wainscot and a maroon skirting strip in the converted school hall.
      const depth = -g.widthM / 2 - 2.85;
      for (let at = -g.lengthM / 2; at < g.lengthM / 2; at += .74)
        s.box(0x9c8265, at, .79, depth, .715, 1.52, .06);
      s.box(0x8c5850, 0, 1.57, depth, g.lengthM + .3, .15, .067);
    }
    // Flat impact pads and their stitched seams on each end wall leave the goalmouth clear.
    const half = observationPitchGeometry(g).barrier!.halfLength;
    for (const end of [-1,1]) for (let i = -2; i <= 2; i++) {
      const depth = i * 1.16;
      s.box(alternate ? 0x506f7a : 0x6d7d68,end*(half-.0015), .93,depth,.003,1.74,1.12);
    }
  }
}
