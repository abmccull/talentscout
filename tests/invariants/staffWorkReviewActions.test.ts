import { describe, expect, it } from "vitest";
import type {
  ConsultingContract,
  FinancialRecord,
  GameState,
  Player,
  StaffScoutingWorkProduct,
} from "@/engine/core/types";
import { createFinanceActions } from "@/stores/actions/financeActions";
import type { GameStoreState } from "@/stores/gameStoreTypes";
import type { GetState, SetState } from "@/stores/actions/types";
import { getWeeklyStaffSignoffs, staffDeliveryRestriction } from "@/engine/finance/staffWorkReview";
import { knownScoutingIds } from "@/lib/playerResolution";
import { processPlacementOutcome } from "@/engine/youth/placement";
import { RNG } from "@/engine/rng";

function playerFixture(overrides: Partial<Player> = {}): Player {
  return {
    id: "player-1",
    firstName: "Mika",
    lastName: "Rowe",
    age: 18,
    dateOfBirth: { day: 1, month: 1, year: 2008 },
    nationality: "English",
    position: "CM",
    secondaryPositions: [],
    preferredFoot: "right",
    clubId: "club-origin",
    contractClubId: "club-origin",
    contractExpiry: 3,
    wage: 500,
    marketValue: 125_000,
    attributes: {} as Player["attributes"],
    currentAbility: 85,
    potentialAbility: 130,
    developmentProfile: "steadyGrower",
    wonderkidTier: "qualityPro",
    form: 0,
    morale: 7,
    injured: false,
    injuryWeeksRemaining: 0,
    personalityTraits: [],
    personalityRevealed: [],
    playerTraits: [],
    playerTraitsRevealed: [],
    recentMatchRatings: [],
    seasonRatings: [],
    ...overrides,
  };
}

function staffWorkFixture(
  overrides: Partial<StaffScoutingWorkProduct> = {},
): StaffScoutingWorkProduct {
  return {
    id: "staff-work:employee-1:player-1:s1w2",
    playerId: "player-1",
    employeeId: "employee-1",
    employeeName: "Taylor Analyst",
    clientClubId: "club-client",
    createdWeek: 2,
    createdSeason: 1,
    status: "awaitingReview",
    qualityScore: 60,
    signals: [],
    limitation: "Staff lead only.",
    suggestedConviction: "investigate",
    ...overrides,
  };
}

function consultingFixture(
  overrides: Partial<ConsultingContract> = {},
): ConsultingContract {
  return {
    id: "consult-1",
    clubId: "club-client",
    type: "youthAudit",
    fee: 7_500,
    deadline: 4,
    deadlineSeason: 1,
    status: "active",
    deliverables: [
      { type: "reports", description: "Reports", required: 2, delivered: 1 },
      { type: "analysis", description: "Analysis", required: 1, delivered: 0 },
      { type: "presentation", description: "Presentation", required: 1, delivered: 0 },
    ],
    offeredWeek: 1,
    offeredSeason: 1,
    deliveredReportIds: [],
    ...overrides,
  };
}

function financesFixture(
  overrides: Partial<FinancialRecord> = {},
): FinancialRecord {
  return {
    staffWorkProducts: [],
    retainerContracts: [],
    consultingContracts: [],
    transactions: [],
    employees: [],
    reportListings: [],
    clientRelationships: [],
    office: {
      tier: "home",
      monthlyCost: 0,
      qualityBonus: 0,
      maxEmployees: 0,
    },
    ...overrides,
  } as FinancialRecord;
}

function gameStateFixture(
  overrides: Partial<GameState> = {},
): GameState {
  const player = playerFixture();
  return {
    seed: "staff-work-review-actions",
    currentWeek: 4,
    currentSeason: 1,
    fixtures: {},
    players: { [player.id]: player },
    reports: {},
    inbox: [],
    watchlist: [],
    scout: {
      id: "scout-1",
      fatigue: 20,
      reportsSubmitted: 5,
      careerPath: "independent",
    } as GameState["scout"],
    finances: financesFixture({
      staffWorkProducts: [staffWorkFixture()],
      consultingContracts: [consultingFixture()],
    }),
    ...overrides,
  } as GameState;
}

function createStoreHarness(initialState: GameState) {
  let store = { gameState: initialState } as unknown as GameStoreState;
  const get: GetState = () => store;
  const set: SetState = (partial) => {
    const update = typeof partial === "function" ? partial(store) : partial;
    store = { ...store, ...update };
  };
  return {
    get,
    set,
    read: () => store.gameState as GameState,
  };
}

describe("staff work review actions", () => {
  it("cannot send yesterday's unsigned lead after registration, including to another client", () => {
    const player = playerFixture({ clubId: "unsigned", contractClubId: undefined });
    const product = staffWorkFixture({ unsignedYouthId: "local-register", status: "keptPrivate" });
    const initial = gameStateFixture({ players: {}, unsignedYouth: { "local-register": {
      id: "local-register", player, placed: false, retired: false, country: "England", regionId: "local",
      visibility: 10, buzzLevel: 20, discoveredBy: [], venueAppearances: ["schoolMatch"], generatedSeason: 1,
    } }, finances: financesFixture({ staffWorkProducts: [product], consultingContracts: [consultingFixture()] }) });
    expect(staffDeliveryRestriction(initial, product)).toBeUndefined();
    const club = { id: "other-academy", reputation: 35 } as GameState["clubs"][string];
    const signed = processPlacementOutcome(new RNG("staff-lead-signed"), {
      id: "accepted-offer", unsignedYouthId: "local-register", targetClubId: club.id,
      scoutId: initial.scout.id, conviction: "recommend", clubResponse: "pending",
      qualityScore: 80, week: initial.currentWeek, season: initial.currentSeason,
    }, 1, initial.unsignedYouth["local-register"], club);
    expect(signed.success).toBe(true);
    const registered = { ...initial, players: { [player.id]: signed.newPlayer! },
      unsignedYouth: { "local-register": signed.updatedYouth } };
    const harness = createStoreHarness(registered);
    expect(staffDeliveryRestriction(registered, product)).toContain("unsigned status");
    createFinanceActions(harness.get, harness.set).approveStaffWorkProduct(product.id);
    expect(harness.read()).toBe(registered);
    expect(harness.read().finances!.consultingContracts[0].deliveredReportIds).toEqual([]);
    expect(getWeeklyStaffSignoffs(registered.finances!, registered.scout, { season: 1, week: 4 }).remaining).toBe(1);
    const legacy = staffWorkFixture();
    for (const updatedPlayer of [
      playerFixture({ clubId: "loanee", contractClubId: "club-client" }),
      playerFixture({ clubId: "club-client", contractClubId: "lender" }),
    ]) {
      const transferred = gameStateFixture({ players: { [player.id]: updatedPlayer } });
      const store = createStoreHarness(transferred);
      expect(staffDeliveryRestriction(transferred, legacy)).toContain("already with");
      createFinanceActions(store.get, store.set).approveStaffWorkProduct(legacy.id);
      expect(store.read()).toBe(transferred);
    }
  });

  it("retains a lead after its client brief closes and never sends it outside the employer’s authority", () => {
    const product = staffWorkFixture();
    const initial = gameStateFixture();
    for (const candidate of [
      { ...initial, finances: financesFixture({ staffWorkProducts: [product] }) },
      { ...initial, scout: { ...initial.scout, careerPath: "club" as const, currentClubId: "another-employer" } },
    ]) {
      const harness = createStoreHarness(candidate);
      const actions = createFinanceActions(harness.get, harness.set);
      actions.approveStaffWorkProduct(product.id);
      expect(harness.read()).toBe(candidate);
      actions.triageStaffWorkProduct(product.id, "keptPrivate");
      expect(harness.read().finances!.staffWorkProducts[0].status).toBe("keptPrivate");
      expect(harness.read().finances!.transactions).toEqual([]);
      expect(harness.read().scout.fatigue).toBe(initial.scout.fatigue);
    }
  });

  it("keeps private youth leads reversible and spends capacity only on explicit sign-off", () => {
    const player = playerFixture();
    const youthId = "unrelated-registry-key";
    const raw = gameStateFixture({
      currentWeek: 2, players: {},
      observations: {}, unsignedYouth: { [youthId]: {
        id: youthId, player, country: "England", regionId: "salford", retired: false, placed: false,
        visibility: 30, buzzLevel: 10, discoveredBy: [], venueAppearances: [], generatedSeason: 1,
      } },
    });
    const products = ["one", "two", "three"].map(id => staffWorkFixture({ id, unsignedYouthId: youthId }));
    products[2].signals = [{ id: "appearance", source: "competitionRecord", category: "performance",
      statement: "Six minutes as a substitute in the academy game.", confidence: "limited" }];
    const initial = { ...raw, finances: financesFixture({
      ...raw.finances!, staffWorkProducts: products,
    }) };
    const harness = createStoreHarness(initial);
    const actions = createFinanceActions(harness.get, harness.set);
    expect(knownScoutingIds(initial).has(player.id)).toBe(true);
    actions.triageStaffWorkProduct("one", "keptPrivate");
    actions.triageStaffWorkProduct("two", "passedPrivate");
    actions.triageStaffWorkProduct("two", "awaitingReview");
    actions.triageStaffWorkProduct("two", "keptPrivate");
    const privateState = harness.read();
    expect(privateState.observations).toEqual({});
    expect(privateState.scout.fatigue).toBe(initial.scout.fatigue);
    expect(privateState.unsignedYouth[youthId].discoveredBy).toEqual([]);
    expect(privateState.finances!.consultingContracts[0].deliveredReportIds).toEqual([]);
    expect(getWeeklyStaffSignoffs(privateState.finances!, privateState.scout, { season: 1, week: 2 })).toEqual({ capacity: 1, remaining: 1 });
    actions.approveStaffWorkProduct("one");
    actions.approveStaffWorkProduct("two");
    actions.triageStaffWorkProduct("one", "awaitingReview");
    expect(harness.read().finances!.staffWorkProducts.map(product => product.status)).toEqual(["delivered", "keptPrivate", "awaitingReview"]);
    expect(harness.read().finances!.consultingContracts[0].deliveredReportIds).toEqual(["one"]);
    expect(harness.read().reports).toEqual({});
    const grown = createStoreHarness({ ...initial, scout: { ...initial.scout, independentTier: 3 } });
    const grownActions = createFinanceActions(grown.get, grown.set);
    for (const product of products) grownActions.approveStaffWorkProduct(product.id);
    expect(getWeeklyStaffSignoffs(grown.read().finances!, grown.read().scout, { season: 1, week: 2 })).toEqual({ capacity: 2, remaining: 0 });
    expect(grown.read().finances!.staffWorkProducts.map(product => product.status)).toEqual(["delivered", "awaitingReview", "delivered"]);
  });

  it("uses signed-off quality for client delivery and preserves personal report metrics", () => {
    const harness = createStoreHarness(gameStateFixture());
    const actions = createFinanceActions(harness.get, harness.set);

    actions.approveStaffWorkProduct("staff-work:employee-1:player-1:s1w2");

    const state = harness.read();
    const stored = state.finances!.staffWorkProducts[0];
    const consulting = state.finances!.consultingContracts[0];

    expect(stored).toMatchObject({
      status: "approved",
      reviewPriority: "critical",
      reviewDebtPenalty: 12,
      signedOffQualityScore: 48,
      reviewerId: "scout-1",
      reviewedWeek: 4,
      reviewedSeason: 1,
    });
    expect(consulting.deliveredReportIds).toEqual([]);
    expect(state.scout.reportsSubmitted).toBe(5);
    expect(Object.keys(state.reports)).toHaveLength(0);
    expect(state.watchlist).toEqual(["player-1"]);
    expect(state.inbox.at(-1)?.body).toContain("48/100");
  });

  it("delivers an eligible lead exactly once even if approval is replayed", () => {
    const harness = createStoreHarness(gameStateFixture({
      currentWeek: 2,
      finances: financesFixture({
        staffWorkProducts: [staffWorkFixture({
          id: "staff-work:employee-1:player-1:s1w2-clean",
          createdWeek: 2,
          qualityScore: 70,
        })],
        consultingContracts: [consultingFixture({
          deadline: 5,
          deliveredReportIds: [],
        })],
      }),
    }));
    const actions = createFinanceActions(harness.get, harness.set);

    actions.approveStaffWorkProduct("staff-work:employee-1:player-1:s1w2-clean");
    actions.approveStaffWorkProduct("staff-work:employee-1:player-1:s1w2-clean");

    const state = harness.read();
    const stored = state.finances!.staffWorkProducts[0];
    const consulting = state.finances!.consultingContracts[0];

    expect(stored).toMatchObject({
      status: "delivered",
      signedOffQualityScore: 70,
      reviewDebtPenalty: 0,
    });
    expect(consulting.deliveredReportIds).toEqual(["staff-work:employee-1:player-1:s1w2-clean"]);
    expect(state.inbox.filter((message) => message.id === "staff-review-approved:staff-work:employee-1:player-1:s1w2-clean")).toHaveLength(1);
    expect(state.scout.reportsSubmitted).toBe(5);
  });
});
