import { Bone, Box3, MathUtils, Object3D, Quaternion, Vector3 } from "three";
import type { ContactPerformance } from "./contactPerformance";
import { bootBallOffset, bootMarkers, bootSurfaceNormal } from "./bootMarkers";
import type { FootballStep } from "./footballerFootwork";
import type { LowCatchStance } from "./keeperGather";

export interface ContactAnchor {
  ball: { x: number; y: number; z: number };
  plant: { x: number; y: number; z: number };
  origin?: { x: number; z: number };
  approachSide?: { x: number; z: number };
  radius?: number;
  turn?: number;
  keeperRead?: {
    /** Direction of impulse into the loose ball, in world coordinates. */
    parryNormal?: { x: number; y: number; z: number };
    /** A missed reach stops short, and a wide low shot stays near the feet. */
    missTarget?: { x: number; y: number; z: number };
    wrongFoot?: { x: number; z: number };
  };
  firstTouch?: { surface: "instep" | "toe"; ballRadius: number };
}

/** Fit a recorded limb to a world-space contact while keeping the captured bend plane and boot/glove orientation. */
export function createContactPlacement(bones: Record<string, Bone>, soles?: Record<"L" | "R", number[]>,
  shoes?: Record<"L" | "R", Box3>) {
  const target = new Vector3(),
    current = new Vector3(),
    offset = new Vector3(),
    upper = new Vector3(),
    lower = new Vector3(),
    direction = new Vector3(),
    bend = new Vector3(),
    nextUpper = new Vector3(),
    nextLower = new Vector3(),
    tip = new Vector3(),
    groundPoint = new Vector3(),
    sole = new Vector3();
  const hinge = new Vector3(), restDirection = new Vector3(), across = new Vector3();
  const elbowBend = new Vector3();
  const chain = new Quaternion(),
    endOrientation = new Quaternion(),
    shinOrientation = new Quaternion(),
    turn = new Quaternion();

  // Aim a rigid segment while putting its local transverse axis along the knee hinge.
  // A shortest rotation alone leaves an arbitrary twist in the thigh or calf.
  function orientSegment(rest: Vector3, aimed: Vector3, rotation: Quaternion) {
    restDirection.copy(rest).normalize();
    rotation.setFromUnitVectors(restDirection, aimed);
    across.set(1, 0, 0).addScaledVector(restDirection, -restDirection.x).normalize()
      .applyQuaternion(rotation);
    rotation.premultiply(turn.setFromUnitVectors(across, hinge));
  }

  function placeKnee(hip: Bone, knee: Bone, ankle: Bone, distance: number) {
    // A checking or passing player can open a leg from the hip. Boot roll/pitch
    // (including a toe-down backswing) must never reverse its knee bend plane.
    across.set(1, 0, 0).applyQuaternion(endOrientation);
    const yaw = MathUtils.clamp(-across.z, -0.64, 0.64);
    hinge.set(Math.sqrt(1 - yaw * yaw), 0, -yaw);
    bend.crossVectors(direction, hinge);
    if (bend.lengthSq() < 0.000001) {
      bend.set(yaw, 0, Math.sqrt(1 - yaw * yaw));
      bend.addScaledVector(direction, -bend.dot(direction));
    }
    bend.normalize();
    hinge.crossVectors(bend, direction).normalize();
    const a = knee.position.length(), b = ankle.position.length();
    const along = (a * a - b * b + distance * distance) / (2 * distance);
    nextUpper.copy(direction).multiplyScalar(along)
      .addScaledVector(bend, Math.sqrt(Math.max(0, a * a - along * along)));
    nextLower.copy(direction).multiplyScalar(distance).sub(nextUpper).normalize();
    orientSegment(knee.position, nextUpper.normalize(), hip.quaternion);
    orientSegment(ankle.position, nextLower, shinOrientation);
    knee.quaternion.copy(hip.quaternion).invert().multiply(shinOrientation);
    ankle.quaternion.copy(shinOrientation).invert().multiply(endOrientation);
  }

  function fit(
    base: Bone,
    middle: Bone,
    end: Bone,
    to: ContactAnchor["ball"],
    endOffset: Vector3,
    weight: number,
    outwardElbow = 0,
  ) {
    if (weight <= 0.001) return;
    const parent = base.parent!;
    target.set(to.x, to.y, to.z);
    parent.worldToLocal(target).sub(base.position);
    chain.multiplyQuaternions(base.quaternion, middle.quaternion);
    endOrientation.multiplyQuaternions(chain, end.quaternion);
    target.sub(offset.copy(endOffset).applyQuaternion(endOrientation));
    upper.copy(middle.position).applyQuaternion(base.quaternion);
    lower.copy(end.position).applyQuaternion(chain);
    current.copy(upper).add(lower);
    target.lerp(current, 1 - weight);
    const a = middle.position.length(),
      b = end.position.length();
    const desired = target.length();
    let distance = MathUtils.clamp(desired, Math.abs(a - b) + 0.0001, a + b - 0.0001);
    direction.copy(target).normalize();
    if (base.name.startsWith("hip")) {
      // Near full extension a few millimetres of additional reach can abruptly
      // straighten the knee. Ease into the last 2.5 cm as the support takes load.
      const straight = a + b - 0.001, soft = 0.025;
      const over = desired - (straight - soft);
      if (over > 0) distance = MathUtils.lerp(distance, straight - soft * Math.exp(-over / soft), weight);
    }
    bend.copy(upper).addScaledVector(direction, -upper.dot(direction));
    if (outwardElbow) {
      // Cup a caught ball with the wrists inside the elbows. A save take can
      // otherwise fold a forearm through the ball while both palms touch it.
      elbowBend.set(outwardElbow, -.50, -.35);
      elbowBend.addScaledVector(direction, -elbowBend.dot(direction));
      if (elbowBend.lengthSq() > .00001) bend.normalize().lerp(elbowBend.normalize(), weight);
    }
    if (bend.lengthSq() < 0.00001) {
      bend.set(0, 0, base.name.startsWith("hip") ? 1 : -1);
      bend.addScaledVector(direction, -bend.dot(direction));
    }
    const along = (a * a - b * b + distance * distance) / (2 * distance);
    nextUpper
      .copy(direction)
      .multiplyScalar(along)
      .addScaledVector(bend.normalize(), Math.sqrt(Math.max(0, a * a - along * along)));
    nextLower.copy(direction).multiplyScalar(distance).sub(nextUpper);
    turn.setFromUnitVectors(upper.normalize(), nextUpper.normalize());
    base.quaternion.premultiply(turn);
    nextLower.applyQuaternion(turn.copy(base.quaternion).invert()).normalize();
    lower.copy(end.position).applyQuaternion(middle.quaternion).normalize();
    middle.quaternion.premultiply(turn.setFromUnitVectors(lower, nextLower));
    end.quaternion
      .copy(chain.multiplyQuaternions(base.quaternion, middle.quaternion).invert())
      .multiply(endOrientation);
  }
  function dropToReach(side: string, plant: ContactAnchor["plant"], soleDepth: number, surfaceOffset?: Vector3) {
    const foot = bones["ankle" + side];
    foot.updateWorldMatrix(true, false);
    upper.setFromMatrixPosition(bones["hip" + side].matrixWorld);
    lower.setFromMatrixPosition(bones["knee" + side].matrixWorld);
    current.setFromMatrixPosition(foot.matrixWorld);
    const reach = upper.distanceTo(lower) + lower.distanceTo(current) - 0.013;
    if (surfaceOffset) offset.copy(surfaceOffset); else offset.set(0, soleDepth, .035);
    offset.applyMatrix4(foot.matrixWorld).sub(current);
    const dx = plant.x - offset.x - upper.x, dz = plant.z - offset.z - upper.z;
    const height = plant.y - offset.y + Math.sqrt(Math.max(0, reach * reach - dx * dx - dz * dz));
    return Math.max(0, upper.y - height);
  }
  function palmOffset(sign: number, radius: number) {
    return tip.set(-sign * .0726, -.0746, .0697).addScaledVector(offset.set(-sign * .98, -.15, .14).normalize(), radius);
  }
  function levelBoot(foot: Bone, weight: number) {
    foot.getWorldQuaternion(endOrientation);
    direction.set(0, 1, 0).applyQuaternion(endOrientation);
    turn.setFromUnitVectors(direction, bend.set(0, 1, 0));
    endOrientation.premultiply(turn);
    foot.parent!.getWorldQuaternion(chain);
    foot.quaternion.slerp(chain.invert().multiply(endOrientation), weight);
  }
  function aimBoot(foot: Bone, localAxis: Vector3, heading: number, weight: number) {
    foot.getWorldQuaternion(endOrientation);
    localAxis.applyQuaternion(endOrientation);
    const error = Math.atan2(localAxis.z, localAxis.x) - heading;
    const yaw = MathUtils.clamp(Math.atan2(Math.sin(error), Math.cos(error)), -1.35, 1.35);
    turn.setFromAxisAngle(bend.set(0, 1, 0), yaw * weight);
    foot.parent!.getWorldQuaternion(chain);
    foot.quaternion.copy(chain.invert().multiply(turn).multiply(endOrientation));
  }
  // Ball and axis are in ankle space. The bounded sweep finds where the
  // ball's sphere first clears the fitted leather and studs in that direction.
  function clearDistance(bounds: Box3, ball: Vector3, axis: Vector3, radius: number, limit: number) {
    let lo = 0, hi = limit;
    for (let i = 0; i < 8; i++) {
      const mid = (lo + hi) * .5;
      if (bounds.distanceToPoint(nextUpper.copy(ball).addScaledVector(axis, -mid)) < radius) lo = mid;
      else hi = mid;
    }
    return hi;
  }
  function passBesideBall(socket: "L" | "R", ball: ContactAnchor["ball"], radius: number, scale: number, weight: number,
    route: ContactAnchor["approachSide"], support: boolean, receiving = false) {
    if (weight <= .001) return;
    const ankle = bones["ankle" + socket];
    // Treat the boot as a capsule from heel to toe. The fitted ankle and its
    // rigid orientation stay intact while the lifted leg clears a rolling ball.
    ankle.worldToLocal(current.set(ball.x, ball.y, ball.z));
    offset.set(0, -.033, MathUtils.clamp(current.z, -.034, .136));
    ankle.localToWorld(offset).sub(groundPoint.set(ball.x, ball.y, ball.z));
    // The support boot approaches heel first, exposing the studs to the
    // arriving ball. Reserve their swept height through the heel-to-sole roll.
    const safe = radius + (support ? .105 : .112) * scale;
    const distance = offset.length();
    if (distance >= safe + .065) return;
    ankle.getWorldPosition(groundPoint);
    // Bend around the ball on the ankle's own side. This keeps the advancing
    // toe from flipping from one side of the ball to the other at its centre.
    if (route) direction.set(route.x, support ? 1.8 : .75, route.z).normalize();
    else direction.set(groundPoint.x - ball.x, Math.max(.04, groundPoint.y - ball.y) * .95, groundPoint.z - ball.z).normalize();
    const along = direction.dot(offset);
    const away = Math.sqrt(Math.max(0, safe * safe - offset.lengthSq() + along * along)) - along;
    const feather = 1 - MathUtils.smoothstep(distance, safe, safe + .065);
    let excursion = MathUtils.clamp(away, 0, support ? .26 : .31) * feather;
    const bounds = shoes?.[socket];
    if (bounds && !bounds.isEmpty() && bounds.distanceToPoint(current) < radius / scale + .01) {
      // A fitted long toe or pitched instep can project beyond the capsule.
      // Advance the airborne shoe along the known approach until even its
      // fitted box clears the sphere. The small high-side margin avoids grazing.
      ankle.getWorldQuaternion(endOrientation);
      across.copy(direction).applyQuaternion(endOrientation.invert()).multiplyScalar(1 / scale);
      excursion = Math.max(excursion, clearDistance(bounds, current, across, radius / scale + .012, .34));
    }
    groundPoint.addScaledVector(direction, excursion * weight);
    fit(bones["hip" + socket], bones["knee" + socket], ankle, groundPoint, tip.set(0, 0, 0), 1);
    // A high recovering foot may fold upward around a ground ball. When
    // receiving a descending ball from below, that detour crosses the ball.
    const underBall = receiving && ball.y > radius + .10 && ankle.getWorldPosition(groundPoint).y < ball.y;
    if (bounds && weight > .98 && !underBall) {
      // The original route may have placed this swing at full extension.
      // Fold the recovering leg vertically if the horizontal detour hit
      // that limit; planted boots never enter this correction.
      ankle.worldToLocal(current.set(ball.x, ball.y, ball.z));
      if (bounds.distanceToPoint(current) < radius / scale) {
        ankle.getWorldQuaternion(endOrientation);
        across.set(0, 1, 0).applyQuaternion(endOrientation.invert()).multiplyScalar(1 / scale);
        ankle.getWorldPosition(groundPoint).y += clearDistance(bounds, current, across, radius / scale + .01, .22);
        fit(bones["hip" + socket], bones["knee" + socket], ankle, groundPoint, tip.set(0, 0, 0), 1);
      }
    }
  }
  function clearSupportSole(side: "L" | "R") {
    const points = soles?.[side];
    if (!points?.length) return;
    const ankle = bones["ankle" + side];
    ankle.updateWorldMatrix(true, false);
    const m = ankle.matrixWorld.elements;
    let bottom = 0;
    for (let i = 0; i < points.length; i += 3) {
      bottom = Math.min(bottom, m[1] * points[i] + m[5] * points[i + 1] + m[9] * points[i + 2] + m[13]);
    }
    if (bottom >= 0) return;
    // The strike fit can lower the pelvis after gait clearance. Recover the
    // unloaded ankle vertically, retaining its roll and the other leg's contact.
    groundPoint.setFromMatrixPosition(ankle.matrixWorld);
    groundPoint.y -= bottom;
    fit(bones["hip" + side], bones["knee" + side], ankle, groundPoint, tip.set(0, 0, 0), 1);
  }
  return {
    lowCatchFeet(stance: LowCatchStance) {
      for (const socket of ["L", "R"] as const) {
        const sign = socket === "L" ? -1 : 1, ankle = bones["ankle" + socket];
        levelBoot(ankle, stance.weight);
        aimBoot(ankle, direction.set(0, 0, 1), stance.heading - sign * .55, stance.weight);
        fit(bones["hip" + socket], bones["knee" + socket], ankle, sign < 0 ? stance.left : stance.right, bootMarkers.sole, stance.weight);
      }
    },
    carryBetweenTouches(ball: ContactAnchor["ball"], radius: number, scale: number, plan: FootballStep | undefined) {
      for (const socket of ["L","R"] as const) {
        const support = socket === "L" ? plan?.left.support : plan?.right.support;
        passBesideBall(socket, ball, radius, scale, 1 - MathUtils.smoothstep(support ?? 0, .6, .95), undefined, false);
      }
    },
    settleForGrip(root: Object3D, ball: ContactAnchor["ball"], radius: number, scale: number, weight: number, side?: number, palm?: ContactAnchor["ball"], maxShift?: number) {
      if (weight < .001) return;
      let worst = 0;
      root.getWorldQuaternion(endOrientation);
      for (const sign of [-1, 1]) {
        if (side && sign !== side) continue;
        const socket = sign < 0 ? "L" : "R";
        bones["shoulder" + socket].getWorldPosition(upper);
        const reach = (bones["elbow" + socket].position.length() + bones["hand" + socket].position.length()) * scale;
        chain.copy(endOrientation);
        if (palm) {
          across.set(-sign * .98, -.15, .14).normalize().applyQuaternion(chain);
          chain.premultiply(turn.setFromUnitVectors(across, bend.set(palm.x,palm.y,palm.z)));
        }
        target.set(ball.x, ball.y, ball.z).sub(palmOffset(sign, radius / scale).multiplyScalar(scale).applyQuaternion(chain)).sub(upper);
        const missing = target.length() - reach + .005;
        if (missing > worst) { worst = missing; direction.copy(target).normalize(); }
      }
      if (worst > 0) {
        // Take the last few centimetres with the body while the arms close.
        // This goes before the feet are set, so a forearm never has to stretch.
        bones.pelvis.position.addScaledVector(direction.applyQuaternion(endOrientation.invert()), Math.min(maxShift ?? (palm ? .16 : .11), worst) / scale * weight);
      }
    },
    articulateKnees() {
      // The free-swing leg can be purely FK. Give it the same hinge as its
      // weight-bearing frames without changing either captured ankle transform.
      for (const side of ["L", "R"]) {
        const hip = bones["hip" + side], knee = bones["knee" + side], ankle = bones["ankle" + side];
        chain.multiplyQuaternions(hip.quaternion, knee.quaternion);
        endOrientation.multiplyQuaternions(chain, ankle.quaternion);
        direction.copy(knee.position).applyQuaternion(hip.quaternion)
          .add(offset.copy(ankle.position).applyQuaternion(chain));
        const distance = direction.length();
        if (distance <= 0.0001) continue;
        direction.multiplyScalar(1 / distance);
        placeKnee(hip, knee, ankle, distance);
      }
    },
    clearSwing() {
      // Bending the hips to cut or brake can bring a recovering toe just below
      // ground. Lift that ankle independently so the opposite plant stays fixed.
      for (const side of ["L", "R"]) {
        const foot = bones["ankle" + side];
        foot.updateWorldMatrix(true, false);
        const heel = groundPoint.set(0, -0.068, -0.043).applyMatrix4(foot.matrixWorld).y;
        const toe = groundPoint.set(0, -0.068, 0.128).applyMatrix4(foot.matrixWorld).y;
        if (Math.min(heel, toe) >= -0.006) continue;
        groundPoint.setFromMatrixPosition(foot.matrixWorld);
        groundPoint.y -= Math.min(heel, toe);
        fit(bones["hip" + side], bones["knee" + side], foot, groundPoint, tip.set(0, 0, 0), 1);
      }
    },
    ready(root: Object3D, stagger: number, weight: number) {
      if (weight <= 0.001) return;
      for (const sign of [-1, 1]) {
        const side = sign < 0 ? "L" : "R";
        const at = root.localToWorld(groundPoint.set(sign * 0.145, 0.009, sign * stagger));
        fit(bones["hip" + side], bones["knee" + side], bones["ankle" + side], at, sole.set(0, -0.072, 0.035), weight);
      }
    },
    steps(plan: FootballStep, weight: number, redirect: number, swing?: { side: number; freedom: number }, rollThrough = false, revised = false) {
      if (weight <= 0.001) return;
      let lowerHips = 0;
      // On a long lateral step the straight-line distance to the sole can exceed
      // the leg's reach. Sink the hips onto the support leg before fitting either
      // ankle. Stretching the leg or letting the support foot float loses weight.
      for (const side of ["L", "R"]) {
        const step = side === "L" ? plan.left : plan.right;
        const load = step.support * (swing?.side === (side === "L" ? -1 : 1) ? 1 - swing.freedom : 1);
        if (load < 0.001) continue;
        const foot = bones["ankle" + side];
        // A captured recovery boot may still be pitched toe-down when it meets
        // the new lateral footprint. Roll it onto its sole during weight bearing.
        levelBoot(foot, load * weight);
        lowerHips = Math.max(lowerHips, dropToReach(side, step.point, revised ? bootMarkers.sole.y : -.072) * (revised ? MathUtils.smoothstep(load,0,.9) : load));
      }
      bones.pelvis.position.y -= Math.min(revised ? .17 : .14, lowerHips) * weight / bones.pelvis.parent!.matrixWorld.elements[5];
      for (const side of ["L", "R"] as const) {
        const step = side === "L" ? plan.left : plan.right;
        // Meet the next footprint before heel strike. Switching IK on only after
        // contact makes a sprinting boot snap forward in the first two frames.
        const freedom = swing?.side === (side === "L" ? -1 : 1) ? swing.freedom : 0;
        const influence = weight * (1 - freedom) * (1 - step.lift * (1 - redirect));
        if (influence <= 0.001) continue;
        const foot = bones["ankle" + side];
        const roll = rollThrough ? step.toeOff ?? 0 : 0;
        sole.set(0, revised ? bootMarkers.sole.y : -.072, .035);
        groundPoint.set(step.point.x, step.point.y, step.point.z);
        if (roll > 0) {
          // Swap the support marker continuously from mid-sole to the ball
          // of the foot; the last centimetres of the stride pivot on the toe.
          const forefoot = .094 * roll;
          foot.rotateX(.42 * roll);
          sole.z += forefoot;
          groundPoint.x += Math.cos(plan.hipsHeading) * forefoot;
          groundPoint.z += Math.sin(plan.hipsHeading) * forefoot;
        }
        fit(bones["hip" + side], bones["knee" + side], foot, groundPoint, sole, influence);
      }
    },
    recordedBoot(root: Object3D, anchor: ContactAnchor, performance: ContactPerformance, side: number, scale: number, liveBall?: ContactAnchor["ball"]) {
      const { record, beat, load, weight } = performance;
      const surface = record.surface;
      if (surface === "head" || surface === "glove" || surface === "hand" || !anchor.radius || !anchor.origin) return;
      const socket = side > 0 ? "R" : "L", other = side > 0 ? "L" : "R";
      const strike = record.motion === "pass" || record.motion === "shoot";
      const plant = record.motion === "dribble" ? 0 : MathUtils.smoothstep(load, 0, .90);
      const foot = bones["ankle" + socket];
      // Meet a ground ball with the side of the boot. A dribble capture can
      // otherwise arrive toe-down while the athlete is still travelling.
      const flatten = MathUtils.smoothstep(beat, 1.6, 3) * (1 - MathUtils.smoothstep(beat, 3, 4.3));
      levelBoot(foot, flatten);
      if (performance.openPass) {
        const open = MathUtils.smoothstep(beat, .15, 2.5) * (1 - MathUtils.smoothstep(beat, 3.65, 5));
        aimBoot(foot, bootSurfaceNormal(direction, side, surface), record.heading, open);
        aimBoot(bones["ankle" + other], direction.set(0, 0, 1), record.heading, open);
      }
      const swing = strike ? performance.swing : 0, lift = strike ? performance.lift : 0;
      // The moving athlete brings their swing into contact from their current
      // stride, then carries it out toward the recorded outlet. Zero offset at impact.
      const movement = Math.min(1, Math.abs(beat - 3)) * .74;
      groundPoint.set(anchor.ball.x + Math.cos(record.heading) * swing + (root.position.x - anchor.origin.x) * movement,
        anchor.ball.y + lift, anchor.ball.z + Math.sin(record.heading) * swing + (root.position.z - anchor.origin.z) * movement);
      if (strike && liveBall && performance.untilContact > 0 && performance.untilContact < .17) {
        // The final swing closes on the moving ball, along the actual boot
        // surface normal. A free-running swing toward the future impact spot
        // can pass through a rolling ball several frames before release.
        foot.getWorldQuaternion(endOrientation);
        bootSurfaceNormal(direction, side, surface).applyQuaternion(endOrientation);
        const horizontal = Math.max(.3, direction.x * direction.x + direction.z * direction.z);
        const closing = Math.min(.24, performance.untilContact * (record.take === "shot" ? 4.8 : 3.6)) / horizontal;
        current.set(liveBall.x - direction.x * closing, liveBall.y + (performance.openPass ? lift : 0), liveBall.z - direction.z * closing);
        groundPoint.lerp(current, 1 - MathUtils.smoothstep(performance.untilContact, .075, .17));
      }
      const receiving = record.motion === "receive" || record.motion === "dribble";
      if (performance.preparedFootwork && receiving && liveBall) {
        const until = performance.untilContact;
        if (until > 0 && until < .13) {
          // The ball is still coming in. Bring the medial face or toe to
          // its moving shell over the last stride, closing the gap at impact.
          foot.getWorldQuaternion(endOrientation);
          bootSurfaceNormal(direction, side, surface).applyQuaternion(endOrientation);
          const clearance = Math.min(.17, 2.8 * until);
          current.set(liveBall.x, liveBall.y, liveBall.z).addScaledVector(direction, -clearance);
          groundPoint.lerp(current, 1 - MathUtils.smoothstep(until, .065, .13));
        } else if (until < 0 && record.motion === "receive") {
          const absorb = MathUtils.smoothstep(-until, 0, .11) * (1 - MathUtils.smoothstep(beat, 4, 5));
          // Draw the foot back under the hip for a cushion. A heavy touch
          // leaves the boot behind; an across-body touch accompanies the exit.
          if (record.take === "cushion" || record.take === "protect") {
            groundPoint.x += (root.position.x - anchor.ball.x) * .40 * absorb;
            groundPoint.z += (root.position.z - anchor.ball.z) * .40 * absorb;
          } else if (record.take === "acrossBody") {
            current.set(liveBall.x - anchor.ball.x, 0, liveBall.z - anchor.ball.z).clampLength(0, .14);
            groundPoint.addScaledVector(current, absorb);
          }
        }
      }
      const radius = anchor.radius / scale;
      bootBallOffset(tip, side, radius, surface);
      const aim = weight * (strike ? 1 : smoothReach(beat));
      if (strike && plant > .001) levelBoot(bones["ankle" + other], plant);
      const drop = Math.max(plant * dropToReach(other, anchor.plant, bootMarkers.sole.y),
        aim * dropToReach(socket, groundPoint, 0, tip));
      // Carry the hips over the support leg after a moving pass. A rigid
      // pelvis can pull a fully loaded boot off the turf in the recovery.
      const settle = performance.preparedFootwork && performance.openPass
        ? MathUtils.smoothstep(-performance.untilContact, 0, .017) * load : 0;
      const dropLimit = performance.clearance && record.motion === "receive" ? .13 : .08 + .05 * settle;
      bones.pelvis.position.y -= Math.min(dropLimit, drop) / scale;
      if (plant > .001) {
        fit(bones["hip" + other], bones["knee" + other], bones["ankle" + other], anchor.plant, bootMarkers.sole, plant);
      }
      fit(bones["hip" + socket], bones["knee" + socket], foot, groundPoint, tip, aim);
      if (performance.clearance && liveBall) {
        if (strike && performance.untilContact > 0) {
          passBesideBall(other, liveBall, anchor.radius, scale, 1 - MathUtils.smoothstep(load, .65, .90), anchor.approachSide, true);
          passBesideBall(socket, liveBall, anchor.radius, scale, MathUtils.smoothstep(performance.untilContact, .06, .13), undefined, false);
        } else if (performance.preparedFootwork && receiving && performance.untilContact > 0) {
          passBesideBall(socket, liveBall, anchor.radius, scale,
            MathUtils.smoothstep(performance.untilContact, .003, .016), undefined, false, record.motion === "receive");
        } else if (record.motion === "dribble") {
          passBesideBall(socket, liveBall, anchor.radius, scale,
            MathUtils.smoothstep(Math.abs(performance.untilContact), .012, .055), undefined, false);
        }
      }
      if (strike && plant < 1) clearSupportSole(other);
    },
    gloves(root: Object3D, ball: ContactAnchor["ball"], radius: number, scale: number, weight: number, side?: number, parryNormal?: ContactAnchor["ball"], cup = false) {
      for (const sign of [-1, 1]) {
        const socket = sign < 0 ? "L" : "R";
        const hand = bones["hand" + socket];
        if (side && sign !== side) {
          if (parryNormal && ball.y < .65) {
            // Keep the balancing arm up and behind the striking palm on low one-handed saves.
            groundPoint.set(ball.x-.23*parryNormal.x,ball.y+.33,ball.z-.23*parryNormal.z);
            fit(bones["shoulder"+socket],bones["elbow"+socket],hand,groundPoint,tip.set(0,0,0),weight);
          }
          continue;
        }
        // Cup the ball between the inside faces of the open hands. Each target
        // is tangent to the deformed leather shell, expressed in wrist space.
        root.getWorldQuaternion(endOrientation);
        if (parryNormal) {
          direction.set(-sign * .98, -.15, .14).normalize().applyQuaternion(endOrientation);
          across.set(parryNormal.x, parryNormal.y, parryNormal.z);
          endOrientation.premultiply(turn.setFromUnitVectors(direction, across));
        }
        hand.parent!.getWorldQuaternion(chain);
        hand.quaternion.slerp(chain.invert().multiply(endOrientation), weight);
        palmOffset(sign, radius / scale);
        fit(bones["shoulder" + socket], bones["elbow" + socket], hand, ball, tip, weight, cup ? sign : 0);
      }
    },
    header(ball: ContactAnchor["ball"], forehead: Vector3, radius: number, scale: number, weight: number, normal?: Vector3) {
      // The jump and neck lead the contact. Fit the final centimetres of
      // elevation to the forehead of the particular athlete in the film.
      const head = bones.head;
      tip.copy(forehead).addScaledVector(normal ?? offset.set(0, .32, .95).normalize(), radius / scale);
      head.localToWorld(tip);
      const pelvisParent = bones.pelvis.parent!;
      pelvisParent.worldToLocal(tip);
      pelvisParent.worldToLocal(groundPoint.set(ball.x, ball.y, ball.z));
      groundPoint.sub(tip).clampLength(0, .20);
      bones.pelvis.position.addScaledVector(groundPoint, weight);
    },
    cradle(root: Object3D, ball: ContactAnchor["ball"], weight: number) {
      // Bring each palm to its own side of the ball as the keeper pulls it into the chest.
      for (const sign of [-1, 1]) {
        const side = sign < 0 ? "L" : "R";
        groundPoint.set(sign * 0.084, 0, 0).applyQuaternion(root.quaternion);
        groundPoint.x += ball.x;
        groundPoint.y += ball.y;
        groundPoint.z += ball.z;
        fit(
          bones["shoulder" + side],
          bones["elbow" + side],
          bones["hand" + side],
          groundPoint,
          tip.set(0, -0.055, 0.02),
          weight,
        );
      }
    },
    gait(root: Object3D, phase: number, stride: number, support: number, weight: number, travelYaw: number) {
      for (const sign of [-1, 1]) {
        const leg = sign === 1 ? "R" : "L";
        const p = (phase + (sign === 1 ? 0 : 0.497)) % 1;
        if (p >= support) continue;
        const fraction = p / support;
        const blend = MathUtils.smoothstep(fraction, 0, 0.12) * (1 - MathUtils.smoothstep(fraction, 0.76, 1));
        sole.set(0, -0.072, 0.035);
        const step = (0.5 - fraction) * stride * support;
        const anchor = root.localToWorld(groundPoint.set(sign * 0.129 + Math.sin(travelYaw) * step, 0.009, Math.cos(travelYaw) * step));
        fit(bones["hip" + leg], bones["knee" + leg], bones["ankle" + leg], anchor, sole, blend * weight);
      }
    },
    ball(anchor: ContactAnchor, side: number, phase: number, weight: number, hand: boolean, plant: boolean, plantWeight = weight) {
      const socket = side < 0 ? "L" : "R",
        other = side < 0 ? "R" : "L";
      const near = Math.abs(phase - 0.5);
      if (hand) {
        // The ball centre sits just beyond the glove surface at extension.
        tip.set(0, -0.1, 0.06);
        fit(
          bones["shoulder" + socket],
          bones["elbow" + socket],
          bones["hand" + socket],
          anchor.ball,
          tip,
          weight * (1 - MathUtils.smoothstep(near, 0.035, 0.31)),
        );
        return;
      }
      if (plant) {
        const load = plantWeight * (1 - MathUtils.smoothstep(near, 0.15, 0.43));
        // At a strike the support sole may have to reach a different patch of
        // turf than the interrupted stride. Transfer weight onto that actual boot.
        const drop = Math.min(0.16, dropToReach(other, anchor.plant, -0.075));
        bones.pelvis.position.y -= load * drop / bones.pelvis.parent!.matrixWorld.elements[5];
        sole.set(0, -0.075, 0.035);
        fit(
          bones["hip" + other],
          bones["knee" + other],
          bones["ankle" + other],
          anchor.plant,
          sole,
          load,
        );
      }
      // A side-foot touch meets the back quarter of the ball with the instep.
      tip.set(-side * 0.047, 0.012, 0.189);
      if (anchor.firstTouch) {
        const { ballRadius, surface } = anchor.firstTouch;
        // The solver targets the centre. Extend from the leather surface by one
        // ball radius along its outward normal so the visible boot touches the shell.
        if (surface === "toe") {
          tip.set(-side * 0.012, -0.042 + ballRadius * 0.30, 0.174 + ballRadius * 0.95);
        } else {
          tip.set(-side * (0.045 + ballRadius * 0.87), -0.041 + ballRadius * 0.39, 0.115 + ballRadius * 0.30);
        }
      }
      fit(
        bones["hip" + socket],
        bones["knee" + socket],
        bones["ankle" + socket],
        anchor.ball,
        tip,
        weight * (1 - MathUtils.smoothstep(near, 0.025, 0.24)),
      );
    },
    keepBootsAboveTurf() {
      // Heel and toe can exchange support during a push-off. Avoid sinking either end through the turf.
      let minimum = Infinity;
      for (const foot of [bones.ankleL, bones.ankleR]) {
        minimum = Math.min(
          minimum,
          foot.localToWorld(groundPoint.set(0, -0.068, -0.043)).y,
          foot.localToWorld(groundPoint.set(0, -0.068, 0.128)).y,
        );
      }
      if (minimum < -0.006) bones.pelvis.position.y -= minimum;
    },
  };
}

function smoothReach(beat: number) {
  return MathUtils.smoothstep(beat, 1.5, 3) * (1 - MathUtils.smoothstep(beat, 3, 4.5));
}
