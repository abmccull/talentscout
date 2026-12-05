import { describe, expect, it } from "vitest";
import type { GameState } from "@/engine/core/types";
import { buildStandings, continentalChampions, continentalTable } from "@/engine/core/standings";
import { getAttendableFixture } from "@/engine/world/fixtures";
import { clubForOfficialFixture, continentalVisitRestriction, openContinentalCompetitions } from "@/engine/world/continentalCompetition";
import { quoteAgencyPlacement, recordAgencyClauseEvidence, registerAgencyPlacement } from "@/engine/finance/agencyPlacementAgreements";
import { settleAgencyPlacementWeek } from "@/engine/finance/agencyPlacementMilestones";
import { selectPlayerPortfolio } from "@/engine/youth/playerPortfolio";

function career() {
  const countries = ["england", "germany", "brazil"];
  const clubs = countries.map(country => ({ id: country, name: country, leagueId: country, reputation: 70,
    budget: 1_000_000, scoutingBudget: 300_000, scoutingPhilosophy: "globalRecruiter",
    playerIds: Array.from({ length: 27 }, (_, i) => country + i) }));
  const players = clubs.flatMap(club => club.playerIds.map((id, i) => ({ id, clubId: club.id, position: i < 3 ? "GK" : "CM",
    firstName: "Scout", lastName: id, currentAbility: 110 - i })));
  return { seed: "cup", currentSeason: 2, currentWeek: 5, scout: { careerPath: "independent" },
    clubs: Object.fromEntries(clubs.map(club => [club.id, club])), players: Object.fromEntries(players.map(p => [p.id, p])),
    leagues: Object.fromEntries(countries.map(country => [country, { id: country, country, tier: 1, clubIds: [country, country + "2"] }])),
    fixtures: {}, matchRatings: {}, inbox: [], playerMovementHistory: [],
    finances: { balance: 250, careerPath: "independent", transactions: [], placementFeeRecords: [], clientRelationships: [],
      placementFeeRevenue: 0, sellOnRevenue: 0, bonusRevenue: 0, starterBonus: { firstPlacementBonusUsed: true } },
    worldHistory: { seasons: [{ season: 1, leagues: countries.map(country => ({
      leagueId: country, country, tier: 1, clubCount: 2, playedFixtures: 2 })),
      clubs: countries.map(country => ({ clubId: country, leagueId: country, standing: { position: 1, played: 2 } })) }] },
  } as unknown as GameState;
}

describe("the continental club squad and its agency clause", () => {
  it("requires completed tables from the same continent and the real registration week", () => {
    const s = career();
    expect(openContinentalCompetitions({ ...s, currentWeek: 6 }).continentalCompetitions).toBeUndefined();
    expect(openContinentalCompetitions({ ...s, worldHistory: undefined }).continentalCompetitions).toBeUndefined();
    s.worldHistory!.seasons[0].leagues[1].playedFixtures = 1;
    expect(openContinentalCompetitions(s)).toBe(s);
    s.worldHistory!.seasons[0].leagues[1].playedFixtures = 2;
    const filed = openContinentalCompetitions(s);
    expect(openContinentalCompetitions(filed)).toBe(filed);
    const [cup] = filed.continentalCompetitions!;
    expect(Object.keys(cup.squads).sort()).toEqual(["england", "germany"]);
    expect(cup.squads.england).toHaveLength(23);
    expect(cup.fixtureIds).toHaveLength(2);
    const first = filed.fixtures[cup.fixtureIds[0]];
    expect(getAttendableFixture({ ...filed, currentWeek: first.week }, first.id)).toEqual(first);
    const local = { ...filed, scout: { ...filed.scout, homeCountry: first.continentalHostCountry } };
    expect(continentalVisitRestriction(local, first, 5)).toContain("Wednesday");
    expect(continentalVisitRestriction(local, first, 2)).toBeUndefined();
    expect(continentalVisitRestriction({ ...local, scout: { ...local.scout, homeCountry: "brazil" } }, first, 2)).toContain("host country");
    const moved = { ...filed.clubs.england, playerIds: [...filed.clubs.england.playerIds.slice(1), "new-signing"] };
    const roster = clubForOfficialFixture(moved, first, filed.continentalCompetitions);
    expect(roster.playerIds).not.toContain("england0");
    expect(roster.playerIds).not.toContain("new-signing");
    const fixtures = { ...filed.fixtures, [first.id]: { ...first, played: true, homeGoals: 3, awayGoals: 1 } };
    expect(continentalTable(cup, fixtures)[0]).toMatchObject({ clubId: first.homeClubId, points: 3, played: 1 });
    expect(buildStandings("england", fixtures, filed.clubs, 2).england.played).toBe(0);
    expect(continentalChampions(cup, fixtures)).toEqual([]);
    const second = fixtures[cup.fixtureIds[1]];
    expect(continentalChampions(cup, { ...fixtures, [second.id]: { ...second, played: true } })).toEqual([]);
    const final = { ...fixtures, [second.id]: { ...second, played: true, homeGoals: 3, awayGoals: 1 } };
    expect(continentalChampions(cup, final).sort()).toEqual(["england", "germany"]);
    const omittedId = "england26";
    filed.finances!.placementFeeRecords = [{ id: "placement-fee", playerId: omittedId, clubId: "england", season: 1, week: 3,
      transferFee: 0, earnedFee: 300, hasSellOnClause: false, sellOnPercentage: 0 }];
    const row = selectPlayerPortfolio({ ...filed, currentWeek: 8, fixtures: final }).find(p => p.playerId === omittedId);
    expect(row?.recent.map(r => r.outcome)).toEqual(["unregistered", "unregistered"]);
  });

  it.each(["firstTeam", "academy"] as const)("pays a %s placement once for a dated squad list after signing, with the club funding the receipt", pathway => {
    const base = { ...career(), currentWeek: 2 };
    const request = { sourceId: "w2-recommendation", playerId: "england3", clubId: "england", pathway };
    if (pathway === "academy") {
      base.clubs.england.academyPlayerIds = [request.playerId];
      base.clubs.england.playerIds = base.clubs.england.playerIds.filter(id => id !== request.playerId);
    }
    const quote = quoteAgencyPlacement(base, request).find(q => q.choice === "upside")!;
    const term = quote.clauses.find(c => c.kind === "continentalSquad")!;
    expect(term.amount).toBeGreaterThan(0);
    base.playerMovementHistory = [{ id: "signed", type: pathway === "academy" ? "youthSigning" : "permanentTransfer", playerId: request.playerId,
      fromClubId: "previous", toClubId: "england", season: 2, week: 3 }];
    const signed = registerAgencyPlacement({ ...base, currentWeek: 3 }, quote, { movementId: "signed" });
    const signedDeal = signed.finances!.agencyPlacementAgreements![0];
    const filed = openContinentalCompetitions({ ...signed, currentWeek: 5 });
    expect(recordAgencyClauseEvidence(filed, signedDeal.id, term.id, { date: {season: 2, week: 5}, sourceId: "rumour" })).toBe(filed);
    const tick = { fixturesPlayed: [], endOfSeasonTriggered: false };
    const paid = settleAgencyPlacementWeek(filed, { ...filed, currentWeek: 6 }, tick);
    const receipt = paid.finances!.agencyPlacementAgreements![0].clauses.find(c => c.id === term.id)!;
    expect(receipt).toMatchObject({ status: "paid", earnedDate: { season: 2, week: 5 }, paidAmount: term.amount });
    expect(paid.finances!.balance - filed.finances!.balance).toBe(term.amount);
    expect(filed.clubs.england.budget - paid.clubs.england.budget).toBe(term.amount);
    expect(settleAgencyPlacementWeek(filed, paid, tick).finances!.transactions).toEqual(paid.finances!.transactions);
    const late = { ...filed, finances: { ...filed.finances!, agencyPlacementAgreements: [{ ...signedDeal, signed: { season: 2, week: 5 } }] } };
    expect(settleAgencyPlacementWeek(late, late, tick).finances!.balance).toBe(filed.finances!.balance);
  });
});
