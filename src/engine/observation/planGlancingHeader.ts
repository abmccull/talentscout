import type { EyeTestActor } from "./legacyEyeTestFilm";
import type { EyeTestClipV2, GlancingHeader, GroundPoint } from "./touchlineFilmTypes";
import { filmBodyFrame } from "./filmBodyFrame";
import { appearanceDraws, athleteIdentityHash, bodyMaturity, statureScale } from "./filmStature";
import { rounded, trackPosition, within } from "./touchlineMotion";

export interface HeaderDelivery {
  take: GlancingHeader;
  centre: GroundPoint;
  height: number;
  outlet: EyeTestActor;
}

/** Plan the feed around an available forehead and exit lane. Both the arriving
 * and departing balls must stay on the outside of the moving brow plane. */
export function planGlancingHeader(
  clip: EyeTestClipV2, head: EyeTestActor, target: EyeTestActor,
  service: GroundPoint, release: number, at: number, pace: number, hands: boolean,
): HeaderDelivery | undefined {
  const track = clip.tracks[head.id];
  const root = trackPosition(track, at);
  const before = trackPosition(track, at - .05), after = trackPosition(track, at + .05);
  const vx = (after[0] - before[0]) * 10, vz = (after[1] - before[1]) * 10;
  const frame = head.bodyFrame ?? filmBodyFrame(head.id);
  const scale = statureScale(appearanceDraws(athleteIdentityHash(head.id))(), bodyMaturity(frame));
  const height = rounded(1.84 * scale);
  const approach = at - release;
  const incomingX = (root[0] - service[0]) / approach - vx;
  const incomingZ = (root[1] - service[1]) / approach - vz;
  const incomingY = (height - .11) / approach - 4.905 * approach;
  let best: HeaderDelivery | undefined, bestScore = -Infinity;
  for (const outlet of clip.actors) {
    if (outlet.id === head.id || (outlet.id !== target.id &&
      (hands || outlet.side !== head.side || outlet.position === "GK"))) continue;
    const route = clip.tracks[outlet.id];
    let flight = 1, dest = trackPosition(route, at + flight);
    for (let i = 0; i < 3; i++) {
      flight = Math.min(7.95 - at, within(Math.hypot(dest[0] - root[0], dest[1] - root[1]) / pace + .34, .18, 2.35));
      dest = trackPosition(route, at + flight);
    }
    const dx = dest[0] - root[0], dz = dest[1] - root[1];
    const distance = Math.hypot(dx, dz);
    if (distance < 2.5 || flight < .3) continue;
    const ox = dx / flight - vx, oz = dz / flight - vz;
    const oy = ((hands ? .96 : .11) - height) / flight + 4.905 * flight;
    const approachBearing = Math.atan2(incomingZ, incomingX);
    const exitBearing = Math.atan2(oz, ox);
    const deflection = Math.acos(Math.cos(exitBearing - approachBearing));
    // A straight-through feed would cross the skull. Choose a glancing lane
    // before considering a softer, more square defensive return.
    if (deflection < .52) continue;
    const inLen = Math.max(.1, Math.hypot(incomingX, incomingZ));
    const outLen = Math.max(.1, Math.hypot(ox, oz));
    const bearing = Math.atan2(oz / outLen - incomingZ / inLen, ox / outLen - incomingX / inLen);
    const nx = Math.cos(bearing), nz = Math.sin(bearing);
    const towards = -(incomingX * nx + incomingZ * nz + incomingY * .22);
    const away = ox * nx + oz * nz + oy * .22;
    if (towards < 2.5 || away < 2.5) continue;
    const score = (outlet.id === target.id ? 4 : 0) - Math.abs(deflection - 1.5) * 2
      - Math.abs(distance - 10) * .15 + Math.min(away, towards, 6) * .4;
    if (score > bestScore) {
      bestScore = score;
      best = {
        take: { bearing: within(rounded(bearing), -Math.PI, Math.PI), side: Math.sin(exitBearing - bearing) < 0 ? "left" : "right" },
        centre: [rounded(root[0] + .22 * scale * nx), rounded(root[1] + .22 * scale * nz)],
        height, outlet,
      };
    }
  }
  return best;
}
