import { describe, expect, it } from "vitest";
import { archivedAccount, recordedFieldPositions } from "@/engine/observation/archivedAccount";
import { createTrainingFilm, eyeTestFrameAt, playEyeTestClip } from "@/engine/observation/eyeTestPossessions";
import type { EyeTestClip } from "@/engine/observation/legacyEyeTestFilm";

describe("historical account authority", () => {
  it.each([2, 3] as const)("reads only the filed subject at the exact v%s instant", version => {
    const clip = createTrainingFilm("exact-archive", 0, version);
    const playerId = clip.actors[0].id;
    const atSeconds = 3.75;
    const mark = { clipId: clip.id, playerId, frameIndex: 1, atSeconds };
    const frame = eyeTestFrameAt(playEyeTestClip(clip), atSeconds);
    const read = archivedAccount(clip, mark);
    expect(read).toEqual({ seconds: atSeconds, minute: clip.minute, ground: clip.ground.groundName,
      description: frame.facts[playerId].description, sourceAvailable: true });
    expect(archivedAccount(clip, { ...mark, description: "My original wording." }).description).toBe("My original wording.");
    expect(archivedAccount(clip, { ...mark, playerId: "unknown" }).description).toBeUndefined();
    expect(archivedAccount(clip, { ...mark, frameIndex: 3 }).sourceAvailable).toBe(false);
  });

  it("reads each of the five v1 landmarks and preserves the filing if the source is missing", () => {
    const persons = createTrainingFilm("legacy-shirts", 0).actors.slice(0, 5);
    const roles = ["passer", "runner", "outlet", "marker", "cover"] as const;
    const clip: EyeTestClip = { v: 1, id: "old-visit", actors: persons.map((p, i) => ({ ...p, role: roles[i] })),
      pattern: "supportAngle", minute: 21, mirrored: false };
    const reference = playEyeTestClip(clip);
    for (let frameIndex = 0; frameIndex < 5; frameIndex++) {
      const mark = { clipId: clip.id, playerId: clip.actors[0].id, frameIndex };
      expect(archivedAccount(clip, mark).description).toEqual(reference.frames[frameIndex].facts[mark.playerId].description);
    }
    expect(archivedAccount(undefined, { clipId: "missing", frameIndex: 2, playerId: "p", description: "Saw the return pass." }))
      .toEqual({ seconds: 4, description: "Saw the return pass.", sourceAvailable: false });
  });

  it("keeps new field minutes distinct from historical seconds", () => {
    const mark = { clipId: "field:sample:2", frameIndex: 0, playerId: "p", witnessedMinute: 73, description: "Stayed goalside." };
    expect(archivedAccount(undefined, mark)).toEqual({ minute: 73, description: "Stayed goalside.", sourceAvailable: true });
  });

  it("preserves a field mark's known area and exact original pitch without projecting positions", () => {
    const mark = { clipId: "field:sample:2", frameIndex: 0, playerId: "p", witnessedMinute: 73,
      description: "Stayed goalside.", witnessedArea: "box" as const,
      witnessedGround: { groundName: "Birch Park", pitchName: "Pitch three", locality: "Norwich" } };
    expect(archivedAccount(undefined, mark)).toEqual({ minute: 73, description: "Stayed goalside.",
      ground: "Birch Park · Pitch three · Norwich", area: "box", sourceAvailable: true });
    expect(recordedFieldPositions(undefined, mark, [mark])).toEqual([]);
  });

  it("limits legacy positions to named subjects and distinct marks on the same recording", () => {
    const training = createTrainingFilm("marked-v3", 0, 3);
    const [first, ...rest] = training.actors;
    const clip = { ...training, actors: [{ ...first, contextual: undefined }, ...rest] };
    const one = { clipId: clip.id, playerId: first.id, frameIndex: 1, atSeconds: 2 };
    const two = { ...one, frameIndex: 2, atSeconds: 4 };
    const film = playEyeTestClip(clip);
    expect(recordedFieldPositions(clip, one, [two, one])).toEqual([
      { seconds: 2, point: eyeTestFrameAt(film, 2).positions[first.id] },
      { seconds: 4, point: eyeTestFrameAt(film, 4).positions[first.id] },
    ]);
    expect(recordedFieldPositions(clip, one, [one, one])).toEqual([]);
    expect(recordedFieldPositions(clip, one, [one, { ...two, playerId: rest[0].id }])).toEqual([]);
    expect(recordedFieldPositions(clip, one, [one, { ...two, cameraTargetId: rest[0].id }])).toEqual([]);
    expect(recordedFieldPositions(clip, one, [two])).toEqual([]);
    expect(recordedFieldPositions(training, one, [one, two])).toEqual([]);
    expect(recordedFieldPositions({ ...clip, officialFixture: {
      id: "match", homeClubId: "home", awayClubId: "away", minute: 20, basis: "matchSheet",
    } }, one, [one, two])).toEqual([]);
  });
});
