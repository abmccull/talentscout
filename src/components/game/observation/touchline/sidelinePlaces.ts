import type { GroundSnapshot } from "@/engine/world/observationGroundTypes";

/** Positions are centres of real seat tops. +Z faces the playing area. */
export function standDimensions(g: GroundSnapshot) {
  return { x: g.lengthM / 2 * .22, z: -g.widthM / 2 - 4.8, length: Math.min(34, g.lengthM * .42) };
}

export function standSeat(g: GroundSnapshot, column: number, row: number) {
  const stand = standDimensions(g);
  const timber = g.groundId === "ground/germany/isar/campus";
  return { x: stand.x - stand.length / 2 + .55 + column * 1.15,
    z: stand.z - row * .75 + .14, riserZ: stand.z - row * .75 + .41, seatTop: .27 + row * .36 + (timber ? .19 : .185),
    y: row === 0 ? 0 : .27 + (row - 1) * .36 };
}

export function academyBench(g: GroundSnapshot, oppositeTechnicalArea = false) {
  return { x: oppositeTechnicalArea ? g.lengthM * .19 : -g.lengthM / 2 * .48, z: -g.widthM / 2 - 3.5, y: 0, seatTop: .515 };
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
  const isar = isIsarbogenBowl(g);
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
