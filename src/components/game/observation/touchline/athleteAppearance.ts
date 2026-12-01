import stockingSections from "./stockingSections.json";
import type { FilmBodyFrame } from "@/engine/observation/filmBodyFrame";
import { MathUtils, type Vector3 } from "three";

const { smoothstep, lerp } = MathUtils;

export function athleteIdentityHash(identity: string) {
  return Array.from(identity).reduce((n, c) => Math.imul(n ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
}

/** A presentation-only build. The same named athlete keeps their kit habits and carriage between fixtures. */
export function athleteAppearance(identity: number, frame: FilmBodyFrame) {
  // Separate noisy channels, including for neighbouring generated player IDs.
  let state = identity >>> 0;
  function draw() {
    state = (state + 0x9e3779b9) >>> 0;
    let value = Math.imul(state ^ (state >>> 16), 0x21f0aaad);
    value = Math.imul(value ^ (value >>> 15), 0x735a2d97);
    return ((value ^ (value >>> 15)) >>> 0) / 4294967296;
  }
  const maturity = frame === "slight" ? .14 : frame === "filledOut" ? 1 : .62;
  const stature = draw(), breadth = draw(), chest = draw(), legs = draw();
  const cut = draw(), socks = draw();
  return {
    height: .949 + stature * .112 - .086 * (1 - maturity),
    shoulders: lerp(-.12, .17, breadth) - .055 * (1 - maturity),
    ribs: lerp(-.10, .16, chest) - .035 * (1 - maturity),
    waist: lerp(-.11, .135, draw()) - .04 * (1 - maturity),
    thighs: lerp(-.17, .23, legs),
    calves: lerp(-.14, .21, legs * .55 + draw() * .45),
    jaw: lerp(-.12, .15, draw()) - .04 * (1 - maturity),
    head: 1 + .05 * (1 - maturity) + lerp(-.035, .035, draw()),
    hair: Math.floor(draw() * 5),
    part: draw() > .5 ? 1 : -1,
    ease: lerp(-.03, .105, cut),
    sleeve: lerp(-.011, .088, draw()),
    hem: lerp(-.023, .064, cut),
    sockTop: lerp(-.12, .042, socks),
    armDrive: lerp(-.15, .16, draw()),
    armCarriage: lerp(-.08, .11, draw()),
    forwardLean: lerp(-.06, .075, draw()),
  };
}
export type AthleteAppearance = ReturnType<typeof athleteAppearance>;

/** At a new cuff height the fabric wraps a different circumference of calf. */
function stockingSection(y: number) {
  const top = stockingSections.findIndex(row => row[0] >= y);
  if (top < 1) return top === 0 ? stockingSections[0] : stockingSections[stockingSections.length-1];
  const a = stockingSections[top-1], b = stockingSections[top];
  const t = (y - a[0]) / (b[0] - a[0]);
  return a.map((n, i) => lerp(n, b[i], t));
}

/** Dress a stable anatomical surface. Cuff and hem height only move cloth. */
export function fitAthletePoint(p: Vector3, athlete: AthleteAppearance, zone = "skin") {
  const { x, y, z } = p;
  if (y > 1.49) {
    const head = smoothstep(y, 1.49, 1.57);
    const jaw = (1 - smoothstep(y, 1.58, 1.69)) * head;
    p.x *= lerp(1, athlete.head, head) + athlete.jaw * jaw;
    p.z *= lerp(1, athlete.head, head) + athlete.jaw * jaw * .35;
    p.y += (y - 1.55) * (athlete.head - 1) * head;
    // A longer layered cut drops behind the ears and at the nape. Brow geometry
    // is a separate strip in the same material, so leave the forehead clear.
    if (zone === "hair" && athlete.hair === 4 && z < .064 && y > 1.596) {
      const lower = 1 - smoothstep(y, 1.655, 1.745);
      const back = 1 - smoothstep(z, -.025, .064);
      p.y -= lower * back * (.063 + .012 * Math.cos(x * 105));
      p.z -= .014 * back;
    }
    if (zone === "hair" && y > 1.675 && z > -.115) {
      // Change the outline of the fitted scalp patch. The brow stays on the face.
      const crown = smoothstep(y, 1.675, 1.773);
      if (athlete.hair === 0) {
        p.y -= .004 * crown;
      } else if (athlete.hair === 1) {
        p.x += athlete.part * .027 * crown;
        p.y += (.027 - athlete.part * x * .24) * crown;
      } else if (athlete.hair === 2) {
        const locks = .003 * Math.cos(105 * x) * Math.sin(93 * z);
        const halo = smoothstep(y, 1.675, 1.72);
        p.x *= 1 + .32 * halo;
        p.z *= 1 + .21 * halo;
        p.y += (.048 + locks) * crown;
      } else if (athlete.hair === 3) {
        p.z -= .044 * crown;
        p.y += .014 * crown;
      } else {
        const crownRidge = Math.max(0, 1 - Math.abs(x) / .083);
        p.y += (.018 + .028 * crownRidge) * crown;
        p.z += .024 * crown;
      }
    }
  } else if (y >= .94) {
    const torso = 1 - smoothstep(Math.abs(x), .16, .22);
    const upper = smoothstep(y, 1.07, 1.37);
    const taper = 1 - smoothstep(y, 1.43, 1.51);
    const waist = (1 - upper) * torso;
    const ease = (1 - smoothstep(y, 1.04, 1.32)) * torso * smoothstep(y, .94, 1);
    const width = (athlete.waist * waist + athlete.shoulders * upper + athlete.ease * ease) * taper;
    p.x += Math.sign(x) * Math.min(Math.abs(x), .20) * width;
    p.z *= 1 + (athlete.ribs * upper * torso + athlete.waist * waist + athlete.ease * ease) * taper;
    const arm = smoothstep(Math.abs(x), .158, .224);
    p.y -= .016 * arm * smoothstep(y, 1.315, 1.40);
    const cuff = (1 - smoothstep(Math.abs(y - 1.30), .01, .152)) * arm;
    p.y -= athlete.sleeve * cuff;
    p.x += Math.sign(x) * athlete.sleeve * cuff * .18;
  } else if (y > .12) {
    if (zone === "socks" || (zone === "trim" && y < .5)) {
      p.y += athlete.sockTop * smoothstep(y, .145, .410);
      const from = stockingSection(y), to = stockingSection(p.y), side = Math.sign(x);
      p.x = side * to[3] + (x - side * from[3]) * to[1] / from[1];
      p.z = to[4] + (z - from[4]) * to[2] / from[2];
    } else if (zone === "shorts" || zone === "inset" || zone === "trim") {
      const hem = 1 - smoothstep(Math.abs(y - .733), .018, .143);
      p.y -= athlete.hem * hem;
    }
    const centre = Math.sign(x) * lerp(.122, .102, smoothstep(p.y, .50, .82));
    const thigh = smoothstep(p.y, .46, .63) * (1 - smoothstep(p.y, .78, .94));
    const calf = smoothstep(p.y, .12, .26) * (1 - smoothstep(p.y, .38, .52));
    const muscle = athlete.thighs * thigh + athlete.calves * calf;
    p.x += (p.x - centre) * muscle;
    p.z *= 1 + muscle;
  }
  return p;
}
