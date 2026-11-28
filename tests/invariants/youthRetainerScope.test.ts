import { describe, expect, it } from "vitest";
import type {
  Club,
  Contact,
  NewGameConfig,
  Player,
  RetainerContract,
} from "@/engine/core/types";
import { initializeFinances } from "@/engine/finance/expenses";
import {
  acceptRetainer,
  generateRetainerOffers,
  recordRetainerDelivery,
} from "@/engine/finance/retainers";
import {
  buildYouthRetainerBrief,
  ensureYouthRetainerBrief,
  isValidYouthRetainerBrief,
  normalizeYouthRetainerContracts,
} from "@/engine/finance/retainerBriefs";
import { CLIENT_PITCH_COST, CLIENT_PITCH_FATIGUE, pitchToClub } from "@/engine/finance/clientRelationships";
import { createFinanceActions } from "@/stores/actions/financeActions";
import type { GameStoreState, SetState } from "@/stores/actions/types";
import { RNG } from "@/engine/rng";
import { createScout } from "@/engine/scout/creation";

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
    const referral = { ...context, contacts: { source: { organization: target.name } as Contact } };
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
    actions.pitchToClient(target.id, "showcase");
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
