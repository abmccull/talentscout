/** Garment panels and boot lasts in player-local metres. +Z is the front.
 * Pigment (0..1) only modulates the club palette. Normals follow the displaced
 * cloth, so the folds respond to the ground's actual light direction.
 */
export function cutMatchGarment(joint, zone, angle, u, y, rx, rz, offset, forward) {
  const lateral = Math.sin(angle), depth = Math.cos(angle);
  let x = offset + rx * lateral, z = forward + rz * depth, tone = 1;
  if (rx < .006 || rz < .006) return { x, y, z, zone, tone };
  if (joint.startsWith("hip") && zone === "shorts") {
    const legSide = joint.endsWith("L") ? -1 : 1;
    const drape = Math.cos(5 * angle - 1.5 * u) * .007 * (1 - u);
    // Both pattern halves meet in a centre-front and seat seam above the crotch.
    // The hem follows each moving thigh; the high seam resolves into the waist.
    const blend = Math.max(0, Math.min(1, (y-.805)/.124));
    const t = blend*blend*(3-2*blend);
    const half = .172 - Math.max(0, y-.93)*.25;
    x += (legSide*Math.max(0, legSide*lateral)*half-x)*t + drape*lateral;
    z += ((.112-Math.max(0,y-.93)*.06)*depth-.004-z)*t + drape*depth;
    y -= .011 * Math.max(0, 1 - (y-.725)*24) * (1-Math.max(0,legSide*lateral));
    if (legSide*lateral > .83) zone = "inset";
    tone = .95 + drape*6;
  } else if (joint.startsWith("ankle") && (zone === "boot" || zone === "sole")) {
    // A narrower heel and broad, asymmetric forefoot give the striking foot a
    // recognisable profile. The raised toe and heel separate the outsole from turf.
    const side = joint.endsWith("L") ? -1 : 1;
    const last = 1 + .20*depth;
    x = offset + rx*lateral*last - side*.008*Math.max(0,depth);
    z = forward + rz*Math.sign(depth)*Math.abs(depth)**.87;
    y += .012*Math.max(0,depth)**3 + .004*Math.max(0,-depth);
    if (zone === "boot" && depth < -.45 && y > .04) zone = "bootPanel";
  }
  return { x, y, z, zone, tone };
}
