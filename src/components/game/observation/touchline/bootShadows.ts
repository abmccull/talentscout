import { DynamicDrawUsage, InstancedMesh, MathUtils, Mesh, Object3D, Vector3 } from "three";

/** Contact darkening under each loaded boot. A raised foot leaves its directional
 * cast shadow to the scene light. Both feet of every visible player share one draw. */
export function createBootShadows(roots: readonly Object3D[], template: Mesh, followToeOff = false) {
  const feet = roots.map(root => [root.getObjectByName("ankleL"), root.getObjectByName("ankleR")]);
  const mesh = new InstancedMesh(template.geometry, template.material, roots.length * 2);
  mesh.name = "Boot ground contact";
  mesh.renderOrder = template.renderOrder;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const sole = new Vector3(), toe = new Vector3(), transform = new Object3D();
  let count = 0;
  return {
    mesh,
    begin() { count = 0; },
    pose(index: number) {
      for (const foot of feet[index]) {
        if (!foot) continue;
        foot.updateWorldMatrix(true, false);
        sole.set(0, followToeOff ? -.077 : -.072, followToeOff ? -.043 : .035).applyMatrix4(foot.matrixWorld);
        toe.set(0, followToeOff ? -.037 : -.059, followToeOff ? .176 : .16).applyMatrix4(foot.matrixWorld);
        const lift = Math.max(0, Math.min(sole.y, toe.y));
        if (lift >= .28) continue;
        const weight = 1 - MathUtils.smoothstep(lift, .015, .28);
        // During a forefoot plant the heel can be well above the turf. Keep the
        // grounding at the weight-bearing end rather than sliding a full sole disc.
        const heelWeight = followToeOff ? 1 - MathUtils.smoothstep(sole.y - lift, .025, .14) : 1;
        const toeWeight = followToeOff ? 1 - MathUtils.smoothstep(toe.y - lift, .025, .14) : 1;
        const fraction = toeWeight / (heelWeight + toeWeight);
        if (followToeOff) transform.position.set(MathUtils.lerp(sole.x, toe.x, fraction), .014, MathUtils.lerp(sole.z, toe.z, fraction));
        else transform.position.set((sole.x + toe.x) / 2, .014, (sole.z + toe.z) / 2);
        transform.rotation.y = Math.atan2(toe.x - sole.x, toe.z - sole.z);
        const length = followToeOff ? .105 + .07 * (heelWeight + toeWeight - 1) : .25;
        transform.scale.set((followToeOff ? .116 : .15) * weight, 1, length * weight);
        transform.updateMatrix();
        mesh.setMatrixAt(count++, transform.matrix);
      }
    },
    end() {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
