import { fitLoadedGarment } from "./loadedGarment";
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { footballerBuffers, matchJoints as joints, parts } from "./footballerMesh.mjs";
import { strideCycleMetres } from "@/engine/observation/touchlineMotion";
import {
  applyCapture,
  compileFootballMotions,
  poseRecordedAction,
  type FootballMotionLibrary,
  type RecordedMotion,
} from "./capturedMotion";
import { createContactPlacement, type ContactAnchor } from "./contactPlacement";
import { filmBodyFrame, type FilmBodyFrame } from "@/engine/observation/filmBodyFrame";
import { withTiedHair } from "./tiedHair";
import { athleteAppearance, athleteIdentityHash, fitAthletePoint, type AthleteAppearance } from "./athleteAppearance";
import { matchKitFinish } from "./kitFinish";
import { poseMovingStrike, type ContactPerformance } from "./contactPerformance";
import { browNormal, faceHeader, poseGlancingHeader } from "./headerPerformance";
import type { FootballStep } from "./footballerFootwork";
import { posePressurePerformance, type PressurePerformance } from "./pressurePerformance";
import { poseOutfieldGaze, type OutfieldGaze } from "./outfieldGaze";
import type { KeeperThrowGrip, LowCatchStance } from "./keeperGather";
type RigBuffers = Omit<ReturnType<typeof footballerBuffers>, "normals">;

export interface FootballerPose {
  phase: number;
  stride: number;
  action?:
    | "idle"
    | "scan"
    | "receive"
    | "pass"
    | "shoot"
    | "tackle"
    | "jump"
    | "catch"
    | "throw"
    | "dive"
    | "turn"
    | "run"
    | "shield";
  actionProgress?: number;
  actionWeight?: number;
  travelYaw?: number;
  step?: FootballStep;
  ballLook?: number;
  ballDip?: number;
  gaze?: OutfieldGaze;
  carrying?: boolean;
  keeperSet?: number;
  keeperCup?: boolean;
  throwGrip?: KeeperThrowGrip;
  lowStance?: LowCatchStance;
  revisedSteps?: boolean;
  look?: number;
  side?: -1 | 1;
  seconds?: number;
  speed?: number;
  motion?: RecordedMotion;
  pressure?: PressurePerformance;
  duelActor?: boolean;
  duelTouch?: { anchor: ContactAnchor; weight: number; plant: boolean; plantWeight: number };
  contact?: ContactAnchor;
  documented?: boolean;
  performance?: ContactPerformance;
  physicalContact?: ContactAnchor;
  ballRadius?: number;
  liveBall?: ContactAnchor["ball"];
  heldBall?: ContactAnchor["ball"];
  pickingUp?: boolean;
  gripWeight?: number;
  release?: { anchor: ContactAnchor; phase: number };
}
export interface FootballerOptions {
  contactFilmKit?: boolean;
  tailoredKit?: boolean;
  shirt: number;
  shorts: number;
  skin: number;
  hair?: number;
  hairCut?: number;
  socks?: number;
  keeper?: boolean;
  identity?: string;
  bodyFrame?: FilmBodyFrame;
  number?: number;
}

let canonical: RigBuffers | undefined;
let captures: FootballMotionLibrary = new Map();
let loading: Promise<void> | undefined;
/** CPU buffers remain local to this module. Every mounted match owns its disposable GPU resources. */
export function loadFootballerModel(): Promise<void> {
  if (loading) return loading;
  loading = new GLTFLoader()
    .loadAsync("/models/touchline/footballer-v1.glb")
    .then(({ scene, animations }) => {
      const mesh = scene.getObjectByName("TouchlineKit") as T.SkinnedMesh;
      const geometry = mesh.geometry;
      const zones = geometry.getAttribute("_zone");
      try {
        if (
          mesh.skeleton.bones.length !== joints.length ||
          !zones ||
          !geometry.index
        )
          throw new Error("Unsupported touchline rig");
        canonical = {
          positions: new Float32Array(geometry.getAttribute("position").array),
          joints: new Uint8Array(geometry.getAttribute("skinIndex").array),
          weights: new Float32Array(geometry.getAttribute("skinWeight").array),
          zones: Uint8Array.from({ length: zones.count }, (_, i) =>
            zones.getX(i),
          ),
          tones: Uint8Array.from({ length: zones.count }, (_, i) =>
            Math.round(255 * (geometry.getAttribute("_tone")?.getX(i) ?? 1))),
          indices: new Uint16Array(geometry.index.array),
        };
        captures = compileFootballMotions(animations);
      } finally {
        geometry.dispose();
        mesh.skeleton.dispose();
        for (const material of Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material])
          material.dispose();
      }
    })
    .catch(() => {
      // The lightweight local rig preserves the same kit, palette and bone order
      // when the bundled anatomical mesh cannot be loaded.
      canonical ??= footballerBuffers();
      loading = undefined;
    });
  return loading;
}

function jerseyNumber(number: number, shirt: T.Color, athlete: AthleteAppearance): T.Mesh | undefined {
  if (typeof document === "undefined") return;
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const luminance = 0.2126 * shirt.r + 0.7152 * shirt.g + 0.0722 * shirt.b;
  ctx.fillStyle = luminance > 0.47 ? "#253430" : "#fff1d6";
  ctx.font = "bold 81px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(number), 48, 52, 88);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  // A curved back print follows the rib cage in the ready stance. The smaller
  // front number lets a scout recover their player when the body turns.
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  const point = new T.Vector3();
  function printPanel(front: boolean) {
    const base = positions.length / 3;
    for (let row = 0; row <= 3; row++) for (let col = 0; col <= 4; col++) {
      const u = col/4, v = row/3;
      const x = front ? .070 + (u-.5)*.078 : (.5-u)*.168;
      const y = front ? 1.315 + v*.076 : 1.227 + v*.169;
      const width = .175+.024*T.MathUtils.smoothstep(y,1.24,1.38);
      const depth = .108+.014*Math.sin((y-1.20)/.23*Math.PI);
      const z = (depth+.007)*Math.sqrt(1-(x/width)**2);
      fitAthletePoint(point.set(x, y, front ? z+.003 : -z), athlete);
      positions.push(point.x, point.y-1.18, point.z);
      uvs.push(u, v);
      if (row<3 && col<4) {
        const i = base+row*5+col;
        indices.push(i,i+1,i+5,i+5,i+1,i+6);
      }
    }
  }
  printPanel(false);
  printPanel(true);
  const surface = new T.BufferGeometry();
  surface.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  surface.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  surface.setIndex(indices);
  surface.computeVertexNormals();
  const print = new T.Mesh(surface, new T.MeshLambertMaterial({
    map: texture, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1,
  }));
  print.name = "jerseyNumber";
  return print;
}

export function createFootballer(
  options: FootballerOptions,
  library = captures,
) {
  canonical ??= footballerBuffers();
  const root = new T.Group();
  root.name = "footballer";
  const palette = [
    options.shirt,
    options.shorts,
    options.skin,
    options.hair ?? 0x332923,
    options.socks ?? options.shirt,
    0x292f2d,
    0xb6b7a4,
    0x464c44,
    0xaacabe,
    0x392d25,
    options.shirt,
    0xb9b7a8,
    0xc9b9ac,
    options.skin,
    0x515952,
  ].map((v) => new T.Color(v));
  const identity = options.identity ?? String(options.number ?? 5);
  const h = athleteIdentityHash(identity);
  const athlete = athleteAppearance(h, options.bodyFrame ?? filmBodyFrame(identity));
  const visual = options.hairCut === undefined ? athlete : { ...athlete, hair: options.hairCut };
  const data = visual.hair === 3
    ? withTiedHair(canonical, joints.findIndex(([name]) => name === "head"), parts.indexOf("hair"))
    : canonical;
  const build = (h % 83) / 82, stanceSide = h % 2 === 0 ? -1 : 1;
  const lightKit = palette[0].getHSL({ h: 0, s: 0, l: 0 }).l > 0.45;
  if (lightKit) palette[6].set(0x73817e);
  palette[10].lerp(new T.Color(lightKit ? 0x4e6474 : 0xa1c0a9), lightKit ? 0.25 : 0.18);
  palette[13].multiply(new T.Color(0xdb9e9d));
  // A stable pair of boots provides a second cue for tracking first touches in traffic.
  const boots = [0x222c2a, 0x424945, 0x8c442f, 0x506e82, 0xb6ad8f, 0x30333d];
  const bootIndex = (h >>> 15) % boots.length;
  palette[5].set(boots[bootIndex]);
  palette[14].copy(palette[5]).lerp(new T.Color(0xb8b9a5), .24);
  if (bootIndex === 4) palette[11].set(0x504c42);
  const finish = options.tailoredKit ? matchKitFinish(lightKit, palette[0], palette[6]) : undefined;
  const handIds = joints.flatMap(([name], i) =>
    name.startsWith("hand") ? [i] : [],
  );
  const colors = new Float32Array(data.zones.length * 3);
  const verts = new Float32Array(data.positions);
  const point = new T.Vector3();
  let crown = 0;
  for (let i = 0; i < data.zones.length; i++) {
    const zone =
      options.keeper &&
      data.zones[i] === 2 &&
      handIds.includes(data.joints[i * 4])
        ? parts.indexOf("glove")
        : data.zones[i];
    const pigment = data.tones[i] / 255;
    colors[i*3] = palette[zone].r * pigment;
    colors[i*3+1] = palette[zone].g * pigment;
    colors[i*3+2] = palette[zone].b * pigment;
    const j = i * 3, x = verts[j], z = verts[j + 2];
    fitAthletePoint(point.fromArray(verts, j), visual, parts[zone]).toArray(verts, j);
    crown = Math.max(crown, point.y);
    if (options.contactFilmKit && (zone === 5 || zone === 14) && z < .045) {
      // Keep the striking surfaces in their calibrated positions. Shape the heel counter behind them.
      const heel = T.MathUtils.smoothstep(.045 - z, 0, .07);
      const lateral = x - Math.sign(x) * .123;
      verts[j] += Math.sign(lateral) * .004 * heel * T.MathUtils.smoothstep(Math.abs(lateral), .018, .045);
    }
    if (options.contactFilmKit && options.keeper && zone === 8) {
      // Alternate knuckle panels and a dark cuff separate the glove from the sleeve at reach.
      const cuff = T.MathUtils.smoothstep(point.y, .939, .975);
      const panel = 1.08 - .34 * cuff + .09 * Math.cos((z + Math.abs(x)) * 180);
      for (let axis = 0; axis < 3; axis++) colors[j + axis] *= panel;
    }
    // Drape a shallow tonal panel along the sides of the cloth; faces and boots remain clear at distance.
    if (zone === 0 || zone === 1) {
      const shade =
        Math.abs(x) > (zone === 0 ? 0.128 : 0.17) && z < 0.062 ? 0.84 : 1;
      colors[j] *= shade;
      colors[j + 1] *= shade;
      colors[j + 2] *= shade;
    }
    finish?.(colors, j, zone, x, data.positions[j + 1], z);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(verts, 3));
  geometry.setAttribute(
    "skinIndex",
    new T.Uint8BufferAttribute(data.joints, 4),
  );
  geometry.setAttribute("skinWeight", new T.BufferAttribute(data.weights, 4));
  geometry.setAttribute("color", new T.BufferAttribute(colors, 3));
  geometry.setIndex(new T.BufferAttribute(data.indices, 1));
  geometry.computeVertexNormals();
  // Vary the highlight with the material while retaining one skinned draw per player.
  const roughness = Float32Array.from(data.zones, zone =>
    zone === 5 || zone === 9 ? .44 : zone === 2 || zone === 13 ? .72 : zone === 3 ? .81 : .94);
  geometry.setAttribute("garmentRoughness", new T.BufferAttribute(roughness, 1));
  const material = new T.MeshStandardMaterial({ roughness: 1, metalness: 0, vertexColors: true });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float garmentRoughness; varying float surfaceRoughness;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nsurfaceRoughness = garmentRoughness;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float surfaceRoughness;")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor *= surfaceRoughness;");
  };
  if (options.contactFilmKit) fitLoadedGarment(geometry, data.zones);
  const mesh = new T.SkinnedMesh(geometry, material);
  mesh.name = "matchKit";
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const bones: T.Bone[] = [],
    byName: Record<string, T.Bone> = {};
  const shoulderOffset = (name: string) => name.startsWith("shoulder")
    ? (name.endsWith("L") ? -1 : 1) * athlete.shoulders * .20 : 0;
  joints.forEach(([name, parent, x, y, z]) => {
    const bone = new T.Bone();
    bone.name = name;
    bones.push(bone);
    byName[name] = bone;
    const p = joints.find(([n]) => n === parent);
    bone.position.set(
      x + shoulderOffset(name) - (p ? p[2] + shoulderOffset(p[0]) : 0),
      y - (p?.[3] ?? 0), z - (p?.[4] ?? 0),
    );
    if (parent) byName[parent].add(bone);
    else mesh.add(bone);
  });
  const skeleton = new T.Skeleton(bones);
  mesh.bind(skeleton);
  // Determine where the ball first meets this fitted face/hair silhouette.
  // In the bind pose the head-local outward direction runs across the brow.
  const headIndex = bones.indexOf(byName.head);
  const ankleL = bones.indexOf(byName.ankleL), ankleR = bones.indexOf(byName.ankleR);
  const soleZone = parts.indexOf("sole"), skinZone = parts.indexOf("skin");
  const soles = { L: [] as number[], R: [] as number[] };
  const fittedBounds = {L:new T.Box3(), R:new T.Box3()};
  const bootZones = new Set(["boot","sole","bootPanel","lace"].map(zone => parts.indexOf(zone)));
  const forehead = new T.Vector3(0, .1724, .1097);
  const firmBrow = { left: new T.Vector3(-.015,.13,.105), right: new T.Vector3(.015,.13,.105) };
  const browDepth = { left: -Infinity, right: -Infinity };
  let forward = -Infinity;
  for (let i = 0; i < verts.length / 3; i++) {
    const j = i * 3;
    const joint = data.joints[i * 4];
    if (options.contactFilmKit && (joint === ankleL || joint === ankleR) && bootZones.has(data.zones[i])) {
      fittedBounds[joint === ankleL ? "L" : "R"].expandByPoint(point.fromArray(verts,j).applyMatrix4(skeleton.boneInverses[joint]));
    }
    if (options.contactFilmKit && (joint === ankleL || joint === ankleR) &&
        data.weights[i * 4] >= .999 && data.zones[i] === soleZone) {
      // Rigid outsole vertices include the studs. Keep fitted boot geometry in ankle space.
      point.fromArray(verts, j).applyMatrix4(skeleton.boneInverses[joint]);
      soles[joint === ankleL ? "L" : "R"].push(point.x, point.y, point.z);
    }
    if (joint !== headIndex || data.weights[i * 4] < .999) continue;
    point.fromArray(verts, j);
    if (options.contactFilmKit && data.zones[i] === skinZone) {
      point.applyMatrix4(skeleton.boneInverses[headIndex]);
      // Above the eyebrows, below the hairline. Use the actual rigid skin
      // of this face; the nose, lips and hairstyle never define this patch.
      if (point.y >= .117 && point.y <= .17 && Math.abs(point.x) <= .05 && point.z > .06) {
        for (const side of ["left", "right"] as const) {
          const depth = point.dot(browNormal(side));
          if (depth > browDepth[side]) { browDepth[side] = depth; firmBrow[side].copy(point); }
        }
      }
      point.fromArray(verts, j);
    }
    // A photographic haircut only changes the visible scalp. Retain the
    // calibrated contact surface of this athlete's recorded head movement.
    if (visual !== athlete && parts[data.zones[i]] === "hair")
      fitAthletePoint(point.fromArray(data.positions, j), athlete, "hair");
    const reach = .32 * point.y + .95 * point.z;
    if (reach > forward) { forward = reach; forehead.copy(point); }
  }
  if (forward > -Infinity) {
    byName.head.worldToLocal(forehead);
  }
  if (options.number !== undefined) {
    const print = jerseyNumber(options.number, palette[0], athlete);
    if (print) byName.chest.add(print);
  }
  mesh.scale.set(
    athlete.height, athlete.height, athlete.height,
  );
  root.add(mesh);
  const contacts = createContactPlacement(byName, soles, options.contactFilmKit ? fittedBounds : undefined);
  function pose({
    phase,
    stride,
    action = "idle",
    actionProgress = 0,
    actionWeight = 1,
    travelYaw = 0,
    step,
    ballLook = 0,
    ballDip = 0,
    gaze,
    carrying,
    keeperSet = 0,
    keeperCup = false,
    throwGrip,
    lowStance,
    revisedSteps = false,
    look,
    side = 1,
    seconds = 0,
    speed = stride * 4.4,
    motion,
    pressure,
    duelActor = false,
    duelTouch,
    contact,
    documented = false,
    performance,
    physicalContact,
    ballRadius = .11,
    liveBall,
    heldBall,
    pickingUp,
    gripWeight = 1,
    release,
  }: FootballerPose) {
    // A seek may follow any other action. Clear every channel, including wrists and neck driven only by mocap.
    for (const bone of bones) bone.quaternion.identity();
    const t = T.MathUtils.clamp(actionProgress, 0, 1),
      pace = T.MathUtils.clamp(stride, 0, 1),
      beat = Math.sin(Math.PI * t) * actionWeight;
    const kick = action === "shoot" || action === "pass",
      protect = action === "shield",
      slide = action === "tackle",
      gather = action === "catch",
      leap = action === "jump",
      dive = action === "dive";
    const recordedStrike = performance?.record.motion === "pass" || performance?.record.motion === "shoot";
    const recordedCatch = performance?.record.take === "catch" || performance?.record.take === "drop" || performance?.record.take === "pickup";
    // A tall player can head a dropping ball with a small nod; the same cross
    // asks a shorter athlete to leave the ground. Put the apex at the recorded
    // height before solving the last centimetres against the forehead.
    const jumpHeight = leap && documented && physicalContact
      ? T.MathUtils.clamp((physicalContact.ball.y - ballRadius * .32) / athlete.height - 1.67, -.12, .42)
      : .29;
    const compress = (gather ? 0.19 : slide ? 0.25 : protect ? 0.09 : 0) * beat;
    const swing = Math.sin(phase),
      ready = 1 - pace,
      breath = Math.sin(seconds * 2.05 + build * 5.1) * ready,
      settle = ready * (0.017 + build * 0.024);
    const travel = step?.moving ?? T.MathUtils.smoothstep(speed, 0.05, 0.8);
    const stanceDuration = T.MathUtils.lerp(0.61, 0.365, pace);
    const strideLength = strideCycleMetres(speed) * travel;
    const excursion = Math.min(0.62, (strideLength * stanceDuration) / 2);
    const drop = 0.036 * travel + 0.052 * pace;
    const gait = phase / (Math.PI * 2);
    byName.pelvis.position.set(
      stanceSide * (0.012 + build * 0.013) * ready + swing * travel * 0.024,
      0.938 -
        (0.019 + pace * 0.023) * travel * Math.cos(phase * 2 - 0.6) -
        drop -
        compress -
        settle +
        breath * 0.006 +
        (leap ? jumpHeight : dive ? 0.09 : 0) * beat,
      0,
    );
    byName.pelvis.rotation.set(
      0.025 + pace * 0.1,
      0.09 * swing * pace +
        0.15 * ready * stanceSide +
        (kick ? 0.25 : action === "turn" ? 0.38 : 0) * beat * side,
      swing * 0.024 * pace +
        ready * stanceSide * 0.037 +
        (dive ? side * 1.23 * beat : 0),
    );
    byName.chest.rotation.set(
      0.035 +
        pace * 0.09 +
        (gather ? 0.26 : protect ? 0.11 : kick ? -0.065 : 0) * beat,
      -swing * 0.13 * pace -
        0.11 * ready * stanceSide -
        0.26 * beat * side * (kick ? 1 : 0),
      (protect ? 0.15 : 0) * beat * side,
    );
    byName.head.rotation.set(
      -0.09 * pace - 0.09 * ready + (gather ? 0.33 : leap ? -0.25 : 0) * beat,
      T.MathUtils.clamp(
        look ??
          (action === "scan" ? -0.68 * beat * side : 0.14 * stanceSide * ready),
        -1.25,
        1.25,
      ),
      -0.045 * swing * pace,
    );
    for (const direction of [-1, 1]) {
      const suffix = direction < 0 ? "L" : "R",
        s = phase + (direction === 1 ? 0 : Math.PI);
      const wave = Math.sin(s);
      const cycle = (((gait + (direction === 1 ? 0 : 0.5)) % 1) + 1) % 1;
      const onTurf = cycle <= stanceDuration;
      const recovery = T.MathUtils.clamp(
        (cycle - stanceDuration) / (1 - stanceDuration),
        0,
        1,
      );
      const lift = Math.sin(Math.PI * recovery);
      // The planted boot travels backwards at the actor's ground speed. Toe-off initiates a higher,
      // shorter recovery at running pace. Both feet share the same distance-driven clock after seeking.
      let footZ =
        (onTurf
          ? 1 - (2 * cycle) / stanceDuration
          : 2 * T.MathUtils.smoothstep(recovery, 0, 1) - 1) *
          excursion +
        direction * stanceSide * ready * (0.067 + 0.051 * build);
      let footY =
        0.01 +
        lift * lift * (0.065 + 0.16 * pace) * travel +
        compress +
        settle +
        drop;
      if (direction === side) {
        if (kick) {
          footZ +=
            Math.sin((t - 0.3) * Math.PI * 1.6) *
            beat *
            (action === "shoot" ? 0.49 : 0.3);
          footY += 0.18 * beat;
        }
        if (action === "receive") {
          footZ += 0.22 * beat;
          footY += 0.035 * beat;
        }
        if (slide) {
          footZ += 0.48 * beat;
          footY += 0.035 * beat;
        }
      } else if (kick) footZ += 0.085 * beat;
      if (leap) footY += beat * (direction === side ? 0.15 : 0.065);
      const a = 0.398,
        b = 0.42,
        vertical = 0.813 - footY,
        d = T.MathUtils.clamp(Math.hypot(footZ, vertical), 0.14, a + b - 0.001);
      const hip =
        -Math.atan2(footZ, vertical) -
        Math.acos(
          T.MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1),
        );
      const knee =
        Math.PI -
        Math.acos(
          T.MathUtils.clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1),
        );
      byName["hip" + suffix].rotation.set(
        hip,
        action === "receive" && direction === side
          ? direction * (0.07 * ready + 0.43 * beat)
          : direction * 0.07 * ready,
        direction * (0.026 + ready * 0.055 + (protect ? 0.15 : 0) * beat),
      );
      byName["knee" + suffix].rotation.x = knee;
      const toeOff = onTurf
        ? T.MathUtils.smoothstep(cycle / stanceDuration, 0.67, 1)
        : 1 - T.MathUtils.smoothstep(recovery, 0, 0.55);
      byName["ankle" + suffix].rotation.set(
        -hip - knee + toeOff * travel * (0.27 + 0.28 * pace),
        0,
        direction * 0.013,
      );
      const reach = gather || dive ? 1 : 0;
      byName["shoulder" + suffix].rotation.set(
        wave * 0.57 * pace -
          0.08 +
          direction * stanceSide * 0.2 * ready -
          beat * (0.91 * reach + (leap ? 0.83 : 0)),
        direction * 0.06,
        direction *
          (0.12 +
            ready * (0.09 + 0.08 * build) +
            beat *
              (dive
                ? 0.95
                : protect
                  ? 0.53
                  : kick
                    ? 0.45
                    : leap
                      ? 0.45
                      : 0)),
      );
      byName["elbow" + suffix].rotation.x =
        -0.28 -
        0.67 * pace +
        wave * 0.15 * pace -
        (direction === stanceSide ? 0.27 : 0.08) * ready -
        (gather ? 0.62 : 0) * beat;
      if (action === "throw" && direction === side) {
        byName["shoulder" + suffix].rotation.x +=
          T.MathUtils.lerp(0.8, -1.65, T.MathUtils.smoothstep(t, 0.28, 0.62)) * beat;
        byName["shoulder" + suffix].rotation.z += direction * 0.92 * beat;
        byName["elbow" + suffix].rotation.x -=
          0.82 * Math.sin(Math.min(1, t / 0.7) * Math.PI) * actionWeight;
      }
    }
    let sampled: string | undefined;
    // Keep the same underlying gait at both edges of every action, including a header
    // or throw with a procedural core. Captured events already carry their own envelope.
    const proceduralWeight = action === "run" || action === "idle" ? 0 : beat * beat;
    // A moving defender can use the captured arm/shoulder feint while their boots
    // continue backpedalling or stepping across the runner's path.
    const movingGuard = step && motion?.kind === "defend" ? travel : 0;
    const upperBodyGesture = step && (action === "turn" || action === "scan" || action === "shield");
    const overlay = Math.max(upperBodyGesture ? 0 : proceduralWeight, motion?.weight ?? 0) * (1 - movingGuard);
    const activeGait = travel * (1 - overlay * (recordedStrike ? .52 : 1));
    const cycle = ((gait % 1) + 1) % 1;
    const runWeight = T.MathUtils.smoothstep(speed, 1.55, 3.2);
    root.userData.walking = false;
    root.userData.jogging = false;
    if (activeGait > 0.001) {
      if (runWeight < 0.999) {
        // The walk capture begins on the left heel, the jog on the right.
        sampled = applyCapture(
          library,
          byName,
          "walk",
          (cycle + (library.get("walk")?.rightStrikePhase ?? 0)) % 1,
          activeGait,
          false,
        );
        root.userData.walking = Boolean(sampled);
      }
      const jog = applyCapture(
        library,
        byName,
        "jog",
        cycle,
        activeGait * runWeight,
        false,
      );
      root.userData.jogging = Boolean(jog);
      sampled = jog ?? sampled;
      if (sampled) {
        contacts.keepBootsAboveTurf();
        const support = T.MathUtils.lerp(
          library.get("walk")?.support ?? stanceDuration,
          library.get("jog")?.support ?? stanceDuration,
          runWeight,
        );
        if (!step) contacts.gait(root, cycle, strideLength, support, activeGait, travelYaw);
      }
    }
    if (motion) {
      const lowSave = recordedCatch || Boolean((physicalContact?.keeperRead ? physicalContact.ball.y : contact?.ball.y ?? 2) < .65);
      const primary = poseRecordedAction(
        library,
        byName,
        motion,
        side,
        lowSave,
        (1 - movingGuard) * (recordedStrike ? .58 : recordedCatch && contact && contact.ball.y >= .65 ? .43 : 1),
        pressure?.role === "receiver" && motion.contactAt === pressure.at
          ? pressure.outcome === "turn" ? "cutTouch" : pressure.outcome === "heavy" ? "reachingTouch" : undefined
          : undefined,
      );
      if (primary && look) byName.head.rotateY(look * motion.weight);
      if (primary) contacts.keepBootsAboveTurf();
      sampled = primary ?? sampled;
    }
    if (step) {
      const clear = 1 - overlay;
      const sprint = T.MathUtils.smoothstep(speed, 3.6, 7) * clear;
      const watch = clear * (1 - T.MathUtils.smoothstep(speed, 1, 4.9) * 0.55);
      const acceleration = step.forwardLoad * clear;
      const cornering = step.lateralLoad * clear;
      const shuffle = Math.min(1, (1 - Math.cos(travelYaw)) * 0.7) * clear * travel;
      const set = Math.sin(seconds * (1.42 + build * 0.22) + build * 6.8) * ready * clear;
      const planted = (1 - travel) * clear;
      // A runner projects the chest off the planted foot to accelerate, lowers the
      // hips to brake, and leans toward the centre of the cut. Feet are placed last.
      byName.pelvis.position.x += set * 0.031 + cornering * 0.038;
      byName.pelvis.position.y -= Math.abs(acceleration) * 0.061 + Math.abs(cornering) * 0.038
        + planted * 0.037 + Math.max(shuffle * 0.055, movingGuard * (motion?.weight ?? 0) * 0.083);
      byName.pelvis.rotateX(acceleration * (documented ? .49 : .28) + sprint * .065);
      if (documented) byName.pelvis.position.y -= Math.max(0, -acceleration) * .06;
      byName.pelvis.rotateZ(-cornering * 0.32);
      byName.chest.rotateX(acceleration * 0.22 + sprint * 0.09);
      byName.chest.rotateZ(-cornering * 0.26 - set * 0.028);
      // Share head tracking with the neck and chest, preserving the take's authored
      // timing at contact. At walking pace the torso can open to watch a wide pass.
      byName.chest.rotateY(ballLook * watch * 0.27);
      byName.neck.rotateY(ballLook * watch * 0.23);
      byName.head.rotateY(ballLook * watch * 0.42 + (look ?? 0) * activeGait);
      byName.head.rotateX(ballDip * (clear * 0.68 + (motion?.kind === "receive" ? overlay * 0.38 : 0)));
      byName.chest.rotateX(-set * 0.023);
      for (const direction of [-1, 1]) {
        const suffix = direction < 0 ? "L" : "R";
        const drive = Math.sin(phase + (direction > 0 ? 0 : Math.PI));
        byName["shoulder" + suffix].rotateX(drive * (sprint * 0.24 + Math.max(acceleration, 0) * 0.22));
        byName["shoulder" + suffix].rotateZ(direction * (0.15 * Math.abs(cornering) + 0.025 * set));
        byName["elbow" + suffix].rotateX(-sprint * 0.20);
      }
      if (pressure) {
        posePressurePerformance(byName, library, pressure, side, phase, motion?.contactAt !== undefined ? motion.weight : 0);
      }
      if (documented && action === "scan") {
        byName.neck.rotateY((look ?? 0) * .27);
        byName.chest.rotateY((look ?? 0) * .17);
      }
      if (recordedStrike && performance) poseMovingStrike(byName, performance);
      if (performance?.record.header) poseGlancingHeader(byName, performance.record.header, performance.record.supportFoot, performance.beat);
      if (recordedCatch && performance && physicalContact) {
        const gather = T.MathUtils.smoothstep(performance.beat, 0, 2.8) * performance.weight;
        const low = 1 - T.MathUtils.smoothstep(physicalContact.ball.y, .34, 1.03);
        byName.pelvis.position.y -= gather * (.045 + .105 * low);
        byName.chest.rotateX(gather * (.08 + .24 * low));
      }
      if (performance?.record.motion === "receive" || performance?.record.motion === "dribble") {
        const set = performance.weight;
        const cushion = performance.record.take === "heavy" ? .42 : 1;
        byName.pelvis.position.y -= set * .055 * cushion;
        byName.pelvis.position.x -= side * .036 * performance.load;
        byName.chest.rotateX(.12 * set);
        byName.neck.rotateX(.09 * set);
        byName["shoulder" + (side > 0 ? "L" : "R")].rotateZ(-side * set * .24);
        if (performance.preparedFootwork && performance.record.motion === "receive") {
          const follow = T.MathUtils.smoothstep(performance.beat, 3, 3.85) * set;
          const take = performance.record.take;
          if (take === "acrossBody") {
            byName.chest.rotateY(side * .34 * follow);
            byName.pelvis.rotateY(side * .15 * follow);
          } else if (take === "protect") {
            byName.chest.rotateZ(side * .16 * follow);
            byName["shoulder" + (side > 0 ? "L" : "R")].rotateZ(-side * .38 * follow);
          } else if (take === "heavy") {
            byName.chest.rotateX(.25 * follow);
            byName["shoulder" + (side > 0 ? "R" : "L")].rotateX(-.36 * follow);
          }
        }
      }
      byName.chest.rotateY(step.upperBodyTurn * 0.55);
      byName.neck.rotateY(step.upperBodyTurn * 0.25);
      byName.head.rotateY(step.upperBodyTurn * 0.2);
      if (gaze) poseOutfieldGaze(byName, gaze);
      if (physicalContact?.keeperRead?.missTarget && physicalContact.ball.y < .65 && performance) {
        // Spread the base and drop the lead shoulder for a low, unreachable outside shot.
        const reach = T.MathUtils.smoothstep(performance.beat, 1, 2.8) * (1 - T.MathUtils.smoothstep(performance.beat, 3.55, 5));
        byName.pelvis.position.y -= .23 * reach;
        byName.chest.rotateX(.43 * reach);
        byName.chest.rotateZ(-side * .35 * reach);
        byName.neck.rotateX(.21 * reach);
      }
      if (pickingUp && (performance?.record.take === "pickup" || heldBall)) {
        const reach = heldBall ?? physicalContact?.ball;
        const weight = heldBall ? 1 : T.MathUtils.smoothstep(performance!.beat, .5, 2.8);
        const low = (1-T.MathUtils.smoothstep(reach?.y??1.8,.18,1.15))*weight;
        byName.pelvis.position.y-=.53*low;
        byName.chest.rotateX(.70*low);
        byName.neck.rotateX(.18*low);
      }
      if (physicalContact?.keeperRead?.wrongFoot && performance) {
        const after = -performance.untilContact;
        const weight = T.MathUtils.smoothstep(after, -.25, -.045) * (1 - T.MathUtils.smoothstep(after, .09, .36));
        const {x,z} = physicalContact.keeperRead.wrongFoot;
        const yaw = root.rotation.y;
        byName.pelvis.position.x += (Math.cos(yaw)*x - Math.sin(yaw)*z) * weight;
        byName.pelvis.position.z += (Math.sin(yaw)*x + Math.cos(yaw)*z) * weight;
      }
      if (keeperSet) {
        // Keep the sternum behind the receiving gloves as the knees absorb the delivery.
        byName.pelvis.rotation.x *= 1 - keeperSet;
        byName.pelvis.rotation.z *= 1 - keeperSet;
        byName.chest.rotation.x = T.MathUtils.lerp(byName.chest.rotation.x, .08, keeperSet);
        byName.chest.rotation.z *= 1 - keeperSet;
        byName.neck.rotation.x = T.MathUtils.lerp(byName.neck.rotation.x, .06, keeperSet);
        byName.pelvis.position.z -= .08 * keeperSet;
      }
      if (documented && (heldBall || (recordedCatch && physicalContact))) {
        const grip = heldBall ? (keeperCup ? 1 : gripWeight) : performance ? T.MathUtils.smoothstep(performance.beat, 1, 3) * performance.weight : 0;
        // A wide, low two-hand attempt needs the far shoulder over the ball
        // before the arms close. Feet are solved on their planted targets below.
        const maxReachStep = pickingUp ? .34 : keeperCup ? .18 : undefined;
        contacts.settleForGrip(root, heldBall ?? physicalContact!.ball, ballRadius, athlete.height, grip, undefined, undefined, maxReachStep);
        if (pickingUp) contacts.settleForGrip(root, heldBall ?? physicalContact!.ball, ballRadius, athlete.height, grip, undefined, undefined, .12);
      } else if (physicalContact?.keeperRead?.parryNormal && performance) {
        const reach = T.MathUtils.smoothstep(performance.beat, 1, 2.8) * performance.weight;
        contacts.settleForGrip(root, physicalContact.ball, ballRadius, athlete.height, reach, side, physicalContact.keeperRead.parryNormal);
      }
      const grounded = motion?.kind === "defend" || (!motion && upperBodyGesture) ? travel : activeGait;
      // A footprint fixes the boot on the turf. Between plants the heel folds
      // behind the runner and the knee drives forward in the captured stride.
      // A lateral shuffle still steers its airborne foot across the running line.
      const redirect = Math.min(1, (1 - Math.cos(travelYaw)) * 0.85 + Math.abs(cornering) * 0.55);
      const strike = duelActor && (motion?.kind === "pass" || motion?.kind === "shoot");
      const contactTransition = duelActor && !strike && motion?.contactAt !== undefined ? motion.weight : 0;
      contacts.steps(step, duelActor || (documented && !performance) ? 1 : grounded, T.MathUtils.lerp(redirect, 1, contactTransition),
        strike ? { side, freedom: motion.weight } : undefined, documented, revisedSteps);
      if (!duelActor && !documented) contacts.ready(root, stanceSide * (0.068 + 0.05 * build), planted);
      if (activeGait > 0.001) contacts.clearSwing();
    }
    // Keep the runner recognisable from behind without altering contacts or stride timing.
    const runningStyle = activeGait * runWeight * (heldBall || release ? 0 : 1);
    if (runningStyle > .001) {
      byName.chest.rotateX(athlete.forwardLean * runningStyle);
      byName.shoulderL.rotateX(-swing * athlete.armDrive * runningStyle);
      byName.shoulderR.rotateX(swing * athlete.armDrive * runningStyle);
      byName.shoulderL.rotateZ(-athlete.armCarriage * runningStyle);
      byName.shoulderR.rotateZ(athlete.armCarriage * runningStyle);
      byName.elbowL.rotateX(-athlete.armDrive * runningStyle);
      byName.elbowR.rotateX(-athlete.armDrive * runningStyle);
    }
    if (!documented && contact && motion && motion.kind !== "defend" && (!duelActor || motion.kind === "save")) {
      contacts.ball(contact, side, motion.phase, motion.weight, motion.kind === "save", motion.kind !== "dribble");
    }
    if (duelTouch) contacts.ball(duelTouch.anchor, side, 0.5, duelTouch.weight, false, duelTouch.plant, duelTouch.plantWeight);
    if (physicalContact && performance) {
      const { record, beat, weight } = performance;
      if (record.surface === "glove" || record.surface === "hand") {
        if (recordedCatch) {
          // Reach before flight ends and flex both elbows as the ball comes into the chest.
          // A late blend into the grip is visible as a catch with air between ball and gloves.
          const spilling = record.take === "drop" ? T.MathUtils.smoothstep(beat, 3, 4) : 0;
          const gather = T.MathUtils.smoothstep(beat, 1, 3) * weight * (1 - spilling);
          byName.shoulderL.rotateZ(-.46 * spilling * weight);
          byName.shoulderR.rotateZ(.32 * spilling * weight);
          byName.neck.rotateX(.24 * spilling * weight);
          if (physicalContact.keeperRead && record.take === "drop" && liveBall && performance.untilContact < 0) {
            const after = -performance.untilContact;
            const opening = T.MathUtils.smoothstep(after, 0, .12);
            contacts.gloves(root, liveBall, ballRadius + .13 * opening, athlete.height, 1 - T.MathUtils.smoothstep(after,.25,.40), undefined, undefined, keeperCup);
          } else contacts.gloves(root, heldBall ?? physicalContact.ball, ballRadius, athlete.height, gather, undefined, undefined, keeperCup);
        } else if (physicalContact.keeperRead?.missTarget) {
          const reach = T.MathUtils.smoothstep(beat, 1, 2.85) * (1 - T.MathUtils.smoothstep(beat, 3.6, 5));
          contacts.gloves(root, physicalContact.keeperRead.missTarget, ballRadius, athlete.height, reach, side);
        } else if (record.outcome !== "miss") {
          contacts.gloves(root, physicalContact.ball, ballRadius, athlete.height, T.MathUtils.smoothstep(beat, 1.5, 3) * weight, side,
            physicalContact.keeperRead?.parryNormal);
        }
      } else if (record.surface === "head") {
        const header = record.header;
        if (header) faceHeader(byName.head, header, beat);
        contacts.header(physicalContact.ball, header ? firmBrow[header.side] : forehead, ballRadius, athlete.height,
          weight * T.MathUtils.smoothstep(beat, 1, 3), header && browNormal(header.side));
      } else {
        contacts.recordedBoot(root, physicalContact, performance, side, athlete.height, liveBall);
      }
    }
    if (carrying && !performance && liveBall) contacts.carryBetweenTouches(liveBall, ballRadius, athlete.height, step);
    if (heldBall && !throwGrip) {
      const grip = !documented && motion?.kind === "save" ? T.MathUtils.smoothstep(motion.phase, 0.5, 0.85) : 1;
      if (documented) contacts.gloves(root, heldBall, ballRadius, athlete.height, keeperCup ? 1 : grip * gripWeight, undefined, undefined, keeperCup);
      else contacts.cradle(root, heldBall, grip * gripWeight);
    }
    if (release && !performance) contacts.ball(release.anchor, side, release.phase, 1, true, false);
    if (throwGrip) {
      contacts.gloves(root, throwGrip.ball, ballRadius, athlete.height, throwGrip.supporting, -throwGrip.hand, undefined, true);
      contacts.gloves(root, throwGrip.ball, ballRadius, athlete.height, throwGrip.leading, throwGrip.hand, undefined, true);
    }
    if (lowStance) contacts.lowCatchFeet(lowStance);
    contacts.articulateKnees();
    // Drive the skin from the final solved knee, including procedural foot plants.
    byName.patellaL.quaternion.identity().slerp(byName.kneeL.quaternion, .5);
    byName.patellaR.quaternion.identity().slerp(byName.kneeR.quaternion, .5);
    const folds = mesh.morphTargetInfluences;
    if (folds) {
      folds[0] = T.MathUtils.smoothstep(1 - Math.abs(byName.hipL.quaternion.w), .014, .26);
      folds[1] = T.MathUtils.smoothstep(1 - Math.abs(byName.hipR.quaternion.w), .014, .26);
      folds[2] = T.MathUtils.smoothstep(1 - Math.abs(byName.shoulderL.quaternion.w), .008, .19);
      folds[3] = T.MathUtils.smoothstep(1 - Math.abs(byName.shoulderR.quaternion.w), .008, .19);
    }
    return sampled;
  }
  pose({ phase: 0, stride: 0 });
  return { root, pose, standingHeight: crown * athlete.height };
}
