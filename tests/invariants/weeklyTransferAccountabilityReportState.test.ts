import { describe, expect, it } from "vitest";

import type { GameState, Player, ReportDelivery, Scout, ScoutReport } from "@/engine/core/types";
import { countDepartmentSignings } from "@/engine/finance/clubBonuses";
import { initializeFinances } from "@/engine/finance/expenses";
import { processWeeklyTransferAccountability } from "@/stores/actions/weeklyTransferAccountability";

const REPORT: ScoutReport = {
  id: "report-signed-later",
  caseId: "case-signed-later",
  playerId: "player-1",
  scoutId: "scout-1",
  submittedWeek: 3,
  submittedSeason: 1,
  attributeAssessments: [],
  strengths: ["Press resistance"],
  weaknesses: ["Aerial duels"],
  conviction: "strongRecommend",
  summary: "Ready for a front-foot possession side.",
  estimatedValue: 2_000_000,
  qualityScore: 82,
};

const DELIVERY: ReportDelivery = {
  id: "delivery-signed-later",
  caseId: "case-signed-later",
  reportId: REPORT.id,
  clubId: "club-target",
  channel: "marketplaceSale",
  status: "delivered",
  deliveredWeek: 4,
  deliveredSeason: 1,
  listingId: "listing-signed-later",
  bidId: "bid-signed-later",
  price: 1_000,
};

function createState(): GameState {
  const scout = {
    id: "scout-1",
    careerPath: "independent",
    careerTier: 2,
    reputation: 50,
    salary: 0,
  } as unknown as Scout;
  const player = {
    id: "player-1",
    firstName: "Nico",
    lastName: "Vale",
    age: 21,
    currentAbility: 116,
    contractClubId: "club-source",
    clubId: "club-source",
  } as Player;

  return {
    seed: "weekly-transfer-accountability-report-state",
    currentWeek: 7,
    currentSeason: 1,
    scout,
    reports: { [REPORT.id]: REPORT },
    reportDeliveries: { [DELIVERY.id]: DELIVERY },
    scoutingCases: {},
    clubDecisions: {},
    playerMovementHistory: [],
    players: { [player.id]: player },
    clubs: {
      "club-target": { name: "Target FC", shortName: "TFC" },
      "club-source": { name: "Source FC", shortName: "SFC" },
    },
    fixtures: {},
    transferRecords: [],
    finances: {
      ...initializeFinances(scout, "independent", "normal"),
      reportListings: [{
        id: "listing-signed-later",
        reportId: REPORT.id,
        caseId: REPORT.caseId!,
        price: 1_000,
        isExclusive: true,
        status: "sold",
        buyerClubId: "club-target",
        listedWeek: 3,
        listedSeason: 1,
        biddingEndsWeek: 5,
        biddingEndsSeason: 1,
        bids: [{
          id: "bid-signed-later",
          listingId: "listing-signed-later",
          clubId: "club-target",
          amount: 1_000,
          placedWeek: 4,
          placedSeason: 1,
          expiryWeek: 6,
          expirySeason: 1,
          status: "accepted",
          needMatchScore: 78,
        }],
      }],
    },
    inbox: [],
  } as unknown as GameState;
}

describe("weekly transfer accountability report state", () => {
  it("marks the originating report signed only after the authoritative transfer applies", () => {
    const beforeTick = createState();
    const afterTick = {
      ...beforeTick,
      playerMovementHistory: [{
        id: "movement-1",
        playerId: "player-1",
        type: "permanentTransfer" as const,
        fromClubId: "club-source",
        toClubId: "club-target",
        fee: 2_000_000,
        week: 6,
        season: 1,
      }],
    };

    const result = processWeeklyTransferAccountability({
      beforeTick,
      state: afterTick,
      transfers: [{
        playerId: "player-1",
        fromClubId: "club-source",
        toClubId: "club-target",
        fee: 2_000_000,
        week: 6,
        season: 1,
      }],
    });

    expect(beforeTick.reports[REPORT.id].clubResponse).toBeUndefined();
    expect(result.reports[REPORT.id].clubResponse).toBe("signed");
    const credit = result.reportDeliveries[DELIVERY.id].signingCredit;
    expect(credit).toMatchObject({ movementId:"movement-1", scoutId:"scout-1", playerId:REPORT.playerId, clubId:DELIVERY.clubId,
      sourceId:DELIVERY.id, reportId:REPORT.id, delta:2, season:1, week:6 });
    expect(result.scout.reputation).toBe(52);
    const client = result.finances!.clientRelationships.find(c => c.clubId === DELIVERY.clubId);
    const placement = result.finances!.transactions.find(t => t.category === "placement");
    expect(client).toMatchObject({ satisfaction:56,status:"active",totalRevenue:placement?.amount });
    const reload = JSON.parse(JSON.stringify(result)) as GameState;
    const retried = processWeeklyTransferAccountability({ beforeTick,state:reload,transfers:[afterTick.playerMovementHistory[0]] });
    expect(retried.scout.reputation).toBe(52);
    expect(retried.finances!.clientRelationships).toEqual(result.finances!.clientRelationships);
    expect(retried.finances!.balance).toBe(result.finances!.balance);
    // The staff and club receipts outlive both the display ledger and the recent bank transactions.
    reload.scout.reputationJournal!.entries = [];
    reload.finances!.transactions = [];
    const compacted = processWeeklyTransferAccountability({ beforeTick,state:reload,transfers:[afterTick.playerMovementHistory[0]] });
    expect(compacted.scout.reputation).toBe(52);
    expect(compacted.finances!.balance).toBe(result.finances!.balance);
    expect(compacted.finances!.clientRelationships).toEqual(result.finances!.clientRelationships);

    // The signing took place in season 1. It first earns a department award when
    // observable career results mature, alongside this year's academy placement.
    const mature = {
      ...result,
      currentSeason: 3,
      transferRecords: result.transferRecords.map(record => ({ ...record, outcome: "hit" as const })),
      alumniRecords: [{ playerId: "academy-player", placedSeason: 2, placedClubId: "club-target" }] as GameState["alumniRecords"],
    };
    expect(countDepartmentSignings(mature, result.transferRecords, 2, "club-target")).toBe(2);
    expect(countDepartmentSignings(mature, mature.transferRecords, 3, "club-target")).toBe(0);
    expect(countDepartmentSignings(mature, result.transferRecords, 2, "club-other")).toBe(0);
  });

  it("keeps an unrelated destination predictive instead of claiming causal signing credit", () => {
    const beforeTick = createState();
    const unrelatedDestination = "club-unrelated";
    const afterTick = {
      ...beforeTick,
      clubs: {
        ...beforeTick.clubs,
        [unrelatedDestination]: {
          ...beforeTick.clubs["club-target"],
          id: unrelatedDestination,
          name: "Unrelated FC",
          shortName: "UFC",
        },
      },
      playerMovementHistory: [{
        id: "movement-unrelated",
        playerId: "player-1",
        type: "permanentTransfer" as const,
        fromClubId: "club-source",
        toClubId: unrelatedDestination,
        fee: 2_000_000,
        week: 6,
        season: 1,
      }],
    };

    const result = processWeeklyTransferAccountability({
      beforeTick,
      state: afterTick,
      transfers: [{
        playerId: "player-1",
        fromClubId: "club-source",
        toClubId: unrelatedDestination,
        fee: 2_000_000,
        week: 6,
        season: 1,
      }],
    });

    expect(result.transferRecords).toHaveLength(1);
    expect(result.reports[REPORT.id].clubResponse).toBeUndefined();
    expect(result.reportDeliveries[DELIVERY.id].signingCredit).toBeUndefined();
    expect(result.scout.reputation).toBe(50);
    expect(result.finances?.transactions).toHaveLength(
      beforeTick.finances?.transactions.length ?? 0,
    );
  });
  it("does not credit a director who signs against explicit advice to pass", () => {
    const before = createState();
    before.reports[REPORT.id] = { ...REPORT,recommendedAction:"pass" };
    const move = { id:"contrary",type:"permanentTransfer" as const,playerId:REPORT.playerId,fromClubId:"club-source",
      toClubId:DELIVERY.clubId,fee:1_500_000,season:1,week:6 };
    const result = processWeeklyTransferAccountability({ beforeTick:before,state:{...before,playerMovementHistory:[move]},transfers:[move] });
    expect(result.reports[REPORT.id].clubResponse).toBeUndefined();
    expect(result.reportDeliveries[DELIVERY.id].signingCredit).toBeUndefined();
    expect(result.scout.reputation).toBe(50);
    expect(result.finances!.balance).toBe(before.finances!.balance);
  });
});
