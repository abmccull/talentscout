import * as T from "three";
import type { GroundSnapshot } from "@/engine/world/observationGroundTypes";
import { observationPitchGeometry } from "@/engine/world/observationPitchGeometry";
import { GroundScenery, groundRandom } from "./groundScenery";
import { streetCoat } from "./bookedTouchline";
import { makeSurfaceTile } from "./surfaceFinish";
import { hallRoofHeight, pitchLampFalloff } from "./groundLighting";

/** Physical pitch layers and markings are derived from the archived dimensions and actual playing format. */
export function paintPitch(scene: GroundScenery, g: GroundSnapshot, photograph?: HTMLImageElement, documentary = false) {
  const { halfLength: L, halfWidth: W, goalHalfWidth: mouth, goalHeight: height, goalDepth,
    postRadius, crossbarRadius } = observationPitchGeometry(g);
  const grass = g.surface === "grass" || g.surface === "artificial",
    hall = g.indoor;
  const line = hall ? 0xeceadd : grass ? 0xdddfca : 0xd7d4c4;
  const tex = makeSurfaceTile(g, groundRandom(g.pitchId + "/surface"), photograph);
  const coat = documentary && streetCoat(g);
  const schoolHall = documentary && g.layout === "futsal-school";
  const paintedSchool = schoolHall && g.groundId === "ground/brazil/jardim/hall";
  const wearRandom = groundRandom(g.pitchId + "/wear");
  const crossing = (wearRandom() - .5) * .7 * L;
  const downhill = (wearRandom() - .5) * .65;
  const fieldGeo = new T.PlaneGeometry(g.lengthM + 4, g.widthM + 4, Math.ceil(g.lengthM / (coat ? .5 : 1.25)), Math.ceil(g.widthM / (coat ? .5 : 1.6)));
  const fieldPositions = fieldGeo.getAttribute("position"),
    shades: number[] = [];
  const lampFalloff = pitchLampFalloff(g);
  for (let i = 0; i < fieldPositions.count; i++) {
    const x = fieldPositions.getX(i),
      z = fieldPositions.getY(i);
    // Mowing bands follow the whole pitch, allowing the tiled blade texture to stay fine.
    const cut = Math.tanh(Math.sin(((x + L + (documentary ? z * downhill : 0)) * Math.PI) / 6.8) * 5);
    const patch = .41 * Math.cos(x * .29 + z * .11) + .35 * Math.sin(z * .42 + x * .08) + .24 * Math.cos(z * .81 - x * .61);
    const lamp = lampFalloff?.(x, -z) ?? 1;
    if (grass) {
      const municipal = g.setting === "park" || g.setting === "grassroots";
      const distanceToGoal = (L - Math.abs(x)) / 3.8;
      const goalMouth = Math.exp(-(distanceToGoal ** 2) - (z / (g.goalWidthM * .53)) ** 2);
      const gateTraffic = documentary && municipal
        ? .16 * Math.exp(-((x - crossing - z * downhill) ** 2) / 9 - ((W - Math.abs(z)) ** 2) / 24) : 0;
      const wear = g.surface === "grass"
        ? Math.max(0,patch) * (municipal ? .15 : .045) + goalMouth * (.78 + patch * .22) + gateTraffic : .02;
      const value = .99 + cut * (municipal ? .048 : .091) + patch * .048;
      shades.push((value + wear) * lamp, (value - wear * .15) * lamp, (value - wear * .62) * lamp);
    } else if (coat) {
      const border = Math.max(Math.abs(z) - W + .65, Math.abs(x) - L + .65);
      const apron = T.MathUtils.smoothstep(border, -.04, .16);
      // Wear clusters along the goal lanes and the path from the entrance.
      const lane = Math.exp(-(((L - Math.abs(x)) / 4.5) ** 2) - (z / 2.3) ** 2);
      const entrance = Math.exp(-((x - crossing) ** 2) / 3 - ((z - W) ** 2) / 12);
      const baseShowing = .08 + .48 * lane + .27 * entrance + patch * .09;
      for (let c = 0; c < 3; c++) {
        const pigment = T.MathUtils.lerp(coat.field[c], coat.apron[c], apron);
        shades.push(T.MathUtils.lerp(pigment, 1, baseShowing) * lamp);
      }
    } else if (schoolHall) {
      // Clear varnish on the Bow school floor, worn teal apron in Jardim.
      const edge = Math.max(Math.abs(z) - W + 1.1, Math.abs(x) - L + 1.1);
      const band = paintedSchool ? T.MathUtils.smoothstep(edge, -.35, .22) : 0;
      const value = lamp * (1 + patch * .036);
      shades.push(value * (paintedSchool ? 1.08 - .56 * band : .92),
        value * (paintedSchool ? 1.14 - .32 * band : .79),
        value * (paintedSchool ? 1.19 - .41 * band : .64));
    } else {
      const value = (1 + patch * .023) * lamp;
      shades.push(value, value, value);
    }
  }
  fieldGeo.setAttribute("color", new T.Float32BufferAttribute(shades, 3));
  const surfaceMaterial = new T.MeshStandardMaterial({
      map: tex,
      color: photograph && g.surface === "grass"
        ? g.condition === "frost" ? 0xf6faff : g.condition === "dry" ? 0xffffff : 0xe5eeec
        : 0xffffff,
      vertexColors: true,
      roughness: g.surface === "wood" ? .36 : g.surface === "resin" ? .48 : g.condition === "damp" ? .63 : .91,
    });
  if (hall && (g.surface === "wood" || g.surface === "resin")) {
    // A polished hall floor catches the actual luminaires above its two lanes.
    // The broad reflection follows the scout's eye, including on a paused frame.
    surfaceMaterial.onBeforeCompile = shader => {
      shader.uniforms.hallDimensions = { value: new T.Vector3(L,W,hallRoofHeight(g)) };
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>","#include <common>\nvarying vec3 courtPoint;")
        .replace("#include <project_vertex>","#include <project_vertex>\ncourtPoint = (modelMatrix * vec4(transformed,1.)).xyz;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>","#include <common>\nvarying vec3 courtPoint; uniform vec3 hallDimensions;")
        .replace("#include <opaque_fragment>",`vec3 ray = reflect(normalize(courtPoint-cameraPosition), vec3(0.,1.,0.));
          vec2 ceiling = courtPoint.xz + ray.xz * ((hallDimensions.z-.3) / max(ray.y,.025));
          float across = abs(mod(ceiling.x + hallDimensions.x + 4.6,4.2)-2.1);
          float along = abs(abs(ceiling.y) - hallDimensions.y*.5);
          float strip = exp(-max(0.,across-.65)*3. - along*1.35);
          float room = 1.-smoothstep(hallDimensions.x-.4,hallDimensions.x+1.,abs(ceiling.x));
          outgoingLight += vec3(.10,.091,.074) * strip * room;
          #include <opaque_fragment>`);
    };
  }
  const plane = new T.Mesh(fieldGeo,surfaceMaterial);
  plane.name = "Playing surface";
  plane.rotation.x = -Math.PI / 2;
  plane.receiveShadow = true;
  scene.group.add(plane);
  const random = groundRandom(g.pitchId);
  if (g.surface === "concrete" || g.surface === "asphalt")
    for (let i = 0; i < 8; i++) {
      const x = (random() - 0.5) * g.lengthM,
        z = (random() - 0.5) * g.widthM;
      scene.line(0x787b70, [x, 0.012, z], [x + 1.1, 0.012, z + 0.13]);
      scene.line(0x787b70, [x + 1.1, 0.012, z + 0.13], [x + 2.2, 0.012, z - 0.15]);
    }
  for (const side of [-1, 1]) {
    scene.box(line, 0, 0.022, side * W, g.lengthM, 0.012, 0.095);
    scene.box(line, side * L, 0.022, 0, 0.095, 0.012, g.widthM);
  }
  scene.box(line, 0, 0.025, 0, 0.105, 0.012, g.widthM);
  const circleR = hall ? 3 : Math.min(9.15, W * 0.3);
  scene.arc(line, 0, 0, circleR, 0, Math.PI * 2);
  scene.solid("post", line, 0, 0.025, 0, 0.23, 0.01, 0.23);
  for (const side of [-1, 1]) {
    if (hall) {
      // A futsal penalty area is two six-metre quarter circles joined in front of the goal.
      for (const flank of [-1, 1]) {
        const a = side === 1 ? (flank === 1 ? Math.PI / 2 : Math.PI) : flank === 1 ? 0 : -Math.PI / 2;
        scene.arc(line, side * L, flank * mouth, 6, a, a + Math.PI / 2);
      }
      scene.box(line, side * (L - 6), 0.025, 0, 0.09, 0.01, mouth * 2);
      for (const dist of [6, 10]) scene.solid("post", line, side * (L - dist), 0.024, 0, 0.18, 0.01, 0.18);
    } else if (g.playersPerSide >= 7) {
      const depth = Math.min(16.5, L * 0.35),
        half = Math.min(20.16, W * 0.63),
        small = depth / 3;
      for (const [dx, dz] of [
        [depth, half],
        [small, mouth + small],
      ]) {
        for (const k of [-1, 1]) scene.box(line, side * (L - dx / 2), 0.023, k * dz, dx, 0.01, 0.095);
        scene.box(line, side * (L - dx), 0.023, 0, 0.095, 0.01, dz * 2);
      }
      const spot = (depth * 2) / 3;
      scene.solid("post", line, side * (L - spot), 0.025, 0, 0.19, 0.01, 0.19);
      const r = Math.min(9.15, 0.6 * depth),
        delta = Math.acos((depth - spot) / r),
        direction = side > 0 ? Math.PI : 0;
      scene.arc(line, side * (L - spot), 0, r, direction - delta, direction + delta);
      for (const flank of [-1, 1]) {
        scene.rod(0xb4ad82, [side * L, 0.02, flank * W], [side * L, 1.4, flank * W], 0.035);
        scene.box(0xc99b57, side * L + 0.16, 1.26, flank * W, 0.3, 0.22, 0.025);
      }
    } else {
      const boxW = Math.min(W * 0.64, mouth + 2),
        depth = Math.min(4, g.lengthM * 0.13);
      scene.arc(
        line,
        side * L,
        0,
        Math.min(boxW, depth),
        side === 1 ? Math.PI / 2 : -Math.PI / 2,
        side === 1 ? Math.PI * 1.5 : Math.PI / 2,
      );
    }
    const gx = side * L,
      back = gx + side * goalDepth;
    for (const k of [-1, 1]) {
      const z = k * mouth;
      scene.rod(0xe9e4c9, [gx, 0.012, z], [gx, height, z], 2 * postRadius);
      scene.rod(0xb1b7a3, [gx, height, z], [back, height * 0.57, z], 0.055);
      scene.rod(0x96a08a, [back, 0.01, z], [back, height * 0.57, z], 0.06);
      scene.rod(0xb8bca8, [gx, 0.04, z], [back, 0.04, z], 0.05);
    }
    scene.rod(0xf4ecd4, [gx, height, -mouth], [gx, height, mouth], 2 * crossbarRadius);
    for (let z = -mouth; z <= mouth + 0.001; z += 0.28) {
      scene.line(0xc8c8b3, [gx, height, z], [back, height * 0.57, z]);
      scene.line(0xc8c8b3, [back, height * 0.57, z], [back, 0.045, z]);
    }
    for (let y = 0.16; y <= height * 0.57; y += 0.22) scene.line(0xc8c8b3, [back, y, -mouth], [back, y, mouth]);
    if (hall)
      for (const flank of [-1, 1])
        for (let y = 0.13; y < height - 0.03; y += 0.43)
          scene.rod(0xac4940, [gx, y, flank * mouth], [gx, Math.min(y + 0.205, height), flank * mouth], 2 * postRadius + .001);
  }
}
