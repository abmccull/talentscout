import { describe, expect, it, vi } from "vitest";
import type { FinancialRecord, NewGameConfig, RetainerContract } from "@/engine/core/types";
import { initializeFinances } from "@/engine/finance/expenses";
import { getEmployeeTrackRecord } from "@/engine/finance/employeeTrackRecord";
import { industryAwardProgress } from "@/engine/finance/awards";
import {
  acceptRetainer,
  closeRetainerPeriod,
  recordRetainerDelivery,
  getRetainerCloseReferenceId,
  processRetainerRenewals,
} from "@/engine/finance/retainers";
import { RNG } from "@/engine/rng";
import { createScout } from "@/engine/scout/creation";

const CONFIG: NewGameConfig = {
  scoutFirstName: "Retainer",
  scoutLastName: "Invariant",
  scoutAge: 32,
  specialization: "youth",
  difficulty: "normal",
  worldSeed: "retainer-close-invariant",
  startingCountry: "england",
  selectedCountries: ["england"],
  skillAllocations: {
    technicalEye: 2,
    physicalAssessment: 1,
    psychologicalRead: 1,
    tacticalUnderstanding: 1,
    dataLiteracy: 1,
    playerJudgment: 1,
    potentialAssessment: 1,
  },
};

function activeRetainer(overrides: Partial<RetainerContract> = {}): RetainerContract {
  return {
    id: "retainer-club-1",
    clubId: "club-1",
    tier: 1,
    monthlyFee: 1_000,
    requiredReportsPerMonth: 2,
    reportsDeliveredThisMonth: 2,
    status: "active",
    brief: {
      focus: "academy",
      targetPositions: ["CM"],
      ageRange: [15, 20],
      minimumReportQuality: 54,
      description: "Find a youth central midfielder for the academy pathway.",
    },
    ...overrides,
  };
}

function financesWithRetainer(contract: RetainerContract, satisfaction = 50) {
  const scout = createScout(CONFIG, new RNG("retainer-close-scout"));
  const finances = initializeFinances(scout, "independent", "normal");
  return {
    ...finances,
    retainerContracts: [contract],
    clientRelationships: [{
      clubId: contract.clubId,
      satisfaction,
      totalReportsDelivered: 0,
      totalRevenue: 0,
      tenureWeeks: 4,
      preferences: [],
      status: "active" as const,
      lastInteractionWeek: 1,
      lastInteractionSeason: 1,
    }],
  };
}

describe("retainer period-close invariant", () => {
  it("allocates only completed staff units of the paid invoice, preserves the owner's share and starts a fresh period", () => {
    const deal = activeRetainer({ reportsDeliveredThisMonth: 0, requiredReportsPerMonth: 3, monthlyFee: 1_001 });
    let f: FinancialRecord = financesWithRetainer(deal);
    f.staffWorkProducts = ["one", "two"].map(id => ({ id, employeeId: id, clientClubId: deal.clubId })) as FinancialRecord["staffWorkProducts"];
    const submit = (record: FinancialRecord, id: string) => recordRetainerDelivery(record, deal.clubId,
      { id, qualityScore: 78 }, { position: "CM", age: 17 });
    for (const id of ["owner", "one", "one", "two"]) f = submit(f, id);
    expect(getEmployeeTrackRecord(f, "one").revenue).toBe(0);
    const closed = closeRetainerPeriod(f, 4, 1).finances;
    expect(getEmployeeTrackRecord(closed, "one").revenue).toBe(334);
    expect(getEmployeeTrackRecord(closed, "two").revenue).toBe(334);
    expect(closed.balance - f.balance).toBe(1001);
    expect(closed.transactions.at(-1)?.employeeShares?.map(share => [share.sources, share.totalUnits]))
      .toEqual([[["one"], 3], [["two"], 3]]);
    let next = closed;
    for (const id of ["owner-new", "owner-next", "owner-last"]) next = submit(next, id);
    expect(getEmployeeTrackRecord(closeRetainerPeriod(next, 8, 1).finances, "one").revenue).toBe(334);
    const sourced = closeRetainerPeriod({ ...f, retainerContracts: [{ ...f.retainerContracts[0], sourcedByEmployeeId: "finder" }] }, 4, 1).finances;
    expect(getEmployeeTrackRecord(sourced, "one").revenue).toBe(0);
    expect(getEmployeeTrackRecord(sourced, "finder").revenue).toBe(1001);
  });
  it("records receipts only when a manager's client actually pays, even after the manager leaves", () => {
    const origin = "previous-manager";
    const client = activeRetainer({ sourcedByEmployeeId: origin });
    const original = financesWithRetainer(client);
    expect(getEmployeeTrackRecord(original, origin)).toMatchObject({ retainersWon: 1, revenue: 0 });
    const closed = closeRetainerPeriod(original, 4, 1).finances;
    const repeated = closeRetainerPeriod(closed, 4, 1).finances;
    expect(getEmployeeTrackRecord(repeated, origin)).toMatchObject({ retainersWon: 1, revenue: 1_000, net: 1_000 });
    expect(getEmployeeTrackRecord(repeated, "other").revenue).toBe(0);
    const missed = closeRetainerPeriod(financesWithRetainer({ ...client, reportsDeliveredThisMonth: 0 }), 4, 1).finances;
    expect(getEmployeeTrackRecord(missed, origin).revenue).toBe(0);
  });

  it("retains the two signed reports behind a manager-sourced fee without counting its cash twice", () => {
    const client = activeRetainer({ sourcedByEmployeeId: "account-manager", reportsDeliveredThisMonth: 0 });
    const scout = createScout(CONFIG, new RNG("paid-reports"));
    let f: FinancialRecord = financesWithRetainer(client);
    f.staffWorkProducts = ["Mara", "Rio"].map((name) => ({
      id: "report-" + name, employeeId: "scout-" + name, employeeName: name, clientClubId: client.clubId,
      reviewerId: scout.id, signedOffQualityScore: 80, status: "delivered", playerId: "player-" + name, subjectName: "Player " + name,
    })) as FinancialRecord["staffWorkProducts"];
    for (const product of f.staffWorkProducts) {
      f = recordRetainerDelivery(f, client.clubId, { id: product.id, qualityScore: 80 }, { position: "CM", age: 17 });
    }
    expect(industryAwardProgress(f, scout, 1, 4).staffPair).toEqual([]);
    const paid = closeRetainerPeriod(f, 4, 1).finances;
    expect(paid.transactions.at(-1)?.contributingWorkIds).toEqual(["report-Mara", "report-Rio"]);
    expect(industryAwardProgress(paid, scout, 1, 4).staffPair.map(p => p.name)).toEqual(["Mara", "Rio"]);
    expect(paid.balance - f.balance).toBe(1000);
    expect(getEmployeeTrackRecord(paid, "account-manager").revenue).toBe(1000);
    expect(getEmployeeTrackRecord(paid, "scout-Mara").revenue).toBe(0);
  });
  it("honours an existing high-fee retainer when automatic expansion would reduce its rate", () => {
    const deal = activeRetainer({ tier: 4, monthlyFee: 20_000, requiredReportsPerMonth: 7 });
    const random = new RNG("retainer-grandfathered");
    vi.spyOn(random, "chance").mockReturnValue(true);
    const renewed = processRetainerRenewals(random, financesWithRetainer(deal, 95), 12, 1);
    expect(renewed.retainerContracts[0]).toMatchObject({
      tier: 4, requiredReportsPerMonth: 7, monthlyFee: 20_000, termEndsWeek: 24,
    });
  });

  it("pays and resets a fulfilled contract exactly once", () => {
    const before = financesWithRetainer(activeRetainer());
    const referenceId = getRetainerCloseReferenceId("retainer-club-1", 4, 1);

    const closed = closeRetainerPeriod(before, 4, 1);
    const replayed = closeRetainerPeriod(closed.finances, 4, 1);

    expect(closed.events).toEqual([
      expect.objectContaining({
        contractId: "retainer-club-1",
        outcome: "paid",
        amount: 1_000,
        referenceId,
      }),
    ]);
    expect(closed.finances.balance - before.balance).toBe(1_000);
    expect(closed.finances.retainerRevenue - before.retainerRevenue).toBe(1_000);
    expect(closed.finances.retainerContracts[0]).toMatchObject({
      status: "active",
      reportsDeliveredThisMonth: 0,
    });
    expect(closed.finances.transactions.filter(
      (transaction) => transaction.referenceId === referenceId,
    )).toHaveLength(1);
    expect(replayed.finances).toBe(closed.finances);
    expect(replayed.events).toEqual([]);
    expect(replayed.finances.transactions.reduce(
      (sum, transaction) => sum + transaction.amount,
      0,
    )).toBe(replayed.finances.balance);
  });

  it("applies one failure, suspends the contract, and records a zero-value close", () => {
    const before = financesWithRetainer(activeRetainer({ reportsDeliveredThisMonth: 1 }));
    const referenceId = getRetainerCloseReferenceId("retainer-club-1", 4, 1);

    const closed = closeRetainerPeriod(before, 4, 1);
    const replayed = closeRetainerPeriod(closed.finances, 4, 1);

    expect(closed.events).toEqual([
      expect.objectContaining({ outcome: "missed", amount: 0, referenceId }),
    ]);
    expect(closed.finances.clientRelationships[0].satisfaction).toBe(40);
    expect(closed.finances.retainerContracts[0]).toMatchObject({
      status: "suspended",
      reportsDeliveredThisMonth: 0,
    });
    expect(closed.finances.transactions.filter(
      (transaction) => transaction.referenceId === referenceId,
    )).toEqual([expect.objectContaining({ amount: 0 })]);
    expect(replayed.finances).toBe(closed.finances);
    expect(replayed.events).toEqual([]);
    expect(replayed.reputationPenalty).toBe(0);
  });

  it("reports a termination penalty once when satisfaction crosses the threshold", () => {
    const before = financesWithRetainer(
      activeRetainer({ reportsDeliveredThisMonth: 0 }),
      30,
    );
    const referenceId = getRetainerCloseReferenceId("retainer-club-1", 8, 1);

    const closed = closeRetainerPeriod(before, 8, 1);
    const replayed = closeRetainerPeriod(closed.finances, 8, 1);

    expect(closed.events).toEqual([
      expect.objectContaining({ outcome: "terminated", referenceId }),
    ]);
    expect(closed.reputationPenalty).toBe(5);
    expect(closed.finances.retainerContracts).toEqual([]);
    expect(closed.finances.failedContractCount).toBe(1);
    expect(closed.finances.transactions.filter(
      (transaction) => transaction.referenceId === referenceId,
    )).toHaveLength(1);
    expect(replayed.finances).toBe(closed.finances);
    expect(replayed.events).toEqual([]);
    expect(replayed.reputationPenalty).toBe(0);
  });

  it("does not close a period on an ordinary week", () => {
    const before = financesWithRetainer(activeRetainer());
    const result = closeRetainerPeriod(before, 3, 1);

    expect(result.finances).toBe(before);
    expect(result.events).toEqual([]);
    expect(result.reputationPenalty).toBe(0);
  });

  it("anchors settlement and renewal dates to the contract start", () => {
    const created = createScout(CONFIG, new RNG("retainer-relative-scout"));
    const scout = {
      ...created,
      careerPath: "independent" as const,
      independentTier: 2 as const,
    };
    const base = initializeFinances(scout, "independent", "normal");
    const contract = activeRetainer({
      offeredWeek: 3,
      offeredSeason: 1,
      termMonths: 3,
    });
    const accepted = acceptRetainer(base, contract, scout, 38);
    expect(accepted).not.toBeNull();
    if (!accepted) return;

    const withRelationship = {
      ...accepted,
      clientRelationships: [{
        clubId: contract.clubId,
        satisfaction: 50,
        totalReportsDelivered: 0,
        totalRevenue: 0,
        tenureWeeks: 0,
        preferences: [],
        status: "active" as const,
        lastInteractionWeek: 3,
        lastInteractionSeason: 1,
      }],
    };
    expect(withRelationship.retainerContracts[0]).toMatchObject({
      startWeek: 3,
      startSeason: 1,
      nextSettlementWeek: 7,
      nextSettlementSeason: 1,
      termEndsWeek: 15,
      termEndsSeason: 1,
    });

    expect(closeRetainerPeriod(withRelationship, 4, 1, 38).events).toEqual([]);
    const settled = closeRetainerPeriod(withRelationship, 7, 1, 38);
    expect(settled.events[0]).toMatchObject({ outcome: "paid", amount: 1_000 });
    expect(settled.finances.retainerContracts[0]).toMatchObject({
      nextSettlementWeek: 11,
      nextSettlementSeason: 1,
    });

    const beforeTerm = processRetainerRenewals(
      new RNG("retainer-renew-before"),
      settled.finances,
      12,
      1,
      38,
    );
    expect(beforeTerm.retainerContracts[0].termEndsWeek).toBe(15);
    const renewed = processRetainerRenewals(
      new RNG("retainer-renew-due"),
      beforeTerm,
      15,
      1,
      38,
    );
    expect(renewed.retainerContracts[0]).toMatchObject({
      status: "active",
      termEndsWeek: 27,
      termEndsSeason: 1,
    });
  });
});
