import {
  AmbientLight, BufferGeometry, CanvasTexture, CircleGeometry, Color, DataTexture, DirectionalLight, Fog,
  Float32BufferAttribute, HemisphereLight, InstancedMesh, LineBasicMaterial, LineSegments, SkinnedMesh,
  Frustum, Material, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, RingGeometry, Scene, Sphere, Texture,
  Vector3, WebGLRenderer, SRGBColorSpace, LinearFilter, PCFShadowMap, TextureLoader, EquirectangularReflectionMapping,
} from "three";
import { sampleTouchlineFilm, type EyeTestActor, type EyeTestPossession } from "@/engine/observation/eyeTestPossessions";
import { createFilmPoseSampler } from "./filmFootballer";
import { createBallRoll, createRecordedBallRoll, matchBallRadius } from "./matchBallRoll";
import type { GroundSnapshot } from "@/engine/world/observationGrounds";
import { createFootballer, createGroundScene, createMatchBall, loadFootballerModel } from "./touchlineAssets";
import type { LensAngle } from "./filmCamera";
import { createPassageCamera } from "./passageCamera";
import { directSideline } from "./sidelineDirection";
import { createSidelineFigures, loadSidelineModel } from "./sidelineFigures";
import { buildStaticSideline } from "./venueDressing";
import { loadNaturalGrass } from "./surfaceFinish";
import { loadBroadleaf } from "./broadleaf";
import { groundLightRig } from "./groundLighting";
import { createBootShadows } from "./bootShadows";
import { filmSkinPalette as skinTones, filmHairPalette as hairTones } from "@/engine/observation/filmPortraitAppearance";

interface Footprint {
  id: string;
  headY: number;
  footY: number;
  x: number;
  depth: number;
}

function paletteIdentity(identity: string): number {
  let value = 0;
  for (let i = 0; i < identity.length; i++) value = (value * 31 + identity.charCodeAt(i)) >>> 0;
  return value;
}

export function createRecordedFootballer(actor: EyeTestActor, contactFilmKit = false, floodlit = false, tailoredKit = false) {
  const identity = paletteIdentity(actor.id), dark = actor.side === "dark", keeper = actor.position === "GK";
  const appearance = contactFilmKit ? actor.appearance : undefined;
  // An alternate stocking retains the team hue and separates the shin from dark artificial turf.
  const darkShirt = floodlit ? 0x315f62 : 0x194d43;
  const darkSocks = floodlit ? 0x84aaa0 : 0x326950;
  return createFootballer({
    identity: actor.id, bodyFrame: actor.bodyFrame, number: actor.shirt, keeper, contactFilmKit, tailoredKit,
    shirt: keeper ? (dark ? 0xb08a4c : 0x68618e) : (dark ? darkShirt : 0xece7d7),
    shorts: dark ? 0x1c3536 : 0x424955, socks: dark ? darkSocks : 0xe8dfca,
    skin: skinTones[appearance?.skin ?? identity % skinTones.length],
    hair: hairTones[appearance?.hair ?? (identity >>> 4) % hairTones.length],
    hairCut: appearance?.cut,
  });
}

function paintSky(ground: GroundSnapshot, scene: Scene, centre: { x: number; z: number }, detailed: boolean) {
  const evening = ground.light === "floodlights";
  const covered = ground.weather === "rain" || ground.weather === "overcast";
  const top = ground.indoor ? "#655e58" : evening ? "#213148" : covered ? "#a5b5b9" : "#85acba";
  const horizon = ground.indoor ? "#c3b091" : evening ? "#9b8884" : "#e4e2ce";
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext("2d")!;
  const sky = ctx.createLinearGradient(0, 0, 0, canvas.height);
  sky.addColorStop(0, top);
  sky.addColorStop(0.48, horizon);
  sky.addColorStop(1, horizon);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (!ground.indoor) {
    let seed = paletteIdentity(ground.groundId + ground.weather);
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    for (let band = 0; band < (covered ? 95 : 38); band++) {
      const x = random() * 580 - 34, y = random() * 85 - 10, width = 18 + random() * 90;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(width, 3 + random() * 11);
      const haze = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      haze.addColorStop(0, evening ? "rgba(215,185,165,0.11)" : "rgba(246,242,227,0.21)");
      haze.addColorStop(1, "rgba(246,242,227,0)");
      ctx.fillStyle = haze;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  scene.background = texture;
  const light = groundLightRig(ground, centre, detailed);
  scene.fog = new Fog(light.ambientFog, light.fogNear, light.fogFar);
  scene.add(new HemisphereLight(light.sky, light.bounce, light.skyPower));
  const sun = new DirectionalLight(light.key, light.keyPower);
  sun.position.set(...light.source);
  sun.target.position.set(centre.x, 0, centre.z);
  // A directional shadow camera needs space ahead of its near plane. A hall fixture
  // sits only a few metres high: preserve its bearing while covering the whole take.
  sun.position.sub(sun.target.position).normalize().multiplyScalar(48).add(sun.target.position);
  sun.castShadow = true;
  sun.shadow.camera.left = sun.shadow.camera.bottom = -21;
  sun.shadow.camera.right = sun.shadow.camera.top = 21;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 88;
  sun.shadow.mapSize.set(1024,1024);
  sun.shadow.normalBias = .035;
  sun.shadow.bias = -.00035;
  sun.shadow.radius = 2.4;
  sun.shadow.intensity = light.shadow;
  scene.add(sun, sun.target);
  scene.add(new AmbientLight(new Color("#c8d8e8"), .18));
  const bounce = new DirectionalLight(light.rim, light.rimPower);
  bounce.position.set(...light.rimDirection);
  bounce.target = sun.target;
  scene.add(bounce);
  return { texture, sun };
}

function groundShadow(): Mesh {
  const geometry = new CircleGeometry(1, 22);
  geometry.rotateX(-Math.PI / 2);
  const size = 32, pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const d = Math.hypot(2 * (x + .5) / size - 1, 2 * (y + .5) / size - 1);
    const alpha = Math.round(255 * Math.max(0, 1 - d * d) ** 2.6);
    pixels.set([255,255,255,alpha], 4 * (y * size + x));
  }
  const map = new DataTexture(pixels,size,size);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  const material = new MeshBasicMaterial({ color: "#10211d", map, transparent: true, opacity: .47, depthWrite: false });
  const disk = new Mesh(geometry, material);
  disk.scale.set(.56, 1, .35);
  disk.renderOrder = 2;
  return disk;
}

function precipitation(ground: GroundSnapshot) {
  if (ground.indoor || (ground.weather !== "rain" && ground.weather !== "snow")) return;
  const rain = ground.weather === "rain";
  const count = rain ? 128 : 84;
  const data = new Float32Array(count * 6);
  const geometry = new BufferGeometry();
  const attr = new Float32BufferAttribute(data, 3);
  geometry.setAttribute("position", attr);
  const weather = new LineSegments(geometry, new LineBasicMaterial({ color: "#e4eff0", transparent: true,
    opacity: rain ? 0.36 : 0.76, depthWrite: false }));
  weather.frustumCulled = false;
  return { weather, update(t: number, x: number, z: number) {
    weather.position.set(x, 0, z);
    for (let i = 0; i < count; i++) {
      const fall = ((i * 0.618033989 + t * (rain ? 0.9 : 0.14)) % 1) * 11;
      const px = (i * 13.17 % 26) - 13 + (rain ? fall * 0.14 : Math.sin(t + i) * 0.28);
      const pz = (i * 8.8 % 19) - 9.5;
      attr.setXYZ(i * 2, px, 11 - fall, pz);
      attr.setXYZ(i * 2 + 1, px + 0.03, 11 - fall - (rain ? 0.40 : 0.06), pz);
    }
    attr.needsUpdate = true;
  } };
}

/** Dispose all scene-owned resources, including per-ground instance matrices and jersey textures. */
function releaseScene(scene: Scene) {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  scene.traverse(object => {
    const item = object as Mesh;
    if (item.geometry) geometries.add(item.geometry);
    if (item.material) (Array.isArray(item.material) ? item.material : [item.material]).forEach(m => materials.add(m));
    if (item instanceof InstancedMesh) item.dispose();
    if (item instanceof SkinnedMesh) item.skeleton.dispose();
    if (item instanceof DirectionalLight) item.shadow.dispose();
  });
  for (const material of materials) {
    Object.values(material).forEach(value => { if (value instanceof Texture) textures.add(value); });
    material.dispose();
  }
  geometries.forEach(value => value.dispose());
  textures.forEach(value => value.dispose());
  scene.clear();
}

/** These loaders retain CPU data across passages. Each mounted scene owns its GPU resources. */
export function loadTouchlineSceneAssets(ground: GroundSnapshot) {
  return Promise.all([loadFootballerModel(),
    ground.surface === "grass" ? loadNaturalGrass() : undefined,
    ground.indoor ? undefined : loadBroadleaf()]);
}

export async function createTouchlineScene(canvas: HTMLCanvasElement, film: EyeTestPossession, signal: AbortSignal,
  onSceneryReady: () => void) {
  if (film.clip.v === 1) throw new Error("A physical pitch is required");
  const cast = directSideline(film.clip);
  const pendingSideline = cast.length ? loadSidelineModel() : undefined;
  const [, grass, trees] = await loadTouchlineSceneAssets(film.clip.ground);
  signal.throwIfAborted();
  const context = canvas.getContext("webgl2", { alpha: false, antialias: true, powerPreference: "default" });
  if (!context) throw new Error("WebGL 2 unavailable");
  const renderer = new WebGLRenderer({ canvas, context });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const scene = new Scene();
  const ground = film.clip.ground;
  const revisedArt = film.clip.v === 3 && film.clip.observationRevision === 3;
  const camera = new PerspectiveCamera(39, 1.9, 0.15, 275);
  let sky: Texture | undefined;
  try {
    const initial = sampleTouchlineFilm(film, 0);
    const contact = film.clip.pressureReception;
    const lightCentre = contact
      ? sampleTouchlineFilm(film, contact.at).actors[contact.receiverId] ?? initial.ball
      : initial.ball;
    const lighting = paintSky(ground, scene, lightCentre, film.clip.v === 3);
    sky = lighting.texture;
    if (canvas.clientWidth < 520) lighting.sun.shadow.mapSize.set(512, 512);
    const fallbackCrowd = buildStaticSideline(cast);
    scene.add(createGroundScene(ground, cast, grass, trees, film.clip.v === 3, revisedArt,
      film.clip.v === 3 && film.clip.watchRevision === 1, film.clip.v === 3 && film.clip.sidelineRevision === 1), fallbackCrowd);
    let sideline = createSidelineFigures(undefined, []);
    let disposed = false;
    const drops = precipitation(ground);
    if (drops) scene.add(drops.weather);
    const ball = createMatchBall(ground.ball === "lowBounce");
    const ballRadius = matchBallRadius(ground.ball === "lowBounce");
    const duration = film.clip.duration;
    const touches = film.clip.ballTravel.flatMap(path => [path.start, path.end])
      .concat(film.clip.groundCarries?.flatMap(carry => carry.touches.map(touch => touch.at)) ?? []);
    const recordedRoll = film.clip.v === 3 && film.clip.watchRevision === 1
      ? createRecordedBallRoll(film.clip.ballSegments) : undefined;
    let rollBall: ReturnType<typeof createBallRoll> | undefined;
    const sharedShadow = groundShadow();
    const ballShade = sharedShadow.clone();
    const ballShadeMaterial = (ballShade.material as MeshBasicMaterial).clone();
    ballShade.material = ballShadeMaterial;
    const contactOpacity = ballShadeMaterial.opacity;
    scene.add(ball, ballShade);
    const players = film.clip.actors.map(actor => {
      const floodlitKit = film.clip.v === 3 && film.clip.performanceRevision === 2 && ground.light === "floodlights";
      const model = createRecordedFootballer(actor, film.clip.v === 3, floodlitKit, revisedArt);
      const shadow = film.clip.v === 3 ? undefined : sharedShadow.clone();
      scene.add(model.root);
      if (shadow) scene.add(shadow);
      return { model, actor, shadow, lastPose: -Infinity, use: undefined as string | undefined };
    });
    const bootShadows = film.clip.v === 3 ? createBootShadows(players.map(player => player.model.root), sharedShadow, revisedArt) : undefined;
    if (bootShadows) scene.add(bootShadows.mesh);
    const poseActor = createFilmPoseSampler(film);
    const visibleMotions = new Set<string>();
    const outline = new Mesh(new RingGeometry(0.59, 0.63, 48),
      new MeshBasicMaterial({ color: 0xf3c66b, transparent: true, depthWrite: false, opacity: 0.92 }));
    outline.rotation.x = -Math.PI / 2;
    outline.renderOrder = 3;
    scene.add(outline);
    const projection = new Vector3();
    const visiblePitch = new Frustum();
    const viewProjection = new Matrix4();
    // Covers a full dive and the player's cast shadow even just outside the picture.
    const athleteBounds = new Sphere(new Vector3(), 4);
    let footprints: Footprint[] = [];
    let width = 1;
    let height = 1;
    let lastShadowAt = -10;
    let primeSidelineMaterial = film.clip.v === 3;
    let cameraFor: ReturnType<typeof createPassageCamera>;
    let quality = 0;
    let lastPresentation = 0;
    let slowFrames = 0;
    let observedFrames = 0;
    function setResolution() {
      const normal = Math.min(window.devicePixelRatio || 1, width < 700 ? 1.5 : 1.25);
      renderer.setPixelRatio(normal * (quality === 2 ? .82 : 1));
    }
    function resize(w: number, h: number) {
      width = Math.max(1, Math.round(w));
      height = Math.max(1, Math.round(h));
      setResolution();
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      cameraFor = createPassageCamera(film, camera.aspect);
    }
    function draw(seconds: number, cameraId: string | null, angle: LensAngle, selectedId = cameraId, playing = false) {
      const now = performance.now();
      const interval = now - lastPresentation;
      if (playing && lastPresentation && interval < 250 && quality < 2) {
        if (interval > 19) slowFrames++;
        if (++observedFrames >= 45) {
          if (slowFrames >= 16) {
            quality++;
            if (quality === 2) setResolution();
          }
          observedFrames = slowFrames = 0;
        }
      }
      lastPresentation = playing ? now : 0;
      const sample = sampleTouchlineFilm(film, seconds);
      const aim = cameraFor(seconds, sample, cameraId, angle);
      if (camera.fov !== aim.fov || camera.near !== aim.near) {
        camera.fov = aim.fov; camera.near = aim.near; camera.updateProjectionMatrix();
      }
      camera.position.set(aim.position.x, aim.position.y, aim.position.z);
      camera.lookAt(aim.target.x, aim.target.y, aim.target.z);
      camera.updateMatrixWorld(true);
      visiblePitch.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      sideline.draw(seconds, camera, canvas, sample.ball, quality > 0);
      if (primeSidelineMaterial) {
        primeSidelineMaterial = false;
        // The driver finishes the skinned coat shader on its first draw. If no
        // spectator is visible yet, submit one fully outside the opening picture.
        if (!sideline.roots.some(root => root.visible)) {
          const offscreen = sideline.roots.find(root => {
            athleteBounds.center.copy(root.position);
            athleteBounds.center.y += 1;
            return !visiblePitch.intersectsSphere(athleteBounds);
          });
          if (offscreen) offscreen.visible = true;
        }
      }
      outline.visible = false;
      footprints = [];
      visibleMotions.clear();
      const subjectId = cameraId ?? selectedId ?? sample.ownerId ?? contact?.receiverId;
      const subject = subjectId ? sample.actors[subjectId] : undefined;
      const subjectSide = players.find(player => player.actor.id === subjectId)?.actor.side;
      let opponent: string | undefined;
      let nearest = Infinity;
      if (quality && subject) {
        for (const { actor } of players) {
          const position = sample.actors[actor.id];
          if (!position || actor.side === subjectSide) continue;
          const distance = (position.x - subject.x) ** 2 + (position.z - subject.z) ** 2;
          if (distance < nearest) { nearest = distance; opponent = actor.id; }
        }
      }
      bootShadows?.begin();
      for (const [playerIndex, player] of players.entries()) {
        const { actor, model, shadow } = player;
        const state = sample.actors[actor.id];
        if (state) athleteBounds.center.set(state.x, 1, state.z);
        if (!state || !visiblePitch.intersectsSphere(athleteBounds)) { model.root.visible = false; if (shadow) shadow.visible = false; continue; }
        model.root.visible = true;
        const distant = quality && playing && actor.id !== subjectId && actor.id !== selectedId &&
          actor.id !== opponent && actor.id !== sample.ownerId &&
          Math.hypot(state.x - sample.ball.x, state.z - sample.ball.z) > 12 &&
          (!subject || Math.hypot(state.x - subject.x, state.z - subject.z) > 10);
        if (!distant || seconds < player.lastPose || seconds - player.lastPose >= 1 / 24) {
          player.use = poseActor(model, actor.id, state, seconds, sample);
          player.lastPose = seconds;
        } else {
          model.root.position.set(state.x, 0, state.z);
        }
        const use = player.use;
        if (shadow) {
          shadow.visible = true;
          shadow.position.set(state.x, 0.014, state.z);
          shadow.rotation.y = model.root.rotation.y;
        }
        bootShadows?.pose(playerIndex);
        if (actor.id === selectedId) {
          outline.visible = true;
          outline.position.set(state.x, 0.032, state.z);
        }
        projection.set(state.x, 0, state.z).project(camera);
        const footY = (1 - projection.y) * height / 2;
        projection.set(state.x, model.standingHeight, state.z).project(camera);
        const headY = (1 - projection.y) * height / 2;
        const x = (projection.x + 1) * width / 2;
        if (projection.z > -1 && projection.z < 1) {
          footprints.push({ id: actor.id, x, footY, headY, depth: projection.z });
          if (x >= 0 && x <= width && Math.min(headY,footY) < height && Math.max(headY,footY) > 0) {
            if (use) visibleMotions.add(use);
            if (model.root.userData.walking) visibleMotions.add("walk");
            if (model.root.userData.jogging) visibleMotions.add("jog");
          }
        }
      }
      bootShadows?.end();
      const usedClips = Array.from(visibleMotions).sort().join(" ");
      if (canvas.dataset.motionClips !== usedClips) canvas.dataset.motionClips = usedClips;
      // Recordings use 0.11 m for ground contact, including the smaller futsal ball.
      const elevation = Math.max(0, sample.ball.y - (film.clip.v === 3 ? ballRadius : .11));
      ball.position.set(sample.ball.x, ballRadius + elevation, sample.ball.z);
      if (sample.ballSpin && recordedRoll) recordedRoll(seconds, ball.quaternion);
      else if (sample.ballSpin) ball.rotation.set(sample.ballSpin.x, sample.ballSpin.y, sample.ballSpin.z);
      else {
        rollBall ??= createBallRoll(ballRadius, duration, touches, at => sampleTouchlineFilm(film, at));
        rollBall(seconds, sample, ball.quaternion);
      }
      ballShade.position.set(sample.ball.x, 0.022, sample.ball.z);
      const penumbra = 1 + Math.min(1.5, elevation) * 0.55;
      ballShade.scale.set(ballRadius * 1.55 * penumbra, 1, ballRadius * 1.24 * penumbra);
      ballShadeMaterial.opacity = contactOpacity / (1 + elevation * 3);
      drops?.update(seconds, aim.target.x, aim.target.z);
      if (!playing || Math.abs(seconds - lastShadowAt) >= (quality > 0 ? 1 / 15 : .04)) {
        renderer.shadowMap.needsUpdate = true;
        lastShadowAt = seconds;
      }
      renderer.render(scene, camera);
      return film.clip.v === 3 && film.clip.observationRevision === 3
        ? projection.copy(ball.position).project(camera).x : undefined;
    }
    function pick(x: number, y: number): string | undefined {
      let hit: Footprint | undefined;
      let best = Infinity;
      for (const body of footprints) {
        const centre = (body.headY + body.footY) / 2;
        const halfH = Math.max(13, Math.abs(body.footY - body.headY) / 2);
        const distance = Math.hypot((x - body.x) / Math.max(12, halfH * 0.64), (y - centre) / (halfH + 5));
        if (distance <= 1 && (distance < best || (distance === best && body.depth < hit!.depth))) { hit = body; best = distance; }
      }
      return hit?.id;
    }
    let panoramaReady: Promise<void> | undefined;
    if (!ground.indoor) {
      const skyName = ground.light === "floodlights" ? "dusk" : ground.weather === "clear" ? "daylight" : "overcast";
      panoramaReady = new TextureLoader().loadAsync(`/models/touchline/skies/${skyName}.webp`).then(panorama => {
        if (disposed || signal.aborted) { panorama.dispose(); return; }
        panorama.colorSpace = SRGBColorSpace;
        panorama.mapping = EquirectangularReflectionMapping;
        sky?.dispose();
        sky = panorama;
        scene.background = panorama;
        onSceneryReady();
      }).catch(() => { /* The local sky gradient stays visible when a panorama cannot load. */ });
    }
    const crowdReady = pendingSideline?.then(model => {
      if (!model || disposed || signal.aborted) return;
      sideline = createSidelineFigures(model, cast);
      scene.add(...sideline.roots);
      fallbackCrowd.visible = false;
      onSceneryReady();
    });
    if (film.clip.v === 3) {
      // Opening the shutter must not trigger a pose-plan or material compilation when a new shirt enters view.
      for (const { actor, model } of players) {
        poseActor(model, actor.id, initial.actors[actor.id], 0, initial);
      }
      await Promise.all([panoramaReady, crowdReady]);
      signal.throwIfAborted();
      await renderer.compileAsync(scene, camera);
      signal.throwIfAborted();
    }
    return { resize, draw, pick, dispose(releaseContext = false) {
      disposed = true;
      delete canvas.dataset.motionClips;
      delete canvas.dataset.sidelineActions;
      delete canvas.dataset.sidelineCount;
      sideline.dispose();
      sky?.dispose();
      releaseScene(scene);
      renderer.dispose();
      if (releaseContext) renderer.forceContextLoss();
    } };
  } catch (error) {
    sky?.dispose();
    releaseScene(scene);
    renderer.dispose();
    throw error;
  }
}
