import type { GroundSnapshot } from "./observationGroundTypes";

/** Distances in pitch metres. Barrier distances describe the inward face,
 * including the runoff. A hall's end wall is behind both the line and the net. */
export function observationPitchGeometry(g: GroundSnapshot) {
  const halfLength = g.lengthM / 2;
  const halfWidth = g.widthM / 2;
  const barrier = g.enclosure === "hall"
    ? { halfLength: halfLength + 3.62, halfWidth: halfWidth + 3.12, height: g.layout === "futsal-truss" ? 7.8 : 6.35, goalOpening: false }
    : g.enclosure === "boards" || g.enclosure === "walled"
      ? { halfLength: halfLength + (g.boundary === "boards" ? .005 : 2.125),
          halfWidth: halfWidth + (g.boundary === "boards" ? .005 : 2.125),
          height: g.enclosure === "boards" ? .68 : 1.3, goalOpening: true }
      : undefined;
  return {
    halfLength, halfWidth, goalHalfWidth: g.goalWidthM / 2, goalHeight: g.goalHeightM,
    goalDepth: Math.min(2.25, .8 + g.goalHeightM * .4),
    postRadius: g.indoor ? .049 : .045, crossbarRadius: .0475,
    ballRadius: bookedBallRadius(g.ball), barrier,
  };
}

export const bookedBallRadius = (ball: GroundSnapshot["ball"]) => ball === "lowBounce" ? .10 : .11;
