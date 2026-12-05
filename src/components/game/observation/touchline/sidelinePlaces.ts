import type { GroundSnapshot } from "@/engine/world/observationGroundTypes";

/** Positions are centres of real seat tops. +Z faces the playing area. */
export function standDimensions(g: GroundSnapshot) {
  return { x: g.lengthM / 2 * .22, z: -g.widthM / 2 - 4.8, length: Math.min(34, g.lengthM * .42) };
}

export function standSeat(g: GroundSnapshot, column: number, row: number) {
  const stand = standDimensions(g);
  const timber = isTimberStand(g);
  return { x: stand.x - stand.length / 2 + .55 + column * 1.15,
    z: stand.z - row * .75 + .14, riserZ: stand.z - row * .75 + .41, seatTop: .27 + row * .36 + (timber ? .19 : .185),
    y: row === 0 ? 0 : .27 + (row - 1) * .36 };
}

export function academyBench(g: GroundSnapshot, oppositeTechnicalArea = false) {
  return { x: oppositeTechnicalArea ? g.lengthM * .19 : -g.lengthM / 2 * .48, z: -g.widthM / 2 - 3.5, y: 0, seatTop: .515 };
}

export function isTimberStand(g: GroundSnapshot) {
  return g.setting === "academy" && g.groundId === "ground/germany/isar/campus";
}

export function isIsarbogenBowl(g: GroundSnapshot) {
  return g.groundId === "ground/germany/isar/campus" && g.layout === "academy-bowl";
}

export function isFerryCommunityField(g: GroundSnapshot) {
  return g.groundId === "ground/england/tyne/common" && g.layout === "grassroots-yard";
}


/** Fill nearby seats together, leaving the Isar access aisle and the animated spectators clear. */
export function audienceSeats(g: GroundSnapshot, occupied: readonly { x: number; z: number }[]) {
  const { x, length } = standDimensions(g);
  const isar = isTimberStand(g);
  const columns = Array.from({length: Math.floor(length / 1.15)}, (_, i) => i);
  const centre = isar ? 22 : 17;
  const seats: ReturnType<typeof standSeat>[] = [];
  for (const col of columns) {
    for (let row = 0; row < 4; row++) {
      const seat = standSeat(g, col, row);
      const distance = Math.abs(seat.x - x);
      if (isar && (distance < length * .055 + .21 || distance > length * .485 - .21)) continue;
      if (occupied.some(person => Math.hypot(person.x - seat.x, person.z - seat.z) < .63)) continue;
      seats.push(seat);
    }
  }
  const group = standSeat(g, centre, 0);
  const proximity = (s: ReturnType<typeof standSeat>) => Math.abs(s.x - group.x) + 1.8 * Math.abs(s.z - group.z);
  seats.sort((a,b) => proximity(a) - proximity(b));
  return seats;
}


/** When every real seat is occupied, people stand on the public side of the
 * perimeter. The lane clears the stand, the dugouts and the rail openings. */
export function standingPlaces(g: GroundSnapshot, occupied: readonly { x: number; z: number }[]) {
  const z = -g.widthM / 2 - 2.85, places = [];
  for (let x = -g.lengthM * .44; x <= g.lengthM * .44; x += .95) {
    if (occupied.some(person => Math.hypot(person.x - x, person.z - z) < 1.1)) continue;
    if (isIsarbogenBowl(g) && [academyBench(g), academyBench(g, true)].some(bench => Math.abs(bench.x - x) < 4)) continue;
    if (Math.abs(x + g.lengthM * .27) < 2.65) continue; // Keep the booked nameplate clear.
    places.push({ x, y: 0, z });
  }
  return places;
}

export type SidelineRole = "coach" | "assistant" | "parent" | "supporter" | "substitute" | "onlooker";

type Place = { x: number; y: number; z: number; seatTop?: number; riserZ?: number; leaning?: boolean };

export function hasSidelineGrandstand(g: GroundSnapshot) {
  return !g.indoor && !g.layout.startsWith("stadium-") && (g.stand === "terrace" || g.stand === "covered");
}

/** Front-facing seats on the far side of an official stadium, between stair aisles.
 * The low-detail crowd uses even sections on these rows. Keep the detailed spectators
 * in the other sections and keep the concrete tread in front of each row clear. */
export function stadiumAudienceSeats(g: GroundSnapshot, occupied: readonly Place[], limit: number) {
  const large = g.layout === "stadium-bowl";
  const sections = large ? 6 : 4;
  const rows = large ? 12 : g.layout === "stadium-touchline" ? 5 : 8;
  const sectionWidth = g.lengthM / sections;
  const columns = Math.floor((sectionWidth - 2) / .95);
  const sectionsByDistance = Array.from({ length: sections / 2 }, (_, i) => 1 + 2 * i)
    .sort((a, b) => Math.abs(a + .5 - sections / 2) - Math.abs(b + .5 - sections / 2));
  const seats: ReturnType<typeof standSeat>[] = [];
  for (let row = 0; row < rows; row += 2) {
    const z = -g.widthM / 2 - 4.5 - .79 * row;
    for (const section of sectionsByDistance) {
      const centre = -g.lengthM / 2 + sectionWidth * (section + .5);
      for (let i = 0; i < columns; i++) {
        // Start around the centre of the section before filling either end.
        const dx = Math.ceil(i / 2) * (i % 2 ? -1 : 1) * .95;
        const x = centre + dx;
        const place = { x, y: row ? .42 + (row - 1) * .34 : 0, z: z + .12,
          seatTop: .585 + row * .34, riserZ: z + .425 };
        if (occupied.some(person => Math.hypot(person.x - x, person.z - place.z) < .70)) continue;
        seats.push(place);
        if (seats.length === limit) return seats;
      }
    }
  }
  return seats;
}

/** Existing benches are 46 cm to centre, 11 cm thick, and face infield. */
function onBench(x: number, z: number): Place {
  return { x, y: 0, z: z + .10, seatTop: .515, leaning: true };
}

/** Only assign places that the renderer actually builds for this saved pitch.
 * In an open space without a suitable facility the witness keeps their ordinary spot. */
export function placeBookedWitness(g: GroundSnapshot, role: SidelineRole, slot: number,
  ordinary: Place, occupied: readonly Place[]): Place {
  const L = g.lengthM / 2, edge = -g.widthM / 2;
  const outside = edge - 3.5;
  const publicRole = role === "parent" || role === "supporter" || role === "onlooker";
  if (g.layout.startsWith("stadium-")) {
    if (publicRole) return stadiumAudienceSeats(g, occupied, 1)[0] ?? ordinary;
    if (role === "coach" || role === "substitute") {
      return { ...ordinary, x: -L * .38 + (role === "coach" ? 1.45 : -1.45) };
    }
    return ordinary;
  }
  if (publicRole && hasSidelineGrandstand(g) && g.enclosure !== "walled") {
    const stand = standDimensions(g);
    const columns = Math.floor(stand.length / 1.15);
    const middle = Math.floor(columns / 2);
    for (let offset = 0; offset < columns; offset++) {
      const column = (middle + offset) % columns;
      const seat = standSeat(g, column, 0);
      const distance = Math.abs(seat.x - stand.x);
      if (isTimberStand(g) && (distance < stand.length * .055 + .21 || distance > stand.length * .485 - .21)) continue;
      if (occupied.every(person => Math.hypot(seat.x - person.x, seat.z - person.z) > .70)) return seat;
    }
  }
  switch (g.layout) {
    case "academy-bowl":
      if (role === "substitute") return onBench(academyBench(g).x + .72, academyBench(g).z);
      if (role === "coach") return { ...ordinary, x: -L * .38 };
      break;
    case "academy-rail":
      if (role === "substitute") return onBench(L * .42 + .54, outside - 1);
      if (role === "coach") return { ...ordinary, x: L * .42 - 2.9 };
      break;
    case "academy-terrace":
      if (role === "substitute") return onBench(L * .71 + .48, outside - 1.5);
      if (role === "coach") return { ...ordinary, x: L * .71 - 2.6 };
      break;
    case "training-grid":
      if (role === "substitute") return onBench(L * .62 + .32, outside);
      if (role === "coach") return { ...ordinary, x: -3.2 };
      break;
    case "training-lane":
    case "training-bank":
      if (role === "assistant") return { ...ordinary, x: L * .53 + 1.7 };
      if (role === "substitute") return { ...ordinary, x: L * .53 + 3.15 };
      break;
    case "festival-overflow":
      if (role === "parent") return onBench(0, outside - 1.3);
      if (role === "supporter") return onBench((slot - 1) * 3.1, outside - 1.3);
      break;
    case "festival-corridor":
      if (publicRole) return { ...ordinary, x: role === "parent" ? -10.1 : 9.9 + (slot-2)*1.2 };
      break;
    case "festival-final":
      if (role === "coach") return { ...ordinary, x: -L * .61 + 2.7 };
      break;
    case "street-cage":
      if (publicRole) return onBench((slot === 0 ? -1 : 1) * L * .71, outside - 1);
      break;
    case "street-square":
      // Stand beside the public wall. A seated onlooker would lose sight of play.
      if (publicRole) return { ...ordinary, x: slot === 0 ? -.9 : .95, z: edge - 2.92 };
      break;
    case "street-lane":
      // Central public rail, away from workshop doors and cycle hoops.
      if (publicRole) return { ...ordinary, x: slot === 0 ? -1.8 : 1.8, z: outside - .54 };
      break;
    case "park-meadow":
      if (role === "supporter") return onBench(-L * .7 + .37, outside);
      break;
    case "park-crossfield":
      if (role === "supporter") return onBench(-L * .49 + .37, outside - 2.5);
      break;
    case "grassroots-rope":
      if (publicRole) return { ...ordinary, x: role === "parent" ? L * .18 : L * .18 - 1.35, z: outside - .62 };
      break;
    case "futsal-school":
      if (role === "substitute") return onBench(L * .7, edge - 2);
      break;
    case "futsal-truss":
      if (role === "substitute") return onBench(L * .57, edge - 1.82);
      break;
    case "futsal-balcony":
      if (role === "supporter") return { ...ordinary, x: L * .11, z: edge - 1.93 };
      break;
  }
  return ordinary;
}
