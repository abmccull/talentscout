import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { Club, ClubFinancialObligation, GameState, LoanDeal } from "@/engine/core/types";
import { buildLoanWageContributionObligation, settleWeeklyClubObligations } from "@/engine/finance/clubEconomics";
import { readArchivedLoanWageContribution } from "@/engine/world/loanWageArchive";
import { readStoredLoanDeal } from "@/engine/world/archivedLoanHistory";
import { compactLongCareerHistory } from "@/engine/world/saveRetention";
import { db, loadGame, migrateSaveState, saveGame } from "@/lib/db";

const fixture = JSON.parse(readFileSync(new URL("../fixtures/saves/v5-save-record.json", import.meta.url), "utf8")) as { state: object };

function club(id: string, financialObligations: ClubFinancialObligation[]): Club {
  return { id, name: id, shortName: id, leagueId: "league", reputation: 20, budget: 20_000,
    scoutingPhilosophy: "academyFirst", managerId: "manager", playerIds: [], youthAcademyRating: 10, financialObligations };
}

function loanWage(loan: LoanDeal): ClubFinancialObligation {
  return buildLoanWageContributionObligation({ playerId: loan.playerId, creditorClubId: loan.parentClubId,
    weeklyAmount: 750, remainingWeeks: 5, currentWeek: loan.startWeek, currentSeason: loan.startSeason });
}

function savedCareer() {
  const legacy = migrateSaveState(fixture.state);
  const historical: LoanDeal = { id: "historical-deal", playerId: "first-player", parentClubId: "owner", loanClubId: "borrower",
    startWeek: 34, startSeason: 1, endWeek: 9, endSeason: 2, loanFee: 100, wageContribution: 50,
    recallClause: true, status: "completed", outcome: "successful",
    performanceRecord: { appearances: 9, goals: 3, assists: 2, avgRating: 7.2, developmentDelta: 2,
      parentClubSatisfaction: 70, loanClubSatisfaction: 80 } };
  const active: LoanDeal = { ...historical, id: "active-deal", playerId: "second-player", startWeek: 1,
    startSeason: 4, endWeek: 9, endSeason: 4, status: "active", outcome: undefined, performanceRecord: undefined };
  const settled: ClubFinancialObligation = { ...loanWage(historical), amount: 0, remainingWeeks: 0,
    status: "settled", lastProcessedWeek: 8, lastProcessedSeason: 2 };
  const activeWages = loanWage(active);
  const before: GameState = { ...legacy, currentSeason: 4, currentWeek: 2, activeLoans: [active], loanHistory: [historical],
    clubs: { borrower: club("borrower", [settled, activeWages]), owner: club("owner", []) } };
  return { before, historical, settled, activeWages };
}

it("keeps a compact wage receipt and independent active cash exact through IndexedDB and save decoding", async () => {
  const { before, historical, settled, activeWages } = savedCareer();
  const compacted = compactLongCareerHistory(before);
  expect(readStoredLoanDeal(compacted.loanHistory![0]).archivedWageContribution).toEqual([1, 750, 8, 2]);
  await saveGame(1, "Loan archive career", compacted);
  expect((await db.saves.get(1))?.schemaVersion).toBe(8);
  expect((await db.saves.get(1))?.compressedState?.byteLength).toBeGreaterThan(0);
  db.close();
  await db.open();

  const loaded = (await loadGame(1))!;
  expect(loaded.loanHistory).toEqual([{ ...historical, archivedWageContribution: [1, 750, 8, 2] }]);
  expect(readArchivedLoanWageContribution(loaded.loanHistory![0])).toEqual(settled);
  expect(loaded.clubs.borrower.financialObligations).toEqual([activeWages]);
  const originalCash = settleWeeklyClubObligations(before.clubs, 2, 4);
  const reloadedCash = settleWeeklyClubObligations(loaded.clubs, 2, 4);
  expect(reloadedCash.processedObligationIds).toEqual([activeWages.id]);
  expect(reloadedCash.clubs.borrower.budget).toBe(originalCash.clubs.borrower.budget);
  expect(reloadedCash.clubs.owner.budget).toBe(originalCash.clubs.owner.budget);
});

it.each([
  { name: "an unknown tuple version", tuple: [2, 750, 8, 2] },
  { name: "an extra tuple field", tuple: [1, 750, 8, 2, 0] },
  { name: "a fractional weekly amount", tuple: [1, 750.5, 8, 2] },
  { name: "an invalid week coordinate", tuple: [1, 750, 1000, 1] },
  { name: "settlement on the creation week", tuple: [1, 750, 34, 1] },
  { name: "settlement after the loan term", tuple: [1, 750, 10, 2] },
])("rejects $name at the actual save-load boundary", ({ tuple }) => {
  const { before, historical } = savedCareer();
  const compacted = compactLongCareerHistory(before);
  const invalid = { ...compacted, loanHistory: [{ ...historical, archivedWageContribution: tuple }] };
  expect(() => migrateSaveState(invalid)).toThrow(/archived loan wage obligation/);
});

it("loads unrelated legacy deals sharing an ID without changing either dated wage origin", () => {
  const { before, settled } = savedCareer();
  const compacted = compactLongCareerHistory(before);
  const original = readStoredLoanDeal(compacted.loanHistory![0]);
  const unrelated: LoanDeal = {
    ...original, playerId: "another-player", parentClubId: "another-owner", loanClubId: "another-borrower",
    startSeason: 29, startWeek: 8, endSeason: 29, endWeek: 24, archivedWageContribution: undefined,
  };
  const history = [original, unrelated];
  const loaded = migrateSaveState({ ...compacted, currentSeason: 31, currentWeek: 1, loanHistory: history });
  expect(loaded.loanHistory).toStrictEqual(history);
  expect(readArchivedLoanWageContribution(loaded.loanHistory![0])).toStrictEqual(settled);
  expect(readArchivedLoanWageContribution(loaded.loanHistory![1])).toBeUndefined();
});

it("preserves omitted legacy archives and rejects ambiguous or active archival ownership", () => {
  const { before, historical } = savedCareer();
  expect(migrateSaveState(before).loanHistory).toEqual([historical]);
  expect(migrateSaveState({ ...before, activeLoans: undefined, loanHistory: undefined }).loanHistory).toBeUndefined();
  const compacted = compactLongCareerHistory(before);
  const archive = readStoredLoanDeal(compacted.loanHistory![0]);
  expect(() => migrateSaveState({ ...compacted, activeLoans: [{ ...archive, status: "active" }] }))
    .toThrow(/archived loan wage obligation/);
  expect(() => migrateSaveState({ ...compacted, loanHistory: [archive, { ...historical, id: "second-deal-same-origin" }] }))
    .toThrow(/archived loan wage obligation/);
  expect(() => migrateSaveState({ ...compacted, clubs: before.clubs })).toThrow(/archived loan wage obligation/);
  expect(() => migrateSaveState({ ...compacted, loanHistory: [{ ...archive, outcome: "recalled-early" }] }))
    .toThrow(/archived loan wage obligation/);
  expect(() => migrateSaveState({ ...compacted, currentSeason: 2, currentWeek: 7 }))
    .toThrow(/archived loan wage obligation/);
});
