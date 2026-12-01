import {
  AnimationMixer, BoxGeometry, BufferAttribute, Color, Euler, LoopOnce, MathUtils, Mesh, MeshStandardMaterial,
  Object3D, Quaternion, SkinnedMesh, Vector3, type AnimationClip, type Camera,
} from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import seat from "./sidelineSeat.json";
import { venueHash } from "./groundScenery";
import { sampleSidelineActor, type SidelineActor } from "./sidelineDirection";

const gestures = ["watch", "applaud", "film", "point"] as const;
type PhoneGrip = "left" | "right" | "both";
const up = new Vector3(0, 1, 0);

/** Keep a CPU-side source. Each scene receives its own disposable skins and independently posed bones. */
export function readSidelineModel(gltf: Pick<GLTF, "scene" | "animations">) {
  const coat = gltf.scene.getObjectByName("SidelineCoat") as SkinnedMesh | undefined;
  if (!coat?.isSkinnedMesh || !coat.geometry.getAttribute("_zone") ||
      !gltf.scene.getObjectByName("handR") || !gltf.scene.getObjectByName("handL")) {
    throw new Error("Missing sideline character skin");
  }
  const takes = new Map(gltf.animations.map(clip => [clip.name, clip]));
  function requiredTake(name: string): AnimationClip {
    const clip = takes.get(name);
    if (!clip?.tracks.length || !(clip.duration > 0)) throw new Error("Missing sideline action " + name);
    return clip;
  }
  const grip: unknown = requiredTake("film").userData.phoneGrip;
  const phoneGrip: PhoneGrip = grip === "right" || grip === "left" ? grip : "both";
  const bearing: unknown = requiredTake("point").userData.pointBearing;
  const pointBearing = typeof bearing === "number" && Number.isFinite(bearing) ? bearing : 0;
  return { source: gltf.scene, takes: gestures.map(requiredTake), phoneGrip, pointBearing };
}

let loading: Promise<ReturnType<typeof readSidelineModel> | undefined> | undefined;
export function loadSidelineModel() {
  loading ??= new GLTFLoader().loadAsync("/models/touchline/sideline-v1.glb").then(readSidelineModel).catch(() => {
    // Leave the instanced crowd in place when this optional local asset cannot be loaded.
    loading = undefined;
    return undefined;
  });
  return loading;
}

function dressFigure(mesh: SkinnedMesh, actor: SidelineActor, identity: number) {
  const staff = actor.role === "coach" || actor.role === "assistant";
  const jackets = actor.seatTop !== undefined && actor.role === "substitute" ? [0x9a7045] : staff ? [0x334856, 0x3f5151, 0x444b5c] : [0xa08465, 0x78818b, 0x926951, 0x586d6a, 0x796776];
  const skins = [0xbd8a69, 0x966c52, 0x794f3e, 0xdba887, 0xa97758];
  const hair = [0x342922, 0x4e3e32, 0x655649, 0x797674];
  const palette = [jackets[identity % jackets.length], staff ? 0x333f47 : 0x484d51, skins[(identity >>> 5) % skins.length],
    hair[(identity >>> 9) % hair.length], 0x475150, 0x373737, staff ? 0xa5b6b3 : 0x655f55, 0x4a4942, 0x77776b, 0x372e29]
    .map(hex => new Color(hex));
  const geometry = mesh.geometry.clone();
  const zones = geometry.getAttribute("_zone");
  const colors = new Float32Array(zones.count * 3);
  for (let i = 0; i < zones.count; i++) (palette[zones.getX(i)] ?? palette[0]).toArray(colors, i * 3);
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  mesh.geometry = geometry;
  mesh.material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.98 });
  // We cull the whole figure before posing it, including its moving arms and attached phone.
  mesh.frustumCulled = false;
}

function createPhone(root: Object3D, grip: PhoneGrip) {
  const phone = new Mesh(new BoxGeometry(0.146, 0.074, 0.013), new MeshStandardMaterial({ color: 0x282f32, roughness: 0.5 }));
  phone.name = "Sideline phone";
  root.add(phone);
  const hand = root.getObjectByName(grip === "left" ? "handL" : "handR")!;
  const otherHand = root.getObjectByName("handL")!;
  const secondGrip = new Vector3();
  const inverse = new Quaternion();
  const upright = new Quaternion().setFromEuler(new Euler(0, 0, Math.PI / 2));
  const angles = new Euler(-0.10, 0, grip === "both" ? 0 : Math.PI / 2, "YXZ");
  const recording = new Quaternion();
  return (filming: number, yaw: number) => {
    // Maintain a physical grip as the device comes up; rotate its lens towards the field.
    root.worldToLocal(hand.localToWorld(phone.position.set(0, -0.073, 0.022)));
    if (grip === "both" && filming > 0) {
      root.worldToLocal(otherHand.localToWorld(secondGrip.set(0, -0.073, 0.022)));
      phone.position.lerp(secondGrip, 0.5 * filming);
    }
    hand.getWorldQuaternion(phone.quaternion);
    root.getWorldQuaternion(inverse);
    angles.y = yaw;
    recording.setFromEuler(angles);
    phone.quaternion.premultiply(inverse.invert()).multiply(upright).slerp(recording, filming);
  };
}

/** Fit the captured seated knees to this seat height and front edge once, keeping
 * the pelvis, shoe bearing, segment lengths and original direction of knee flexion. */
function fitSeatedShoes(root: Object3D, actor: SidelineActor, seatHeight: number,
  lower: { joint: Object3D; rotation: Quaternion }[]) {
  const fitted = new Map(lower.map(part => [part.joint.name, part.rotation]));
  const pelvis = fitted.get("pelvis")!;
  const origin = new Vector3(0, seatHeight + .095, -.025);
  for (const side of ["L", "R"]) {
    const hip = root.getObjectByName("hip"+side)!, knee = root.getObjectByName("knee"+side)!;
    const ankle = root.getObjectByName("ankle"+side)!;
    const hipQ = fitted.get(hip.name)!, kneeQ = fitted.get(knee.name)!, ankleQ = fitted.get(ankle.name)!;
    const thigh = pelvis.clone().multiply(hipQ), shin = thigh.clone().multiply(kneeQ);
    const shoe = shin.clone().multiply(ankleQ);
    const hipAt = hip.position.clone().applyQuaternion(pelvis).add(origin);
    const upper = knee.position.clone().applyQuaternion(thigh), lowerLeg = ankle.position.clone().applyQuaternion(shin);
    const foot = hipAt.clone().add(upper).add(lowerLeg);
    let low = Infinity, heel = Infinity;
    // Match the ten segments of the trainer outsole in sideline-clothes.mjs.
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI / 5;
      const point = new Vector3(.055 * Math.cos(a), -.084, .043 + .121 * Math.sin(a)).applyQuaternion(shoe).add(foot);
      low = Math.min(low, point.y); heel = Math.min(heel, point.z);
    }
    const target = foot.clone();
    target.y += .005 / root.scale.y - low;
    if (actor.riserZ !== undefined) {
      const edge = (actor.riserZ - actor.z + .020) / root.scale.y;
      target.z += Math.max(0, edge - heel);
    }
    const axis = target.clone().sub(hipAt).normalize();
    const distance = Math.min(target.distanceTo(hipAt), upper.length() + lowerLeg.length() - .0001);
    const along = (distance * distance + upper.lengthSq() - lowerLeg.lengthSq()) / (2 * distance);
    const bend = upper.clone().addScaledVector(axis, -upper.dot(axis)).normalize();
    const kneeAim = axis.clone().multiplyScalar(along).addScaledVector(bend, Math.sqrt(Math.max(0, upper.lengthSq() - along*along)));
    const lowerAim = axis.multiplyScalar(distance).sub(kneeAim);
    const fittedThigh = new Quaternion().setFromUnitVectors(upper.normalize(), kneeAim.normalize()).multiply(thigh);
    const fittedShin = new Quaternion().setFromUnitVectors(lowerLeg.normalize(), lowerAim.normalize()).multiply(shin);
    hipQ.copy(pelvis).invert().multiply(fittedThigh);
    kneeQ.copy(fittedThigh).invert().multiply(fittedShin);
    ankleQ.copy(fittedShin).invert().multiply(shoe);
  }
}

/** The bench supports the pelvis independently of stature. Frame 60 of the licensed seated
 * operator supplies the pelvis, thigh, shin and shoe orientations on the existing skeleton. */
function seatedBase(root: Object3D, actor: SidelineActor) {
  if (actor.seatTop === undefined) return;
  const lower = Object.entries(seat.rotations).map(([name, values]) => ({
    joint: root.getObjectByName(name)!, rotation: new Quaternion().fromArray(values).normalize(),
  }));
  const pelvis = root.getObjectByName("pelvis")!;
  const location = pelvis.position.clone(), captured = pelvis.quaternion.clone(), compensate = new Quaternion();
  const lean = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), actor.leaning ? .32 : .11);
  const restArms = (["L", "R"] as const).flatMap((side, i) => {
    const shoulder = root.getObjectByName("shoulder" + side)!, elbow = root.getObjectByName("elbow" + side)!;
    const hand = root.getObjectByName("hand" + side)!;
    const sign = i === 0 ? -1 : 1;
    const upper = new Quaternion().setFromUnitVectors(elbow.position.clone().normalize(), new Vector3(.06 * sign, -.90, .43).normalize());
    const forearm = new Quaternion().setFromUnitVectors(hand.position.clone().normalize(),
      new Vector3(-.43 * sign, -.38, .82).normalize().applyQuaternion(upper.clone().invert()));
    return [{ joint: shoulder, pose: upper, sampled: shoulder.quaternion.clone() },
      { joint: elbow, pose: forearm, sampled: elbow.quaternion.clone() }];
  });
  const seatHeight = (actor.seatTop - actor.y) / root.scale.y;
  fitSeatedShoes(root, actor, seatHeight, lower);
  return {
    restore() {
      pelvis.position.copy(location);
      pelvis.quaternion.copy(captured);
      for (const arm of restArms) arm.joint.quaternion.copy(arm.sampled);
    },
    apply(chest: Object3D, weight: number) {
      location.copy(pelvis.position);
      captured.copy(pelvis.quaternion);
      for (const { joint, rotation } of lower) joint.quaternion.copy(rotation);
      pelvis.position.set(0, seatHeight + .095, -.025);
      compensate.copy(pelvis.quaternion).invert().multiply(lean).multiply(captured);
      chest.quaternion.premultiply(compensate);
      for (const arm of restArms) {
        arm.sampled.copy(arm.joint.quaternion);
        arm.joint.quaternion.slerp(arm.pose, 1 - weight);
      }
    },
  };
}

function createFigure(model: ReturnType<typeof readSidelineModel>, actor: SidelineActor) {
  const root = clone(model.source);
  root.name = actor.id;
  const identity = venueHash(actor.id);
  const scale = 0.94 + ((identity >>> 13) % 12) / 100;
  root.scale.setScalar(scale);
  root.position.set(actor.x, actor.y, actor.z);
  // Coaches stand a little side-on to leave the signalling arm room. Their feet stay put through a cross.
  root.rotation.y = actor.yaw - (actor.seatTop === undefined && actor.role === "coach" ? MathUtils.clamp(model.pointBearing * 0.66, -0.92, 0.92) : 0);
  dressFigure(root.getObjectByName("SidelineCoat") as SkinnedMesh, actor, identity);
  const movePhone = actor.hasPhone ? createPhone(root, model.phoneGrip) : undefined;
  const mixer = new AnimationMixer(root);
  const actions = model.takes.map(clip => {
    const action = mixer.clipAction(clip);
    action.setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    action.paused = true;
    return action;
  });
  const chest = root.getObjectByName("chest")!;
  const neck = root.getObjectByName("neck")!;
  const baseChest = chest.quaternion.clone(), baseNeck = neck.quaternion.clone(), turn = new Quaternion();
  const seatPose = seatedBase(root, actor);
  const sample = (seconds: number, ball: { x: number; z: number }) => {
    const pose = sampleSidelineActor(actor, seconds, ball);
    // Restore the sampled pose before overlaying a gaze. This is also necessary when seeking the
    // same time twice: Three may leave unchanged animation tracks untouched on its second visit.
    seatPose?.restore();
    chest.quaternion.copy(baseChest);
    neck.quaternion.copy(baseNeck);
    for (const action of actions) {
      const clip = action.getClip();
      const idle = clip.name === "watch";
      action.time = (idle ? pose.watchPhase : pose.phase) * clip.duration;
      action.setEffectiveWeight(idle ? (pose.gesture === "watch" ? 1 : 1 - pose.weight) :
        clip.name === pose.gesture ? pose.weight : 0);
    }
    mixer.update(0);
    baseChest.copy(chest.quaternion);
    baseNeck.copy(neck.quaternion);
    seatPose?.apply(chest, pose.weight);
    const delta = pose.yaw - root.rotation.y;
    const look = MathUtils.clamp(Math.atan2(Math.sin(delta), Math.cos(delta)), -0.92, 0.92);
    let bodyTurn = look * 0.40;
    if (pose.gesture === "point") {
      const arm = delta - model.pointBearing;
      const pointTurn = MathUtils.clamp(Math.atan2(Math.sin(arm), Math.cos(arm)), -0.65, 0.65);
      bodyTurn = MathUtils.lerp(bodyTurn, pointTurn, pose.weight);
    }
    chest.quaternion.premultiply(turn.setFromAxisAngle(up, bodyTurn));
    neck.quaternion.premultiply(turn.setFromAxisAngle(up, MathUtils.clamp(look - bodyTurn, -0.55, 0.55)));
    movePhone?.(pose.gesture === "film" ? pose.weight : 0, look);
    return pose.weight > 0.15 ? pose.gesture : "watch";
  };
  return { root, actor, mixer, sample };
}

/** Animated people are venue scenery. They never enter player picking, scouting facts, or camera targeting. */
export function createSidelineFigures(model: ReturnType<typeof readSidelineModel> | undefined, actors: SidelineActor[]) {
  const figures = model ? actors.map(actor => createFigure(model, actor)) : [];
  const position = new Vector3();
  const visibleActions = new Set<string>();
  return {
    roots: figures.map(figure => figure.root),
    draw(seconds: number, camera: Camera, canvas: Pick<HTMLCanvasElement, "dataset">, ball: { x: number; z: number }, sparse = false) {
      let count = 0;
      visibleActions.clear();
      for (const [i, { root, actor, sample }] of figures.entries()) {
        if (sparse && i % 2) { root.visible = false; continue; }
        // Reject off-camera people before evaluating their four clips. Project the standing body,
        // not the generic skin bounding sphere (it contains off-screen hands at some poses).
        position.set(actor.x, actor.y + 0.10, actor.z).project(camera);
        const footY = position.y;
        position.set(actor.x, actor.seatTop === undefined ? actor.y + root.scale.y * 1.77 : actor.seatTop + root.scale.y * .97, actor.z).project(camera);
        root.visible = position.z >= -1 && position.z <= 1 && Math.abs(position.x) <= 1 &&
          Math.min(footY, position.y) <= 1 && Math.max(footY, position.y) >= -1;
        if (!root.visible) continue;
        visibleActions.add(sample(seconds, ball));
        count++;
      }
      const names = [...visibleActions].sort().join(" ");
      if (canvas.dataset.sidelineActions !== names) canvas.dataset.sidelineActions = names;
      if (canvas.dataset.sidelineCount !== String(count)) canvas.dataset.sidelineCount = String(count);
    },
    dispose() {
      for (const { root, mixer } of figures) { mixer.stopAllAction(); mixer.uncacheRoot(root); }
    },
  };
}
