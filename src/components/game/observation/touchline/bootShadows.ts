import { DynamicDrawUsage, InstancedMesh, MathUtils, Mesh, Object3D, Vector3 } from "three";

/** Contact darkening under each loaded boot. A raised foot leaves its directional
 * cast shadow to the scene light. Both feet of every visible player share one draw. */
export function createBootShadows(roots: readonly Object3D[], template: Mesh) {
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
        sole.set(0, -.072, .035).applyMatrix4(foot.matrixWorld);
        toe.set(0, -.059, .16).applyMatrix4(foot.matrixWorld);
        const lift = Math.max(0, Math.min(sole.y, toe.y));
        if (lift >= .28) continue;
        const weight = 1 - MathUtils.smoothstep(lift, .015, .28);
        transform.position.set((sole.x + toe.x) * .5, .014, (sole.z + toe.z) * .5);
        transform.rotation.y = Math.atan2(toe.x - sole.x, toe.z - sole.z);
        transform.scale.set(.15 * weight, 1, .25 * weight);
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
