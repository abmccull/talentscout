import * as T from "three";
import type { GroundSnapshot, GroundSurface } from "@/engine/world/observationGroundTypes";

const surfaces: Record<GroundSurface, [number, number, number]> = {
  grass: [83,120,74], artificial: [61,119,90], concrete: [153,151,142], asphalt: [99,107,110],
  clay: [174,111,75], wood: [194,151,103], resin: [73,139,143],
};
const size = 256;
let naturalGrass: Promise<HTMLImageElement | undefined> | undefined;

export function loadNaturalGrass() {
  naturalGrass ??= new T.ImageLoader().loadAsync("/images/backgrounds/touchline-grass.webp").catch(() => {
    naturalGrass = undefined;
    return undefined;
  });
  return naturalGrass;
}

function tiles(texture: T.Texture, g: GroundSnapshot, metres: number) {
  texture.name = g.surface + " playing surface";
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.anisotropy = 4;
  texture.generateMipmaps = true;
  texture.colorSpace = T.SRGBColorSpace;
  texture.repeat.set((g.lengthM + 4) / metres, (g.widthM + 4) / metres);
  texture.needsUpdate = true;
  return texture;
}
// All texture maps tile across their edges. The first few mips retain the
// directional nap at playing distance, while a distant stand sees a quieter field.
export function makeSurfaceTile(g: GroundSnapshot, random: () => number, photograph?: HTMLImageElement) {
  if (g.surface === "grass" && photograph) return tiles(new T.Texture(photograph), g, 2.51);
  const turf = g.surface === "grass" || g.surface === "artificial";
  const data = new Uint8Array(size * size * 4);
  const base = surfaces[g.surface];
  const light = g.condition === "frost" ? 31 : g.condition === "soft" ? -7 : g.condition === "damp" ? -8 : 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const index = 4 * (y * size + x);
    const tau = Math.PI * 2;
    const u = x / size * tau, v = y / size * tau;
    const fine = random() - .5, bank = Math.sin(v + Math.cos(2 * u)) + Math.cos(2 * v + u);
    let grain = fine * (turf ? 24 : 16) + bank * (turf ? 5 : 2.5);
    if (g.surface === "wood") {
      const board = Math.floor(x / 32), ring = Math.sin(u * 53 + Math.sin(2 * v + board) * 2.4);
      grain = fine * 6 + ring * 3 + Math.cos(board * 3.9) * 8 + bank * 1.7;
      if (x % 32 === 0 || (y + board * 67) % 256 === 0) grain -= 30;
    }
    for (let c = 0; c < 3; c++) data[index + c] = base[c] + light + grain;
    data[index + 3] = 255;
  }
  if (turf) {
    // Groups of narrow, overlapping blades lean with the cut. Lay the shadow
    // and lit edges together instead of treating the field as white camera noise.
    for (let n = 0; n < 18500; n++) {
      const x = random() * size, y = random() * size;
      const length = 2 + random() * (g.surface === "artificial" ? 4 : 7);
      const lean = .7 * (random() - .35) + .33 * Math.sin(2 * Math.PI * x / size);
      const shade = (random() > .48 ? 1 : -1) * (9 + 26 * random());
      for (let step = 0; step < length; step++) {
        const index = 4 * (((Math.floor(y + step) & 255) * size) + (Math.floor(x + step * lean) & 255));
        const blend = 1 - .38 * step / length;
        data[index] = T.MathUtils.clamp(data[index] + shade * blend, 0, 255);
        data[index + 1] = T.MathUtils.clamp(data[index + 1] + shade * blend * .93, 0, 255);
        data[index + 2] = T.MathUtils.clamp(data[index + 2] + shade * blend * .63, 0, 255);
      }
    }
  }
  const tex = new T.DataTexture(data, size, size, T.RGBAFormat);
  const repeat = turf ? 2 : g.surface === "wood" ? 1.5 : 3;
  return tiles(tex, g, repeat);
}
