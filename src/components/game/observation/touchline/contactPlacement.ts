import { Bone, MathUtils, Object3D, Quaternion, Vector3 } from "three";

export interface ContactAnchor {
  ball: { x: number; y: number; z: number };
  plant: { x: number; y: number; z: number };
}

/** Fit a recorded limb to a world-space contact while keeping the captured bend plane and boot/glove orientation. */
export function createContactPlacement(bones: Record<string, Bone>) {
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
  const chain = new Quaternion(),
    endOrientation = new Quaternion(),
    turn = new Quaternion();
  function fit(
    base: Bone,
    middle: Bone,
    end: Bone,
    to: ContactAnchor["ball"],
    endOffset: Vector3,
    weight: number,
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
    const distance = MathUtils.clamp(target.length(), Math.abs(a - b) + 0.0001, a + b - 0.0001);
    direction.copy(target).normalize();
    bend.copy(upper).addScaledVector(direction, -upper.dot(direction));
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
  return {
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
    ball(anchor: ContactAnchor, side: number, phase: number, weight: number, hand: boolean, plant: boolean) {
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
        sole.set(0, -0.075, 0.035);
        fit(
          bones["hip" + other],
          bones["knee" + other],
          bones["ankle" + other],
          anchor.plant,
          sole,
          weight * (1 - MathUtils.smoothstep(near, 0.15, 0.43)),
        );
      }
      // A side-foot touch meets the back quarter of the ball with the instep.
      tip.set(-side * 0.047, 0.012, 0.189);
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
