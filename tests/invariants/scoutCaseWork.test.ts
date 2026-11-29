import { describe, expect, it } from "vitest";
import type { GameState } from "@/engine/core/types";
import { createConsequenceEngineState, type Obligation } from "@/engine/consequences";
import { buildCaseWorkActivity, settleProfessionalCaseWork } from "@/engine/youth/caseWork";
import { evaluateStakeholderMemoryPolicy } from "@/engine/consequences/stakeholderMemoryPolicy";

const deadline = { season: 1, week: 12 };
const earlier = { season: 1, week: 11 };
const promise: Obligation = {
  id: "promise", kind: "welfareUpdate", creditor: { kind: "family", id: "p" },
  debtor: { kind: "scout", id: "s" }, sourceDecisionId: "d", terms: "Check in with the family",
  createdAt: { season: 1, week: 9 }, dueAt: deadline, status: "active",
  metadata: { playerId: "p", actorName: "Mala’s family", familyId: "education-versus-relocation", caseId: "case_s_p" },
};
function state(obligation: Obligation): GameState {
  return {
    currentSeason: 1, currentWeek: 12, scout: { id: "s" }, reportDeliveries: {}, reports: {},
    scoutingCases: {}, inbox: [],
    consequenceState: { ...createConsequenceEngineState(), obligations: { promise: obligation } },
  } as unknown as GameState;
}
function influence(game: GameState, creditor = promise.creditor) {
  return evaluateStakeholderMemoryPolicy({
    domain: "contactRelationship", now: deadline, stakeholder: creditor,
    subject: promise.debtor, memories: game.consequenceState.memories,
  }).scoreAdjustment;
}

describe("reachable professional case work", () => {
  it.each([
    "pathwayRebuild", "welfareUpdate", "reassessment", "comparativeBrief", "currentRoleReport",
    "sourceProtection", "sideBySideReview", "followUpPacket", "quietHandlingPlan", "trialShortlist", "environmentBrief",
  ])("resolves %s only on the matching completed day", kind => {
    const agreed = { ...promise, kind };
    const game = state(agreed);
    const activity = buildCaseWorkActivity(agreed)!;
    expect(activity.targetId).toBe("p");
    expect(settleProfessionalCaseWork(game, [{ ...activity, targetId: "other" }], earlier)).toBe(game);
    const done = settleProfessionalCaseWork(game, [activity, activity], deadline);
    expect(done.consequenceState.obligations.promise.status).toBe("fulfilled");
    expect(settleProfessionalCaseWork(done, [activity], deadline)).toBe(done);
    expect(influence(done)).toBeGreaterThan(0);
    expect(influence(done, { kind: "family", id: "unrelated" })).toBe(0);
    const missed = settleProfessionalCaseWork(game, [], deadline);
    expect(missed.consequenceState.obligations.promise.status).toBe("expired");
    expect(influence(missed)).toBeLessThan(0);
    expect(settleProfessionalCaseWork(missed, [activity], { season: 2, week: 1 })).toBe(missed);
  });

  it("keeps a confidential window only when the full period has elapsed", () => {
    const game = state({ ...promise, kind: "confidentiality" });
    expect(settleProfessionalCaseWork(game, [], earlier)).toBe(game);
    expect(settleProfessionalCaseWork(game, [], deadline).consequenceState.obligations.promise.status).toBe("fulfilled");
  });

  it.each([
    { intendedClubId: "other" },
    { creditedClientClubId: "other" },
    { intendedClubId: "other", creditedClientClubId: "unrelated" },
    { intendedClubId: "other", creditedClientClubId: "other", submittedWeek: 8 },
  ])("preserves privacy for historical reports without a named delivery in the agreed window", fields => {
    const game = state({ ...promise, kind: "confidentiality" });
    const historical = {
      ...game,
      reports: { archived: { playerId: "p", scoutId: "s", submittedWeek: 10, submittedSeason: 1, ...fields } },
    } as unknown as GameState;
    expect(settleProfessionalCaseWork(historical, [], deadline).consequenceState.obligations.promise.status).toBe("fulfilled");
  });

  it("breaks confidentiality if the promised dossier is listed on the public market", () => {
    const game = state({ ...promise, kind: "confidentiality" });
    const listed = { ...game, finances: { reportListings: [{ reportId: "r", listedWeek: 10, listedSeason: 1 }] },
      reports: { r: { playerId: "p" } },
    } as unknown as GameState;
    const breached = settleProfessionalCaseWork(listed, [], earlier);
    expect(breached.consequenceState.obligations.promise.status).toBe("breached");
    expect(influence(breached)).toBeLessThan(0);
    expect(settleProfessionalCaseWork(breached, [], deadline)).toBe(breached);
  });
});
