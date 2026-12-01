import type { GroundSnapshot } from "@/engine/world/observationGroundTypes";

/** Positions are centres of real seat tops. +Z faces the playing area. */
export function standDimensions(g: GroundSnapshot) {
  return { x: g.lengthM / 2 * .22, z: -g.widthM / 2 - 4.8, length: Math.min(34, g.lengthM * .42) };
}

export function standSeat(g: GroundSnapshot, column: number, row: number) {
  const stand = standDimensions(g);
  const timber = g.groundId === "ground/germany/isar/campus";
  return { x: stand.x - stand.length / 2 + .55 + column * 1.15,
    z: stand.z - row * .75 + .14, seatTop: .27 + row * .36 + (timber ? .19 : .185),
    y: row === 0 ? 0 : .27 + (row - 1) * .36 };
}

export function academyBench(g: GroundSnapshot) {
  return { x: -g.lengthM / 2 * .48, z: -g.widthM / 2 - 3.5, y: 0, seatTop: .515 };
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
  const centre = isar ? 7 : 5;
  columns.sort((a, b) => Math.abs(a - centre) - Math.abs(b - centre));
  const seats = [];
  for (const col of columns) {
    for (const row of [1, 0, 2, 3]) {
      const seat = standSeat(g, col, row);
      const distance = Math.abs(seat.x - x);
      if (isar && (distance < length * .055 + .21 || distance > length * .485 - .21)) continue;
      if (occupied.some(person => Math.hypot(person.x - seat.x, person.z - seat.z) < .63)) continue;
      seats.push(seat);
    }
  }
  return seats;
}
