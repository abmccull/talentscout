import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { SkinnedMesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  createTrainingFilm,
  playEyeTestClip,
  sampleTouchlineFilm,
  TOUCHLINE_FAMILIES,
} from "@/engine/observation/eyeTestPossessions";
import { strideCycleMetres } from "@/engine/observation/touchlineMotion";
import {
  compileFootballMotions,
  type FootballMotionLibrary,
} from "@/components/game/observation/touchline/capturedMotion";
import { createFootballer } from "@/components/game/observation/touchline/footballer";
import { createFilmPoseSampler } from "@/components/game/observation/touchline/filmFootballer";

let library: FootballMotionLibrary;
const kit = { shirt: 0x222222, shorts: 0x343434, skin: 0xce9a74 };
beforeAll(async () => {
  const bytes = readFileSync("public/models/touchline/footballer-v1.glb");
  const gltf = await new GLTFLoader().parseAsync(
    Uint8Array.from(bytes).buffer,
    "",
  );
  library = compileFootballMotions(gltf.animations);
});

// Check the rendered skin at the ball, not the ankle joint (which is behind and above the boot).
function closestSkin(mesh: SkinnedMesh, name: string, ball: Vector3) {
  mesh.parent!.updateMatrixWorld(true);
  const bone = mesh.skeleton.bones.findIndex((b) => b.name === name);
  const skin = mesh.geometry.getAttribute("skinIndex");
  const vertex = new Vector3();
  let distance = Infinity;
  for (let i = 0; i < skin.count; i++) {
    if (skin.getX(i) !== bone) continue;
    mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld);
    distance = Math.min(distance, vertex.distanceTo(ball));
  }
  return distance;
}

describe("captured motion on the match kit", () => {
  it("puts the rendered boot or glove on the recorded ball on both sides, including after scrubbing", () => {
    const sides = new Set<string>(),
      kinds = new Set<string>();
    for (const family of TOUCHLINE_FAMILIES) {
      const record = createTrainingFilm(
        "motion-proof-" + family,
        TOUCHLINE_FAMILIES.indexOf(family),
      );
      const film = playEyeTestClip(record),
        pose = createFilmPoseSampler(film);
      for (const event of record.events) {
        const at = sampleTouchlineFilm(film, event.at);
        const body = at.actors[event.actorId],
          motion = body.motion;
        if (
          motion?.contactAt !== event.at ||
          !["pass", "shoot", "receive", "save"].includes(motion.kind)
        )
          continue;
        const player = createFootballer(
          { ...kit, identity: event.actorId, keeper: motion.kind === "save" },
          library,
        );
        const side = body.foot === "right" ? "R" : "L",
          glove = motion.kind === "save";
        const joint = (glove ? "hand" : "ankle") + side;
        const clip = pose(player, event.actorId, body, event.at);
        expect(clip).toBe(
          motion.kind === "receive"
            ? "dribble"
            : glove
              ? at.ball.y < 0.65
                ? "catch"
                : "dive"
              : motion.kind,
        );
        const ball = new Vector3(at.ball.x, at.ball.y, at.ball.z);
        expect(
          closestSkin(
            player.root.getObjectByName("matchKit") as SkinnedMesh,
            joint,
            ball,
          ),
          family + " " + motion.kind + " " + body.foot,
        ).toBeLessThan(0.134);
        const boot = player.root.getObjectByName(joint)!;
        const first = boot.getWorldPosition(new Vector3());
        const later = Math.min(8, event.at + 0.225);
        const next = sampleTouchlineFilm(film, later);
        pose(player, event.actorId, next.actors[event.actorId], later);
        const travel = record.ballTravel.find(path => path.fromId === event.actorId && path.start === event.at);
        if (travel && later < travel.end && travel.toId !== event.actorId &&
          Math.hypot(travel.to[0] - travel.from[0], travel.to[1] - travel.from[1]) > 2) {
          expect(
            boot
              .getWorldPosition(new Vector3())
              .distanceTo(new Vector3(next.ball.x, next.ball.y, next.ball.z)),
          ).toBeGreaterThan(0.27);
        }
        pose(player, event.actorId, body, event.at);
        expect(
          boot.getWorldPosition(new Vector3()).distanceTo(first),
        ).toBeLessThan(0.000001);
        sides.add(side);
        kinds.add(motion.kind);
      }
    }
    expect([...sides].sort()).toEqual(["L", "R"]);
    expect([...kinds].sort()).toEqual(["pass", "receive", "save", "shoot"]);
  });

  it.each([
    ["walk", 1.2],
    ["jog", 3.8],
  ] as const)("keeps the support sole planted during %s", (clip, speed) => {
    const model = createFootballer(kit, library);
    const length = strideCycleMetres(speed),
      stance = library.get(clip)!.support;
    const point = (fraction: number) => {
      const cycle = fraction * stance;
      model.root.position.z = cycle * length;
      expect(
        model.pose({
          action: "run",
          stride: speed / 4.4,
          speed,
          phase: cycle * Math.PI * 2,
        }),
      ).toBe(clip);
      return model.root
        .getObjectByName("ankleR")!
        .localToWorld(new Vector3(0, -0.072, 0.035));
    };
    const strike = point(0.2),
      support = point(0.68);
    expect(support.distanceTo(strike)).toBeLessThan(0.045);
    expect(Math.abs(support.y)).toBeLessThan(0.036);
  });
});
