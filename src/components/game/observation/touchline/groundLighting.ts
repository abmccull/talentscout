import type { GroundSnapshot } from "@/engine/world/observationGroundTypes";

type Point = [number, number, number];

export function floodlightMasts(g: GroundSnapshot): Point[] {
  const height = g.playersPerSide >= 9 ? 16 : 9.2;
  return [-1, 1].flatMap(x => [-1, 1].map(z =>
    [x * (g.lengthM / 2 + 2), height, z * (g.widthM / 2 + 2)] as Point));
}

export function hallRoofHeight(g: GroundSnapshot) {
  return g.layout === "futsal-truss" ? 7.8 : 6.35;
}

/** Bake the broad footprints into the pitch vertices once. Four per-pixel
 * spotlights and additional shadow maps would cost frames on integrated GPUs. */
export function pitchLampFalloff(g: GroundSnapshot) {
  if (g.indoor) {
    const first = -g.lengthM / 2 - 2.5;
    const lane = g.widthM / 4;
    return (x: number, z: number) => {
      const ceilingWash = Math.exp(-((Math.abs(z) - lane) ** 2) / (lane * lane));
      return .90 + .14 * ceilingWash + .015 * Math.cos((x - first) * Math.PI * 2 / 4.2);
    };
  }
  if (g.light !== "floodlights") return undefined;
  const masts = floodlightMasts(g).map(([x, height, z]) => {
    const aimX = Math.sign(x) * g.lengthM * .18 - x;
    const aimZ = Math.sign(z) * g.widthM * .12 - z;
    return { x, height, z, aimX, aimZ, aimLength: Math.hypot(aimX, height, aimZ) };
  });
  const irradiance = (x: number, z: number) => {
    let light = 0;
    for (const mast of masts) {
      const dx = x - mast.x, dz = z - mast.z;
      const distance = Math.hypot(dx, mast.height, dz);
      const alignment = (dx * mast.aimX + mast.height ** 2 + dz * mast.aimZ) / (distance * mast.aimLength);
      light += Math.max(0, alignment) ** 12 * mast.height / distance ** 3;
    }
    return light;
  };
  const centre = irradiance(0, 0);
  return (x: number, z: number) => Math.min(1.16, .62 + .38 * irradiance(x, z) / centre);
}

/** One shadow camera throughout the take. Artificial lights are anchored to visible fixtures. */
export function groundLightRig(g: GroundSnapshot, subject: { x: number; z: number }, documentary = false) {
  const daylight = (x: number, y: number, z: number): Point => [subject.x + x, y, subject.z + z];
  if (g.indoor) {
    const firstBay = -g.lengthM / 2 - 2.5;
    const bay = Math.round((subject.x - firstBay) / 4.2);
    const strip: Point = [firstBay + bay * 4.2, hallRoofHeight(g) - .3, (subject.z >= 0 ? 1 : -1) * g.widthM / 4];
    return { source: strip, sky: "#d4e4e8", bounce: g.surface === "wood" ? "#c38c53" : "#a1aeaa",
      key: "#fff7e0", rim: "#d5e8ee", skyPower: 1.35, keyPower: 1.65, rimPower: .67,
      rimDirection: daylight(2, 6, -10), shadow: .64, ambientFog: "#a6a49b", fogNear: 54, fogFar: 140 };
  }
  if (g.light === "floodlights") {
    const towers = floodlightMasts(g).sort((a, b) =>
      Math.hypot(a[0] - subject.x, a[2] - subject.z) - Math.hypot(b[0] - subject.x, b[2] - subject.z));
    return { source: towers[0], sky: "#a2b7d8", bounce: "#74846c", key: "#ffedcd", rim: "#d7e8ff",
      skyPower: documentary ? 1.16 : 1.02, keyPower: 2.48, rimPower: documentary ? 1.35 : 1.18, rimDirection: towers[3],
      shadow: .78, ambientFog: "#657483", fogNear: 45, fogFar: 174 };
  }
  const cloud = g.weather !== "clear";
  return { source: daylight(-25, cloud ? 45 : 29, -16), sky: cloud ? "#d9e5ef" : "#cbdef3",
    bounce: cloud ? "#86917b" : "#718065", key: cloud ? "#fff9ee" : "#fff0d7", rim: "#e3ecf4",
    skyPower: cloud ? (documentary ? 1.73 : 2.03) : 1.32, keyPower: cloud ? (documentary ? 1.45 : 1.16) : 2.86,
    rimPower: cloud ? .35 : .51,
    rimDirection: daylight(14, 8, 22), shadow: cloud ? .36 : .9,
    ambientFog: cloud ? "#bcc7c7" : "#b9cbd1", fogNear: cloud ? 30 : 47, fogFar: cloud ? 140 : 171 };
}
