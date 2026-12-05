import { describe, expect, it } from "vitest";
import archivedOpening from "../fixtures/pressure-reception-before-study.json";
import { createRNG } from "@/engine/rng";
import { createSession } from "@/engine/observation/session";
import {
  eyeTestFrameAt, getEyeTestPossession, isPlayableEyeTestClip, playEyeTestClip, recordEyeTestFilm,
} from "@/engine/observation/eyeTestPossessions";
import { recordEyeTestMark } from "@/engine/observation/eyeTestNotebook";
import { findSavedFilm } from "@/engine/observation/frameComparison";
import { resolveGroundBooking } from "@/engine/world/observationGrounds";
import type { SessionPlayer } from "@/engine/observation/types";

describe("the pressure watch in the scout's notebook", () => {
  it("replays the exact ball and notebook account from a career recorded before paired receptions", () => {
    if (!isPlayableEyeTestClip(archivedOpening)) throw new Error("The saved park recording could not be decoded");
    const film = playEyeTestClip(archivedOpening);
    const receiver = archivedOpening.actors.find(actor => actor.role === "runner")!;
    const touch = eyeTestFrameAt(film, 2.2);
    expect(touch.ownerId).toBe(receiver.id);
    expect(touch.ball).toEqual([57.998, 43.672]);
    expect(touch.facts[receiver.id].description).toBe(
      "Dylan Appleyard keeps their near shoulder between the ball and the defender. Samuel Eversley is within closing distance.",
    );
    expect(eyeTestFrameAt(film, 7.5).ball).toEqual([26.68, 59.538]);
  });

  it("keeps the same shirt, camera, instant and account for all three opening-watch outcomes after saving", () => {
    const player: SessionPlayer = {
      playerId: "opening-midfielder", name: "Sam Hart", position: "CM", age: 16,
      isFocused: false, focusedPhases: [], focusHistory: [],
    };
    const seen = new Set<string>();
    for (let i = 0; i < 80 && seen.size < 3; i++) {
      const seed = "reception-notebook-" + i;
      const ground = resolveGroundBooking({ setting: "park", country: "england", seed, week: 1, season: 1, day: 0 });
      const setup = createSession({
        seed, specialization: "youth", activityType: "schoolMatch", playerPool: [player],
        observationGround: ground, week: 1, season: 1,
      }, createRNG(seed));
      const session = recordEyeTestFilm({
        ...setup, state: "active", eyeTestVersion: 1, watchSourceId: seed, targetPlayerId: player.playerId,
        activityInstanceId: "opening-discovery:" + seed, players: [player],
      }, ground);
      const live = getEyeTestPossession(session, 0);
      if (live?.clip.v !== 2 || !live.clip.pressureReception) throw new Error("Opening watch did not record a reception");
      const reception = live.clip.pressureReception;
      expect(reception.receiverId).toBe(player.playerId);
      if (seen.has(reception.outcome)) continue;
      seen.add(reception.outcome);
      const frame = eyeTestFrameAt(live, reception.at + 0.4);
      const fact = frame.facts[player.playerId];
      const noted = recordEyeTestMark(session, {
        phaseIndex: 0, frameIndex: Math.floor(frame.seconds / 2), atSeconds: frame.seconds,
        playerId: player.playerId, factId: fact.id, cameraAngle: "wide", interpretation: "noConclusion",
        confidence: "tentative", reaction: "needs_more_data", nextTest: "Watch the next first touch.",
      });
      const saved = JSON.parse(JSON.stringify(noted)) as typeof noted;
      const mark = saved.eyeTestMarks?.[0];
      expect(mark).toMatchObject({
        clipId: live.clip.id, factId: fact.id, description: fact.description,
        playerId: player.playerId, cameraAngle: "wide", atSeconds: frame.seconds, interpretation: "noConclusion",
      });
      const archive = findSavedFilm(saved.recordedFilm, mark!.clipId);
      if (!archive) throw new Error("The notebook lost its source film");
      expect(eyeTestFrameAt(playEyeTestClip(archive), mark!.atSeconds!)).toEqual(frame);
    }
    expect([...seen].sort()).toEqual(["heavy", "protect", "turn"]);
  });
});
