import { describe, expect, it } from "vitest";
import type { Contact, GameState, LoanDeal, PlayerMovementEvent, Scout, ScoutReport } from "@/engine/core/types";
import { initializeFinances } from "@/engine/finance";
import { selectOpportunityDrivenTransfers } from "@/engine/core/gameLoop";
import { createRNG } from "@/engine/rng";
import { deriveRecruitmentOpportunities } from "@/engine/recruitment";
import { seniorIntroductionRecipients, seniorIntroductionQuotes, sendSeniorIntroduction } from "@/engine/reports/seniorIntroductions";
import { getLifecycleWorld, resolvePlayerMovements, withLifecycleWorld, type PlayerMovementIntent } from "@/engine/world/playerLifecycle";
import { knownScoutingIds } from "@/lib/playerResolution";
import { settleSuccessfulFinds } from "@/engine/scout/successfulFinds";
import type { SimulatedFixture } from "@/engine/core/weekly/types";
import { processWeeklyTransferAccountability } from "@/stores/actions/weeklyTransferAccountability";
import { buildAbstractCompetitionHarness, minimalGameState } from "./abstractCompetitionHarness";

const buyer = "abstract-b", seller = "abstract-a", playerId = seller + "-8";
const report: ScoutReport = { id: "senior-report", scoutId: "owner", playerId, submittedSeason: 3, submittedWeek: 2,
  attributeAssessments: [], strengths: [], weaknesses: [], conviction: "recommend", summary: "Provides width.",
  estimatedValue: 65_000, qualityScore: 75 };
function makeState(): GameState {
  const world = buildAbstractCompetitionHarness();
  const scout = { id: "owner", careerPath: "independent", careerTier: 2, reputation: 45 } as Scout;
  const finances = initializeFinances(scout, "independent", "normal");
  finances.clientRelationships.push({ clubId: buyer, status: "active", satisfaction: 80, tenureWeeks: 1,
    totalReportsDelivered: 1, totalRevenue: 500, preferences: [], lastInteractionSeason: 3, lastInteractionWeek: 2 });
  const clubs = { ...world.clubs, [buyer]: { ...world.clubs[buyer], budget: 20_000_000, scoutingBudget: 90_000, weeklyWageBudget: 1_000_000 } };
  return minimalGameState({ ...world, clubs, currentSeason: 3, currentWeek: 3, scout, finances, reports: { [report.id]: report },
    contacts: {}, fixtures: {}, observations: {}, reportDeliveries: {}, scoutingCases: {}, inbox: [], transferRecords: [],
    playerMovementHistory: [], freeAgentPool: { agents: [], lastRefreshSeason: 3, totalReleasedThisSeason: 0,
      totalSignedThisSeason: 0, totalRetiredThisSeason: 0 }, seed: "senior-introduction" });
}
function send(state: GameState, choice: "guaranteed" | "upside" = "upside"): GameState {
  const recipient = seniorIntroductionRecipients(state, playerId).find(item => item.club.id === buyer);
  expect(recipient, "a genuine receiving club").toBeDefined();
  const quote = seniorIntroductionQuotes(state, recipient!).find(item => item.choice === choice)!;
  expect(quote).toBeDefined();
  return sendSeniorIntroduction(state, playerId, buyer, choice, quote.id);
}
function apply(state: GameState, intent: PlayerMovementIntent) {
  const result = resolvePlayerMovements(getLifecycleWorld(state), [intent], state.currentWeek, state.currentSeason, 38);
  expect(result.rejected).toEqual([]);
  return withLifecycleWorld(state, result.state);
}
function settle(before: GameState, after: GameState) {
  const move = after.playerMovementHistory.at(-1);
  const transfers = move?.type === "permanentTransfer" ? [{ playerId, fromClubId: move.fromClubId!, toClubId: move.toClubId!,
    fee: move.fee!, season: move.season, week: move.week }] : [];
  return processWeeklyTransferAccountability({ beforeTick: before, state: after, transfers });
}

describe("independent first-team introductions", () => {
  it("rechecks club-wide refusals and an individual contact's access on the saved quote", () => {
    const state = makeState();
    const club = state.clubs[buyer];
    const contact = { id: "director", name: "Morgan Jones", type: "sportingDirector", relationship: 35, organization: club.id } as Contact;
    const local = { ...state, contacts: { director: contact }, finances: { ...state.finances!, clientRelationships: [] } };
    const recipient = seniorIntroductionRecipients(local, playerId).find(row => row.club.id === buyer)!;
    expect(recipient.reason).toContain(contact.name);
    const quote = seniorIntroductionQuotes(local, recipient)[0];
    const expires = { season: local.currentSeason, week: local.currentWeek + 1 };
    for (const unavailable of [{ ...contact, dormant: true }, { ...contact, accessSuspendedUntil: expires },
      { ...contact, relationship: 0 }, { ...contact, type: "journalist" as const }]) {
      const blocked = { ...local, contacts: { director: unavailable } };
      expect(sendSeniorIntroduction(blocked, playerId, buyer, quote.choice, quote.id)).toBe(blocked);
    }
    const reinstated = { ...local, contacts: { director: { ...contact,
      accessSuspendedUntil: { season: local.currentSeason, week: local.currentWeek } } } };
    expect(sendSeniorIntroduction(reinstated, playerId, buyer, quote.choice, quote.id)).not.toBe(reinstated);
    const blacklist = { ...state, contacts: { director: contact }, finances: { ...state.finances!, blacklistedClubs: [buyer] } };
    expect(seniorIntroductionQuotes(blacklist, recipient)).toEqual([]);
    expect(sendSeniorIntroduction(blacklist, playerId, buyer, quote.choice, quote.id)).toBe(blacklist);
  });

  it("lets a buying club act or pass on the report through the transfer market independently of the agency fee choice", () => {
    const state = makeState();
    const reserve = { ...state.players[playerId], id: "senior-reserve" };
    state.players[reserve.id] = reserve;
    state.clubs[seller] = { ...state.clubs[seller], playerIds: [...state.clubs[seller].playerIds, reserve.id] };
    const guarantee = send(state, "guaranteed"), upside = send(state, "upside");
    const decisions = new Set<boolean>();
    for (let i = 0; i < 60 && decisions.size < 2; i++) {
      const seed = "senior-club-decision-" + i;
      const proposals = selectOpportunityDrivenTransfers(guarantee, createRNG(seed));
      expect(selectOpportunityDrivenTransfers(upside, createRNG(seed))).toEqual(proposals);
      if (proposals.length) expect(proposals[0]).toMatchObject({ playerId, fromClubId: seller, toClubId: buyer });
      decisions.add(proposals.length > 0);
    }
    expect(decisions.size).toBe(2);
  });

  it("records the actual authored delivery before any payment and routes it into ordinary recruitment", () => {
    const state = makeState();
    const sent = send(state);
    const intro = Object.values(sent.seniorIntroductions!)[0];
    expect(intro.quoted.valuationBasis).toEqual({ sourceId: report.id, kind: "reportEstimate", value: 65_000,
      season: 3, week: 2, guaranteeIncrease: 100 });
    expect(sent.players[playerId].clubId).toBe(seller);
    expect(sent.finances!.balance).toBe(state.finances!.balance);
    expect(intro).toMatchObject({ clubId: buyer, playerId, source: { kind: "report", id: report.id }, status: "open" });
    expect(deriveRecruitmentOpportunities(sent)).toMatchObject([{ deliveryId: intro.id, reportId: report.id, targetClubId: buyer, outcome: "delivered" }]);
    expect(sendSeniorIntroduction(sent, playerId, buyer, "guaranteed", intro.quoted.id)).toBe(sent);
    const intent = { type: "permanentTransfer" as const, playerId, fromClubId: seller, toClubId: buyer, fee: 900_000, wage: 950, contractLength: 3 };
    const after = apply(sent, intent);
    const paid = settle(sent, after);
    expect(paid.seniorIntroductions![intro.id]).toMatchObject({ status: "registered", movementId: after.playerMovementHistory[0].id });
    expect(paid.finances!.agencyPlacementAgreements).toHaveLength(1);
    expect(paid.finances!.placementFeeRevenue - sent.finances!.placementFeeRevenue).toBe(intro.quoted.clauses[0].amount);
    expect(paid.finances!.balance - sent.finances!.balance).toBe(intro.quoted.clauses[0].amount
      + paid.finances!.bonusRevenue - sent.finances!.bonusRevenue);
    expect(paid.finances!.placementFeeRecords).toHaveLength(0);
    expect(deriveRecruitmentOpportunities(paid)[0]).toMatchObject({ outcome: "signed", destinationClubId: buyer });
    expect(settle(sent, JSON.parse(JSON.stringify(paid))).finances!.balance).toBe(paid.finances!.balance);
  });

  it("gives free discovery a normal archive route and independent club decision, then pays for an actual no-seller signing", () => {
    const state = apply(makeState(), { type: "release", playerId, fromClubId: seller });
    state.reports = {};
    const agent = state.freeAgentPool.agents.find(item => item.playerId === playerId);
    if (agent) throw new Error("This release must start outside the refreshed pool");
    state.freeAgentPool.agents.push({ playerId, country: "Testland", releasedFrom: seller, releasedSeason: 3, weeksInPool: 1,
      maxWeeksInPool: 20, wageExpectation: 100, signingBonusExpectation: 250, discoveredByScout: true,
      discoverySource: "contactTip", npcInterest: [], status: "available" });
    expect(knownScoutingIds(state).has(playerId)).toBe(true);
    const hidden = { ...state, freeAgentPool: { ...state.freeAgentPool, agents: [{ ...state.freeAgentPool.agents[0], discoveredByScout: false }] } };
    expect(knownScoutingIds(hidden).has(playerId)).toBe(false);
    expect(seniorIntroductionRecipients(hidden, playerId)).toEqual([]);
    const base = send(state, "guaranteed"), alternative = send(state, "upside");
    expect(base.freeAgentPool).toEqual(alternative.freeAgentPool);
    expect(base.freeAgentPool.agents[0].npcInterest).toMatchObject([{ clubId: buyer, accepted: false }]);
    expect(base.players[playerId].clubId).toBe("");
    const after = apply(base, { type: "freeAgentSigning", playerId, toClubId: buyer, signingBonus: 250, wage: 100, contractLength: 3 });
    expect(after.playerMovementHistory.at(-1)?.fee).toBe(250);
    const result = settle(base, after);
    expect(result.finances!.agencyPlacementAgreements).toHaveLength(1);
    expect(result.finances!.agencyPlacementAgreements![0].choice).toBe("guaranteed");
    expect(result.reports).toEqual({});
  });

  it("confirms an observation-only free-agent referral on a later official appearance", () => {
    const initial = makeState(),
      seen = "owner-at-ground";
    const sheet = (week: number, host: string): SimulatedFixture => {
      const id = "fixture-s3-w" + week;
      return {
        id,
        season: 3,
        week,
        leagueId: "league-abstract",
        homeClubId: host,
        awayClubId: "abstract-c",
        played: true,
        attendance: 300,
        weather: "clear",
        homeGoals: 0,
        awayGoals: 0,
        playerRatings: {
          [playerId]: {
            fixtureId: id,
            playerId,
            fixtureSide: "home",
            rating: 7.1,
            minutesPlayed: 63,
            eventCount: 1,
            source: "simulated",
            stats: {},
          },
        },
      };
    };
    const firstMatch = sheet(2, seller);
    const sighting = {
      id: seen,
      playerId,
      scoutId: initial.scout.id,
      context: "liveMatch" as const,
      season: 3,
      week: 2,
      matchId: firstMatch.id,
      attributeReadings: [],
      flaggedMoments: [],
      notes: [],
      regionalContext: {
        countryId: "spain",
        accessTier: "remote" as const,
        accessScore: 0,
        confidenceBonus: 0,
        explanation: "Scouted in Spain.",
      },
    };
    const state = apply(
      {
        ...initial,
        reports: {},
        discoveryRecords: [],
        fixtures: { [firstMatch.id]: firstMatch },
        observations: { [seen]: sighting },
        matchRatings: { [firstMatch.id]: firstMatch.playerRatings! },
      },
      { type: "release", playerId, fromClubId: seller },
    );
    state.freeAgentPool.agents.push({
      playerId,
      country: "England",
      releasedFrom: seller,
      releasedSeason: 3,
      weeksInPool: 1,
      maxWeeksInPool: 20,
      wageExpectation: 100,
      signingBonusExpectation: 250,
      discoveredByScout: true,
      discoverySource: "contactTip",
      npcInterest: [],
      status: "available",
    });
    const introduced = send(state);
    expect(Object.values(introduced.seniorIntroductions!)[0].source).toEqual({ kind: "observation", id: seen });
    const signed = settle(
      introduced,
      apply(introduced, {
        type: "freeAgentSigning",
        playerId,
        toClubId: buyer,
        signingBonus: 250,
        wage: 100,
        contractLength: 3,
      }),
    );
    const at = { ...signed, currentWeek: 4 };
    const play = (s: GameState) => settleSuccessfulFinds(s, s, [sheet(4, buyer)]);
    expect(play(at).scout.verifiedFinds?.[playerId]).toMatchObject({
      sourceId: seen,
      observationId: seen,
      country: "spain",
      clubId: buyer,
    });
    const noRegion = play({ ...at, observations: { [seen]: { ...sighting, regionalContext: undefined } } });
    expect(noRegion.scout.verifiedFinds?.[playerId]).toBeDefined();
    expect(noRegion.scout.verifiedFinds?.[playerId].country).toBeUndefined();
    const original = Object.values(at.seniorIntroductions!)[0];
    const withReport = {
      ...at,
      seniorIntroductions: { [original.id]: { ...original, source: { kind: "report" as const, id: report.id } } },
      reports: { [report.id]: { ...report, evidenceObservationIds: [seen] } },
    };
    expect(play(withReport).scout.verifiedFinds?.[playerId]).toMatchObject({ sourceId: report.id, observationId: seen });
    expect(
      play({ ...withReport, reports: { [report.id]: { ...report, evidenceObservationIds: ["another-sighting"] } } }).scout
        .verifiedFinds?.[playerId],
    ).toBeUndefined();
    const unrelated = { ...sighting, id: "other" };
    for (const invalid of [
      { ...sighting, scoutId: "other" },
      { ...sighting, week: 4 },
      { ...sighting, playerId: "teammate" },
      { ...sighting, context: "videoAnalysis" as const },
    ]) {
      expect(
        play({ ...at, observations: { [seen]: invalid, other: unrelated } }).scout.verifiedFinds?.[playerId],
      ).toBeUndefined();
    }
  });

  it("honours an actual loan purchase with the correct outstanding option, regardless of tick transfer list", () => {
    const state = makeState();
    const deal = { id: "signed-loan", playerId, parentClubId: seller, loanClubId: buyer, startWeek: 1, startSeason: 3,
      endWeek: 5, endSeason: 3, loanFee: 500, wageContribution: 20, buyOptionFee: 150_000,
      recallClause: true, status: "active" } satisfies LoanDeal;
    const onLoan = apply(state, { type: "loanStart", playerId, deal });
    const sent = send(onLoan);
    const due = { ...sent, currentWeek: 5 };
    const after = apply(due, { type: "loanEnd", playerId, dealId: deal.id, resolution: "buyOption" });
    const result = settle(due, after);
    expect(after.playerMovementHistory.at(-1)?.type).toBe("loanBuyOption");
    expect(Object.values(sent.seniorIntroductions!)[0]).toMatchObject({ pathway: "loanPurchase", loanDealId: deal.id, ownerClubId: seller });
    expect(result.finances!.agencyPlacementAgreements![0].movementId).toBe(after.playerMovementHistory.at(-1)!.id);
    const returned = settle(due, apply(due, { type: "loanEnd", playerId, dealId: deal.id, resolution: "return" }));
    expect(returned.finances!.agencyPlacementAgreements ?? []).toEqual([]);
    expect(Object.values(returned.seniorIntroductions!)[0].status).toBe("closed");
  });

  it("rejects a restricted, pre-delivered, stale, unsigned-youth or employed introduction", () => {
    const state = makeState();
    const recipient = seniorIntroductionRecipients(state, playerId)[0], quote = seniorIntroductionQuotes(state, recipient)[0];
    expect(sendSeniorIntroduction(state, playerId, "unrelated-club", quote.choice, quote.id)).toBe(state);
    for (const candidate of [
      { ...state, scout: { ...state.scout, careerPath: "club" as const } },
      { ...state, players: { ...state.players, [playerId]: { ...state.players[playerId], age: 17 } } },
      { ...state, reports: { [report.id]: { ...report, intendedClubId: seller } } },
      { ...state, reports: { [report.id]: { ...report, recommendedAction: "pass" as const } } },
      { ...state, reportDeliveries: { earlier: { id: "earlier", channel: "marketplaceSale" as const, status: "delivered" as const,
        reportId: report.id, clubId: buyer, caseId: "original", deliveredSeason: 3, deliveredWeek: 2 } } },
    ]) expect(sendSeniorIntroduction(candidate, playerId, buyer, quote.choice, quote.id)).toBe(candidate);
    const nextWeek = { ...state, currentWeek: 4 };
    expect(sendSeniorIntroduction(nextWeek, playerId, buyer, quote.choice, quote.id)).toBe(nextWeek);
  });

  it("reconciles a later post-tick move once and rejects expired or pre-existing registrations", () => {
    const state = send(makeState());
    const actual: PlayerMovementEvent = { id: "post-tick", type: "permanentTransfer", fromClubId: seller, toClubId: buyer,
      fee: 1_000_000, season: 3, week: 4, playerId };
    const delayed = { ...state, currentWeek: 5, playerMovementHistory: [actual] };
    const paid = settle(delayed, delayed);
    expect(paid.finances!.agencyPlacementAgreements).toHaveLength(1);
    expect(settle(paid, paid).finances!.balance).toBe(paid.finances!.balance);
    const intro = Object.values(state.seniorIntroductions!)[0];
    const expired = { ...state, currentSeason: 4, playerMovementHistory: [{ ...actual, season: 4 }] };
    expect(Object.values(settle(state, expired).seniorIntroductions!)[0].status).toBe("expired");
    const stale = { ...state, seniorIntroductions: { [intro.id]: { ...intro, priorMovementIds: [actual.id] } } };
    expect(settle(stale, { ...delayed, seniorIntroductions: stale.seniorIntroductions }).finances!.agencyPlacementAgreements ?? []).toEqual([]);
  });
});
