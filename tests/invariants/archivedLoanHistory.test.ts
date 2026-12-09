import { describe, expect, it } from "vitest";
import type { LoanDeal } from "@/engine/core/types";
import {
  compactArchivedLoanHistory,
  isValidStoredLoanHistory,
  readStoredLoanDeal,
  storedLoanId,
  usesPackedLoanHistory,
} from "@/engine/world/archivedLoanHistory";
import { isValidLoanWageArchiveState, readArchivedLoanWageContribution } from "@/engine/world/loanWageArchive";

function settledLoan(overrides: Partial<LoanDeal> = {}): LoanDeal {
  return {
    id: "same-loan-id", playerId: "former-prospect", parentClubId: "owner", loanClubId: "borrower",
    startWeek: 11, startSeason: 1, endWeek: 32, endSeason: 1, loanFee: 0, wageContribution: 0,
    recallClause: false, status: "completed", outcome: "neutral", archivedWageContribution: [1, 500, 30, 1],
    ...overrides,
  };
}

describe("cold loan history", () => {
  it("round-trips closed rows without reordering, changing values, or dropping optional zeroes", () => {
    const older = settledLoan({
      buyOptionFee: 0, agreedPlayingTime: "prospect", startCurrentAbility: 0, monitoringWeeks: [],
      performanceRecord: { appearances: 0, goals: 0, assists: 0, avgRating: 0, developmentDelta: -1,
        parentClubSatisfaction: 50, loanClubSatisfaction: 45 },
    });
    const recent = settledLoan({ id: "recent", startSeason: 3, endSeason: 3, archivedWageContribution: [1, 500, 30, 3] });
    const daysApart = settledLoan({ playerId: "other-player", startSeason: 2, endSeason: 2,
      archivedWageContribution: [1, 650, 28, 2] });
    const history = [older, recent, daysApart];
    const compacted = compactArchivedLoanHistory({ loanHistory: history, currentSeason: 5 })!;
    expect(compacted.map(Array.isArray)).toEqual([true, false, true]);
    expect(compacted[1]).toBe(recent);
    expect(compacted.map(storedLoanId)).toEqual(history.map((loan) => loan.id));
    const restored = JSON.parse(JSON.stringify(compacted)) as typeof compacted;
    expect(usesPackedLoanHistory(restored)).toBe(true);
    expect(isValidStoredLoanHistory(restored)).toBe(true);
    expect(restored.map((loan) => readStoredLoanDeal(loan))).toStrictEqual(history);
    expect(readArchivedLoanWageContribution(restored[0])).toEqual(readArchivedLoanWageContribution(older));
    expect(compactArchivedLoanHistory({ loanHistory: restored, currentSeason: 5 })).toBe(restored);
  });

  it("does not compact authored, recently completed, or extended legacy records", () => {
    const missingArchive = settledLoan({ archivedWageContribution: undefined });
    const authored = settledLoan({ scoutId: "scout" });
    const referenced = settledLoan({ id: "recommendation-owned" });
    const legacy = { ...settledLoan(), customField: "legacy" };
    const unknownUndefined = { ...settledLoan(), customField: undefined };
    const explicitNull = { ...settledLoan(), buyOptionFee: null } as unknown as LoanDeal;
    const history = [missingArchive, authored, referenced, legacy, unknownUndefined, explicitNull];
    const loanRecommendations = [{ loanDealId: referenced.id }] as Parameters<typeof compactArchivedLoanHistory>[0]["loanRecommendations"];
    expect(compactArchivedLoanHistory({ loanHistory: history, loanRecommendations, currentSeason: 5 })).toBe(history);
  });

  it("treats own undefined on understood optional fields as JSON omission", () => {
    const live = settledLoan({
      buyOptionFee: undefined, agreedPlayingTime: undefined, startCurrentAbility: undefined,
      monitoringWeeks: undefined, performanceRecord: undefined,
    });
    const [packed] = compactArchivedLoanHistory({ loanHistory: [live], currentSeason: 5 })!;
    expect(Array.isArray(packed)).toBe(true);
    expect(readStoredLoanDeal(packed)).toStrictEqual(JSON.parse(JSON.stringify(live)));
    expect(Object.hasOwn(live, "buyOptionFee")).toBe(true);
  });

  it("rejects malformed packed rows, while unrelated dated loans with a reused ID remain valid", () => {
    const initial = settledLoan();
    const separate = settledLoan({ playerId: "different-prospect", startSeason: 2, endSeason: 2,
      archivedWageContribution: [1, 600, 30, 2] });
    const loanHistory = compactArchivedLoanHistory({ loanHistory: [initial, separate], currentSeason: 6 })!;
    const rows = loanHistory.map((loan) => {
      if (!Array.isArray(loan)) throw new Error("Fixture contains inline history");
      return loan;
    });
    const [packed] = rows;
    const state = { loanHistory, activeLoans: [], clubs: {}, currentSeason: 6, currentWeek: 1 };
    expect(isValidLoanWageArchiveState(state)).toBe(true);
    expect(isValidLoanWageArchiveState({ ...state, loanHistory: [packed, { ...initial, id: "ambiguous-origin" }] })).toBe(false);
    for (const bad of [[1, "truncated"], [2, ...packed.slice(1)], [...packed, null],
      packed.map((field, index) => index === 13 ? [1, 600, 33, 1] : field)]) {
      expect(usesPackedLoanHistory([bad])).toBe(true);
      expect(isValidStoredLoanHistory([bad])).toBe(false);
    }
  });
});
