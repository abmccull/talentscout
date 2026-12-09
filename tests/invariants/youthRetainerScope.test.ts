import { describe, expect, it } from "vitest";
import type {
  Club,
  Contact,
  GameState,
  NewGameConfig,
  Observation,
  Player,
  ReportListing,
  RetainerContract,
  ScoutReport,
} from "@/engine/core/types";
import { initializeFinances } from "@/engine/finance/expenses";
import {
  acceptRetainer,
  closeRetainerPeriod,
  generateRetainerOffers,
  recordRetainerDelivery,
} from "@/engine/finance/retainers";
import {
  buildYouthRetainerBrief,
  ensureYouthRetainerBrief,
  isValidYouthRetainerBrief,
  normalizeYouthRetainerContracts,
} from "@/engine/finance/retainerBriefs";
import { CLIENT_PITCH_COST, CLIENT_PITCH_FATIGUE, pitchToClub, selectShowcaseReport } from "@/engine/finance/clientRelationships";
import { createFinanceActions } from "@/stores/actions/financeActions";
import type { GameStoreState, SetState } from "@/stores/actions/types";
import { RNG } from "@/engine/rng";
import { createScout } from "@/engine/scout/creation";
import { deliverRetainerReport, eligibleRetainerOfferReports, eligibleRetainerReports } from "@/engine/finance/authoredRetainerDelivery";
import { getReportMarketAudience } from "@/engine/reports/reportAudience";
import { fieldworkReports } from "@/engine/finance/clientFieldwork";

const CONFIG: NewGameConfig = {
  scoutFirstName: "Youth",
  scoutLastName: "Retainer",
  scoutAge: 30,
  specialization: "youth",
  difficulty: "normal",
  worldSeed: "youth-retainer-scope",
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

const player = {
  id: "player-youth-cm",
  position: "CM",
  age: 17,
} as Player;

function club(
  id: string,
  scoutingPhilosophy: Club["scoutingPhilosophy"],
): Club {
  return {
    id,
    name: `Club ${id}`,
    reputation: 60,
    scoutingPhilosophy,
    playerIds: [player.id],
  } as Club;
}

function independentScout() {
  return {
    ...createScout(CONFIG, new RNG("youth-retainer-scout")),
    careerPath: "independent" as const,
    independentTier: 3 as const,
    reputation: 100,
  };
}

function contract(overrides: Partial<RetainerContract> = {}): RetainerContract {
  return {
    id: "retainer-youth",
    clubId: "academy",
    tier: 2,
    monthlyFee: 2_000,
    requiredReportsPerMonth: 3,
    reportsDeliveredThisMonth: 0,
    status: "active",
    deliveredReportIds: [],
    ...overrides,
  };
}

function authoredState(): GameState {
  const scout = independentScout();
  const person = { ...player, clubId: "origin", contractClubId: "origin" };
  const brief = { ...buildYouthRetainerBrief(club("academy", "academyFirst"), {}, 1), targetPositions: [person.position] };
  const current = contract({ requiredReportsPerMonth: 1, nextSettlementSeason: 1, nextSettlementWeek: 4, brief });
  const note = { id: "watch", playerId: person.id, scoutId: scout.id, week: 1, season: 1, watchSourceId: "fixture:one" } as Observation;
  const report = { id: "report", playerId: person.id, scoutId: scout.id, submittedWeek: 2, submittedSeason: 1,
    recommendedAction: "monitor", evidenceObservationIds: [note.id], qualityScore: 70 } as ScoutReport;
  return {
    scout, finances: { ...initializeFinances(scout, "independent", "normal"), retainerContracts: [
      current, { ...current, id: "other-retainer", nextSettlementWeek: 8 },
    ] }, currentWeek: 2, currentSeason: 1, clubs: { academy: club("academy", "academyFirst") },
    players: { [person.id]: person }, unsignedYouth: {}, reports: { report }, observations: { watch: note },
  } as unknown as GameState;
}

describe("authored report delivery under a named retainer", () => {
  it("credits only the chosen contract and pays the monthly fee once at settlement", () => {
    const initial = authoredState();
    let store = { gameState: initial } as GameStoreState;
    const set: SetState = patch => { store = { ...store, ...(typeof patch === "function" ? patch(store) : patch) }; };
    const actions = createFinanceActions(() => store, set);
    expect(eligibleRetainerReports(initial, "retainer-youth").map(r => r.id)).toEqual(["report"]);
    actions.deliverRetainerReport("retainer-youth", "report");
    const sent = store.gameState!;
    expect(sent.reports.report.retainerDelivery).toEqual({ clubId: "academy", contractId: "retainer-youth", season: 1, week: 2 });
    expect(sent.finances!.retainerContracts.map(c => c.reportsDeliveredThisMonth)).toEqual([1, 0]);
    expect(sent.finances!.retainerContracts[1]).toBe(initial.finances!.retainerContracts[1]);
    expect(sent.finances!.balance).toBe(initial.finances!.balance);
    expect(sent.finances!.transactions).toEqual(initial.finances!.transactions);
    expect(sent.finances!.clientRelationships[0]).toMatchObject({ totalReportsDelivered: 1, totalRevenue: 0 });
    expect(getReportMarketAudience(sent, sent.reports.report, "other", true).restriction).toBeTruthy();
    actions.deliverRetainerReport("other-retainer", "report");
    expect(store.gameState).toBe(sent);
    const due = closeRetainerPeriod(sent.finances!, 4, 1);
    expect(due.events).toMatchObject([{ contractId: "retainer-youth", amount: 2000, outcome: "paid" }]);
    expect(due.finances.balance).toBe(initial.finances!.balance + 2000);
    expect(due.finances.clientRelationships[0]).toMatchObject({ totalReportsDelivered: 1, totalRevenue: 2000 });
    expect(closeRetainerPeriod(due.finances, 4, 1).finances).toBe(due.finances);
  });

  it("requires fresh retained evidence on revisions and preserves that decision across reload and contract turnover", () => {
    const delivered = deliverRetainerReport(authoredState(), "retainer-youth", "report");
    const loaded = JSON.parse(JSON.stringify(delivered)) as GameState;
    const revision = { ...loaded.reports.report, id: "revised", creditedClientClubId: undefined, retainerDelivery: undefined,
      supersedesReportId: "report", evidenceObservationIds: ["second-note"] };
    const next = { ...loaded, reports: { ...loaded.reports, revised: revision },
      finances: { ...loaded.finances!, retainerContracts: [loaded.finances!.retainerContracts[1]] },
      observations: { ...loaded.observations, "second-note": { ...loaded.observations.watch, id: "second-note" } } };
    expect(deliverRetainerReport(next, "other-retainer", "revised")).toBe(next);
    next.observations["second-note"] = { ...next.observations["second-note"], watchSourceId: "fixture:two" };
    expect(eligibleRetainerReports(next, "other-retainer").map(r => r.id)).toEqual(["revised"]);
  });

  it("recovers a missed period through an authored report without paying before settlement", () => {
    const initial = authoredState();
    const [first] = initial.finances!.retainerContracts;
    const missed = closeRetainerPeriod({ ...initial.finances!, retainerContracts: [first] }, 4, 1);
    expect(missed.events).toMatchObject([{ outcome: "missed", amount: 0 }]);
    const recovery = { ...initial, currentWeek: 8, finances: missed.finances };
    const sent = deliverRetainerReport(recovery, first.id, "report");
    expect(sent.reports.report.retainerDelivery).toMatchObject({ contractId: first.id, week: 8 });
    expect(sent.finances!.retainerContracts[0]).toMatchObject({ status: "suspended", reportsDeliveredThisMonth: 1 });
    expect(sent.finances!.balance).toBe(initial.finances!.balance);
    expect(deliverRetainerReport(sent, first.id, "report")).toBe(sent);
    const closed = closeRetainerPeriod(sent.finances!, 8, 1);
    expect(closed.events).toMatchObject([{ outcome: "paid", amount: first.monthlyFee }]);
    expect(closed.finances.retainerContracts[0]).toMatchObject({ status: "active", reportsDeliveredThisMonth: 0 });
    expect(closed.finances.balance).toBe(initial.finances!.balance + first.monthlyFee);
    expect(closeRetainerPeriod(closed.finances, 8, 1).finances).toBe(closed.finances);
    const overdue = { ...recovery, currentWeek: 9 };
    expect(deliverRetainerReport(overdue, first.id, "report")).toBe(overdue);
  });

  it("previews named evidence for a live pending offer without accepting it or paying fees", () => {
    const initial = authoredState();
    const offered = { ...initial.finances!.retainerContracts[0], offeredSeason: 1, offeredWeek: 2,
      nextSettlementWeek: undefined, nextSettlementSeason: undefined, offerExpiresSeason: 1, offerExpiresWeek: 5 };
    const state = { ...initial, finances: { ...initial.finances!, retainerContracts: [], pendingRetainerOffers: [offered] } };
    expect(eligibleRetainerOfferReports(state, offered).map(report => report.id)).toEqual(["report"]);
    expect(eligibleRetainerOfferReports(state, { id: "unissued" })).toEqual([]);
    expect(eligibleRetainerOfferReports({ ...state, currentWeek: 5 }, offered)).toEqual([]);
    expect(eligibleRetainerReports(state, offered.id)).toEqual([]);
    expect(deliverRetainerReport(state, offered.id, "report")).toBe(state);
    expect(state.finances.balance).toBe(initial.finances!.balance);
  });

  it("validates retained note, dossier, player ownership, rights, scout and contract before any write", () => {
    const base = authoredState();
    const amend = (patch: Partial<ScoutReport>) => ({ ...base, reports: { report: { ...base.reports.report, ...patch } } });
    const note = (patch: Partial<Observation>) => ({ ...base, observations: { watch: { ...base.observations.watch, ...patch } } });
    const person = (patch: Partial<Player>) => ({ ...base, players: { [player.id]: { ...base.players[player.id], ...patch } } });
    const listing = { reportId: "report", isExclusive: true, status: "sold", buyerClubId: "another" } as const;
    const current = base.finances!.retainerContracts[0];
    const excluded = [
      amend({ intendedClubId: "another" }), amend({ briefId: "unknown" }), amend({ scoutId: "another" }),
      amend({ recommendedAction: "pass" }),
      amend({ recommendedAction: "monitor", decisionReceipt: { action: "pass" } as ScoutReport["decisionReceipt"] }),
      amend({ qualityScore: 15 }), amend({ submittedWeek: 4 }),
      amend({ evidenceObservationIds: ["absent"] }), note({ playerId: "another" }), note({ scoutId: "another" }),
      note({ week: 3 }), person({ age: 24 }), person({ position: "GK" }), person({ clubId: "academy" }),
      person({ contractClubId: "academy" }), { ...base, scout: { ...base.scout, careerPath: "club" as const } },
      { ...base, reports: { ...base.reports, revision: { ...base.reports.report, id: "revision", supersedesReportId: "report" } } },
      { ...base, finances: { ...base.finances!, retainerContracts: [{ ...current, status: "cancelled" as const }] } },
      { ...base, finances: { ...base.finances!, retainerContracts: [{ ...current, startWeek: 4, startSeason: 1 }] } },
      { ...base, finances: { ...base.finances!, retainerContracts: [{ ...current, brief: { ...current.brief!, country: "spain" } }] } },
      { ...base, finances: { ...base.finances!, reportListings: [listing as ReportListing] } },
    ];
    for (const state of excluded) {
      expect(deliverRetainerReport(state, "retainer-youth", "report")).toBe(state);
    }
  });

  it("reserves work for its commission and prevents a second fee on a retainer delivery", () => {
    const base = authoredState();
    const commission = { id: "job", kind: "grassroots", clubId: "academy", playerId: player.id,
      fee: 150, opened: { season: 1, week: 1 }, due: { season: 1, week: 4 }, status: "active" } as const;
    const reserved = { ...base, finances: { ...base.finances!, clientFieldwork: [commission] } };
    expect(deliverRetainerReport(reserved, "retainer-youth", "report")).toBe(reserved);
    const sent = deliverRetainerReport(base, "retainer-youth", "report");
    const commissioned = { ...sent, finances: { ...sent.finances!, clientFieldwork: [commission] } };
    expect(fieldworkReports(commissioned, commission)).toEqual([]);
  });
});

describe("Youth Early Access retainer scope", () => {
  it("rejects ineligible pitches without charging, and limits the tier and expiry of a genuine referral", () => {
    const scout = { ...independentScout(), independentTier: 2 as const };
    const finances = initializeFinances(scout, "independent", "normal");
    const target = { ...club("target", "academyFirst"), reputation: 99 };
    const context = { date: { week: 45, season: 1 }, seasonLength: 46, contacts: {}, players: {} };
    const rng = new RNG("referral");
    rng.chance = () => true;
    expect(pitchToClub(rng, scout, finances, target, "referral", context).finances).toBe(finances);
    expect(pitchToClub(rng, { ...scout, careerPath: "club" }, finances, target, "coldCall", context).finances).toBe(finances);
    const blacklisted = { ...finances, blacklistedClubs: [target.id] };
    expect(pitchToClub(rng, scout, blacklisted, target, "coldCall", context).finances).toBe(blacklisted);
    const referral = { ...context, contacts: { source: { organization: target.name, type: "sportingDirector", relationship: 50 } as Contact } };
    const offer = pitchToClub(rng, scout, finances, target, "referral", referral);
    expect(offer.offeredContract).toMatchObject({ tier: 2, offerExpiresWeek: 2, offerExpiresSeason: 2 });
    expect(offer.finances.balance).toBe(finances.balance - CLIENT_PITCH_COST);
    expect(offer.finances.pendingRetainerOffers).toEqual([offer.offeredContract]);
    expect(pitchToClub(rng, scout, offer.finances, club("other", "marketSmart"), "coldCall", context).finances).toBe(offer.finances);
  });

  it("persists a failed pitch and enforces weekly and per-club limits across a season boundary", () => {
    const scout = independentScout();
    const finances = initializeFinances(scout, "independent", "normal");
    const date = { week: 45, season: 1 };
    const context = { date, seasonLength: 46, players: {}, contacts: {} };
    const rng = new RNG("declined-pitch");
    rng.chance = () => false;
    const one = club("one", "academyFirst");
    const two = club("two", "marketSmart");
    const three = club("three", "globalRecruiter");
    const first = pitchToClub(rng, scout, finances, one, "coldCall", context);
    expect(first.success).toBe(false);
    const loaded = JSON.parse(JSON.stringify(first.finances)) as typeof finances;
    expect(pitchToClub(rng, scout, loaded, one, "showcase", context).finances).toBe(loaded);
    const second = pitchToClub(rng, scout, loaded, two, "coldCall", context).finances;
    expect(second.balance).toBe(finances.balance - 2 * CLIENT_PITCH_COST);
    expect(pitchToClub(rng, scout, second, three, "coldCall", context).finances).toBe(second);
    const nextSeason = { ...context, date: { season: 2, week: 4 } };
    expect(pitchToClub(rng, scout, second, one, "coldCall", nextSeason).finances).toBe(second);
    const eligible = pitchToClub(rng, scout, second, one, "coldCall", { ...nextSeason, date: { season: 2, week: 5 } });
    expect(eligible.finances.balance).toBe(second.balance - CLIENT_PITCH_COST);
    expect(eligible.finances.clientPitchHistory).toHaveLength(1);
  });

  it("charges fatigue and logs the paid outreach exactly once through the real finance action", () => {
    const scout = independentScout();
    const finances = initializeFinances(scout, "independent", "normal");
    const target = club("one", "academyFirst");
    let store = { gameState: { scout, finances, clubs: { one: target }, fixtures: {}, players: {}, contacts: {},
      runManifest: { rootSeed: "pitch-store" }, currentWeek: 1, currentSeason: 1 } } as unknown as GameStoreState;
    const set: SetState = partial => { store = { ...store, ...(typeof partial === "function" ? partial(store) : partial) }; };
    const actions = createFinanceActions(() => store, set);
    actions.pitchToClient(target.id, "referral");
    expect(store.gameState?.finances).toBe(finances);
    const report = { id: "showcase-evidence", playerId: player.id, scoutId: scout.id, qualityScore: 65,
      submittedSeason: 1, submittedWeek: 1 } as ScoutReport;
    const privatePass = { ...report, recommendedAction: "inviteForTrial", decisionReceipt: { action: "pass" } } as ScoutReport;
    for (const ineligible of [undefined, privatePass, { ...report, qualityScore: 64 }, { ...report, scoutId: "other" },
      { ...report, submittedWeek: 2 }, { ...report, intendedClubId: "another-academy" },
      { ...report, staffVacancySource: { callId: "call", workProductId: "staff-work" } }]) {
      store = { ...store, gameState: { ...store.gameState!, reports: ineligible ? { [report.id]: ineligible } : {} } };
      const before = store.gameState;
      actions.pitchToClient(target.id, "showcase");
      expect(store.gameState).toBe(before);
    }
    store = { ...store, gameState: { ...store.gameState!, reports: { [report.id]: { ...report, recommendedAction: "pass" } } } };
    const ready = store.gameState!;
    const legacy = { ...report, estimatedValue: 1_500, qualityScore: 73, intendedClubId: target.id,
      creditedClientClubId: target.id, evidenceAssessment: { recommendation: "pass" } } as ScoutReport;
    const legacyState = { ...ready, reports: { [legacy.id]: legacy } };
    expect(selectShowcaseReport(legacyState, target.id)?.id).toBe(legacy.id);
    store = { ...store, gameState: { ...ready, scout: { ...scout, fatigue: 100 } } };
    const exhausted = store.gameState;
    actions.pitchToClient(target.id, "showcase");
    expect(store.gameState).toBe(exhausted);
    store = { ...store, gameState: ready };
    actions.pitchToClient(target.id, "showcase");
    expect(store.gameState?.finances?.clientPitchHistory?.at(-1)).toMatchObject({ evidenceId: report.id });
    expect(store.gameState?.scout.fatigue).toBe(scout.fatigue + CLIENT_PITCH_FATIGUE);
    expect(store.gameState?.finances?.transactions.at(-1)).toMatchObject({ category: "operatingCost", amount: -CLIENT_PITCH_COST, counterpartyId: target.id });
    const paid = store.gameState;
    actions.pitchToClient(target.id, "coldCall");
    expect(store.gameState).toBe(paid);
  });

  it("builds academy-only briefs regardless of club philosophy", () => {
    for (const philosophy of [
      "academyFirst",
      "winNow",
      "marketSmart",
      "globalRecruiter",
    ] as const) {
      const brief = buildYouthRetainerBrief(club(philosophy, philosophy), { [player.id]: player }, 2);
      expect(brief).toMatchObject({
        focus: "academy",
        ageRange: [15, 20],
        targetPositions: expect.any(Array),
      });
      expect(brief.targetPositions).toHaveLength(1);
    }
  });

  it("keeps generated and pitched offers academy-scoped with a mandatory brief", () => {
    const scout = independentScout();
    const finances = initializeFinances(scout, "independent", "normal");
    const clubs = {
      academy: club("academy", "academyFirst"),
      global: club("global", "globalRecruiter"),
      market: club("market", "marketSmart"),
    };
    const players = { [player.id]: player };
    const generated = generateRetainerOffers(
      new RNG("youth-retainer-offers"),
      scout,
      finances,
      clubs,
      1,
      1,
      38,
      players,
    );
    expect(generated.length).toBeGreaterThan(0);
    expect(generated.every((offer) => offer.brief?.focus === "academy")).toBe(true);

    const alwaysSuccessfulRng = {
      chance: () => true,
      nextInt: (minimum: number) => minimum,
    } as unknown as RNG;
    const pitched = pitchToClub(
      alwaysSuccessfulRng,
      scout,
      finances,
      clubs.global,
      "coldCall",
      { date: { week: 1, season: 1 }, seasonLength: 38, players, contacts: {} },
    );
    expect(pitched.offeredContract?.brief).toMatchObject({
      focus: "academy",
      ageRange: [15, 20],
    });
  });

  it("treats academy briefs missing required fields as invalid instead of throwing", () => {
    expect(
      isValidYouthRetainerBrief({
        focus: "academy",
      } as never),
    ).toBe(false);
    expect(
      isValidYouthRetainerBrief({
        focus: "academy",
        targetPositions: ["ST"],
      } as never),
    ).toBe(false);

    const academy = club("academy", "academyFirst");
    const repaired = ensureYouthRetainerBrief(
      contract({
        brief: { focus: "academy" } as never,
      }),
      academy,
      { [player.id]: player },
    );
    expect(isValidYouthRetainerBrief(repaired.brief)).toBe(true);
  });

  it("repairs legacy offers with club context and rejects invalid direct acceptance", () => {
    const scout = independentScout();
    const finances = initializeFinances(scout, "independent", "normal");
    const academy = club("academy", "globalRecruiter");
    const legacy = contract();

    expect(acceptRetainer(finances, legacy, scout, 38)).toBeNull();

    const repaired = ensureYouthRetainerBrief(legacy, academy, { [player.id]: player });
    expect(acceptRetainer(finances, repaired, scout, 38)).not.toBeNull();

    const migrated = normalizeYouthRetainerContracts(
      { ...finances, pendingRetainerOffers: [legacy] },
      { academy },
      { [player.id]: player },
    );
    expect(migrated.pendingRetainerOffers[0].brief?.focus).toBe("academy");
  });

  it("fails closed for missing or out-of-scope briefs and credits one matching report", () => {
    const scout = independentScout();
    const finances = initializeFinances(scout, "independent", "normal");
    const academy = club("academy", "academyFirst");
    const report = { id: "report-youth", qualityScore: 90 };
    const invalidContracts = [
      contract(),
      contract({
        id: "retainer-first-team",
        brief: {
          focus: "firstTeam",
          targetPositions: ["CM"],
          ageRange: [18, 27],
          minimumReportQuality: 50,
          description: "First-team work is outside this build.",
        },
      }),
    ];

    for (const invalid of invalidContracts) {
      const result = recordRetainerDelivery(
        { ...finances, retainerContracts: [invalid] },
        invalid.clubId,
        report,
        player,
      );
      expect(result.retainerContracts[0].reportsDeliveredThisMonth).toBe(0);
    }

    const valid = ensureYouthRetainerBrief(contract(), academy, { [player.id]: player });
    const matchingPlayer = {
      ...player,
      position: valid.brief!.targetPositions[0],
    };
    const delivered = recordRetainerDelivery(
      { ...finances, retainerContracts: [valid] },
      valid.clubId,
      report,
      matchingPlayer,
    );
    expect(delivered.retainerContracts[0].reportsDeliveredThisMonth).toBe(1);
    expect(delivered.retainerContracts[0].deliveredReportIds).toEqual([report.id]);
  });
});
