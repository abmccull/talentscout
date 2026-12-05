import { describe, expect, it } from "vitest";
import { createRNG } from "@/engine/rng";
import type { EyeTestMarkInput, ScoutingEvidenceCard } from "@/engine/core/types";
import { createSession } from "@/engine/observation/session";
import type { ObservationSession } from "@/engine/observation/types";
import { eyeTestMarkAt, eyeTestPractice, recordEyeTestMark } from "@/engine/observation/eyeTestNotebook";
import { generateReflection } from "@/engine/observation/reflection";
import { getEyeTestPossession, recordEyeTestFilm, resolveEyeTestFact } from "@/engine/observation/eyeTestPossessions";
import { evidenceTime } from "@/engine/observation/touchlineMotion";
import { resolveGroundBooking } from "@/engine/world/observationGrounds";
import { buildInitialAssessment, buildSessionEvidenceCards, calculateAssessmentPracticeXp, getEvidenceClaimOptions,
  getEvidenceNextTestOptions, getEvidenceUnknownOptions, initialEvidenceWeight, suggestedInitialAction } from "@/engine/scout/evidenceModel";

function watch(version: 1 | 2 | 3) {
  const seed = "two-visit-notebook";
  const playerPool = (["CM", "CAM", "LW", "CB", "GK"] as const).map((position, index) => ({
    playerId: `named-${index}`, name: `Player ${index}`, position,
    age: 16, clubId: index < 3 ? "home" : "away",
  }));
  const ground = resolveGroundBooking({ setting: "academy", country: "england", seed, week: 1, season: 1, day: 0 });
  const base = createSession({ seed, specialization: "youth", activityType: "schoolMatch",
    playerPool, targetPlayerId: "named-0", observationGround: ground, week: 1, season: 1 }, createRNG(seed));
  const active: ObservationSession = { ...base, state: "active", eyeTestVersion: 1, currentPhaseIndex: 0, watchSourceId: seed };
  return version === 1 ? active : recordEyeTestFilm(active, ground, undefined, [], undefined, version);
}

function mark(session: ObservationSession, time: number, details: Partial<EyeTestMarkInput> = {}) {
  const clip = getEyeTestPossession(session, 0)!.clip;
  const playerId = clip.actors.find(actor => !actor.contextual)!.id;
  const frameIndex = Math.floor(time / 2);
  const atSeconds = clip.v === 1 ? undefined : evidenceTime(time, clip.v === 3);
  const fact = resolveEyeTestFact(session, 0, frameIndex, playerId, atSeconds)!;
  return recordEyeTestMark(session, { playerId, phaseIndex: 0, frameIndex, atSeconds: clip.v === 1 ? undefined : time,
    factId: fact.id, interpretation: "noConclusion", confidence: "tentative", reaction: "needs_more_data", nextTest: "", ...details });
}

describe("linked first-hand moments", () => {
  it("retains both v3 moments and edits only the same 50ms instant, including a pre-change saved mark id", () => {
    const first = mark(watch(3), 2.001);
    const original = first.eyeTestMarks![0];
    const old = { ...original, id: `mark:${original.clipId}:${original.playerId}` };
    const restored = JSON.parse(JSON.stringify({ ...first, eyeTestMarks: [old] })) as ObservationSession;
    const second = mark(restored, 2.061);
    const edited = mark(second, 2.048, { note: "I could not see the defender's arrival." });
    expect(edited.eyeTestMarks).toHaveLength(2);
    const clip = getEyeTestPossession(edited, 0)!.clip;
    expect(eyeTestMarkAt(edited.eyeTestMarks, clip, old.playerId, 2.047, 1)).toMatchObject({ id: old.id, atSeconds: 2, note: expect.any(String) });
    expect(eyeTestMarkAt(edited.eyeTestMarks, clip, old.playerId, 2.068, 1)).toMatchObject({ atSeconds: 2.05, id: expect.stringMatching(/:t41$/) });
    expect(new Set(buildSessionEvidenceCards(edited).map(card => card.independenceKey)).size).toBe(1);
  });

  it.each([1, 2] as const)("preserves the v%s original mark id and replacement behavior after reloading", version => {
    const first = mark(watch(version), 2);
    const old = first.eyeTestMarks![0];
    const next = mark(JSON.parse(JSON.stringify(first)), 4, { note: "View blocked." });
    expect(next.eyeTestMarks).toHaveLength(1);
    expect(next.eyeTestMarks![0]).toMatchObject({ id: old.id, frameIndex: 2 });
    expect(old.id.endsWith(old.playerId)).toBe(true);
  });

  it("pays nothing for a blank bookmark through reflection; a reasoned open question earns one passage's insight", () => {
    const first = mark(watch(3), 0);
    const neutral = mark(first, 2);
    expect(neutral.insightPointsEarned).toBe(0);
    expect(eyeTestPractice(neutral, {})).toBeUndefined();
    expect(generateReflection(neutral, createRNG("reflect"), 12, 8).insightPointsFromReflection).toBe(0);
    const questioned = mark(neutral, 2, { nextTest: "Does his support side change against an earlier close?" });
    expect(questioned.insightPointsEarned).toBe(5);
    expect(eyeTestPractice(questioned, {})).toMatchObject({ withheld: true, independentTest: false });
    expect(mark(questioned, 3, { note: "The contact is occluded." }).insightPointsEarned).toBe(5);
    expect(mark(questioned, 2).insightPointsEarned).toBe(0);
  });

  it("weighs independent agreement and contradiction; a second timestamp cites the sequence without more source credit", () => {
    const first = buildSessionEvidenceCards(mark(watch(3), 2))[0];
    function observed(id: string, source: string, clipId: string, direction: "positive" | "negative"): ScoutingEvidenceCard {
      return { ...first, id, watchSourceId: source, eyeTestMark: { ...first.eyeTestMark!, id, clipId, interpretation: "pressureResponse",
        supported: ["pressureResponse"], note: "PRIVATE words" }, classification: "pressureResponse", suggestedClassifications: ["pressureResponse"],
        clarity: "usable", confidence: 0.55, direction };
    }
    const a = observed("a", "irwell-first", "pass-1", "positive");
    const linked = observed("b", "irwell-first", "pass-1", "positive");
    const returnMark = observed("c", "irwell-return", "pass-2", "positive");
    const contrary = observed("d", "irwell-return", "pass-2", "negative");
    const negative = observed("e", "irwell-first", "pass-1", "negative");
    expect(suggestedInitialAction(a, linked)).toBe("monitor");
    expect(suggestedInitialAction(a, returnMark)).toBe("inviteForTrial");
    expect(suggestedInitialAction(a, contrary)).toBe("monitor");
    expect(suggestedInitialAction(negative, contrary)).toBe("pass");
    expect(initialEvidenceWeight(a, contrary)).toBeLessThan(initialEvidenceWeight(a));
    const unknown = getEvidenceUnknownOptions(a)[0];
    const input = { evidenceCardId: a.id, claimOptionId: getEvidenceClaimOptions(a)[0].id, unknownOptionId: unknown.id,
      nextTestId: getEvidenceNextTestOptions(unknown)[0].id, confidence: "supported", recommendation: "monitor" } as const;
    const cards = [a, linked, returnMark, contrary];
    const alone = buildInitialAssessment(input, cards).assessment!;
    const together = buildInitialAssessment({ ...input, secondEvidenceCardId: linked.id }, cards).assessment!;
    const independent = buildInitialAssessment({ ...input, secondEvidenceCardId: returnMark.id }, cards).assessment!;
    expect(together.evidenceIds).toEqual([a.id, linked.id]);
    expect(together.score.evidenceSufficiency).toBe(alone.score.evidenceSufficiency);
    expect(independent.score.calibration).toBeGreaterThan(alone.score.calibration);
    expect(calculateAssessmentPracticeXp(together, cards).dataLiteracy).toBe(1);
    expect(calculateAssessmentPracticeXp(independent, cards).dataLiteracy).toBe(2);
    expect(independent.witnessedMarks?.map(frame => frame.id)).toEqual([a.id, returnMark.id]);
    expect(JSON.stringify(independent)).not.toContain("PRIVATE");
    expect(buildInitialAssessment({ ...input, secondEvidenceCardId: a.id }, cards).valid).toBe(false);
    expect(buildInitialAssessment({ ...input, secondEvidenceCardId: linked.id }, [a, { ...linked, playerId: "another" }]).valid).toBe(false);
  });
});
