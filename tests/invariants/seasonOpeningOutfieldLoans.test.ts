import { expect, it } from "vitest";
import type { GameState, Player } from "@/engine/core/types";
import { RNG } from "@/engine/rng";
import { recruitOpeningLoans } from "@/engine/freeAgents/openingLoans";
import { getEligibleMatchRoster } from "@/engine/match/eligibleRoster";
import { selectStartingXI } from "@/engine/core/gameLoop";
import { repairCompetitiveRosterGaps } from "@/engine/freeAgents/emergencyRestock";

// Funded, short-handed clubs appeared in the long-career soak. These fixtures
// fix the donor, cash and consent so each decision rule can be tested separately.
function world(outfieldCount = 9, vacancies = 1): GameState {
  const players: Record<string, Player> = {};
  for (const [clubId, count] of [["parent", 18], ["host", outfieldCount]] as const) {
    for (let i = 0; i < count; i++) {
      const id = `${clubId}-${i}`;
      players[id] = { id, clubId, contractClubId: clubId, age: 25, position: "CM",
        currentAbility: 100, potentialAbility: 100, contractExpiry: 5, wage: 500, morale: 5 } as Player;
    }
  }
  for (const id of ["host-keeper", "parent-keeper"]) {
    const clubId = id.startsWith("host") ? "host" : "parent";
    players[id] = { ...players[`${clubId}-0`], id, position: "GK", currentAbility: 150 };
  }
  for (let i = 0; i < vacancies; i++) {
    const id = `reserve-${i}`;
    players[id] = { ...players["parent-0"], id, position: "CB", currentAbility: 50,
      firstName: "Alex", lastName: String(i), marketValue: 10_000 };
  }
  return { retiredPlayers: {}, retiredPlayerIds: [], playerMovementHistory: [], seed: "opening-outfield", currentWeek: 1, currentSeason: 3, fixtures: {}, players, managerProfiles: {},
    clubs: Object.fromEntries(["parent", "host"].map(id => [id, {
      id, name: id, shortName: id, leagueId: "league", reputation: id === "parent" ? 50 : 30,
      scoutingPhilosophy: "marketSmart", youthAcademyRating: 10, managerId: `manager-${id}`,
      budget: 100_000, weeklyWageBudget: 100_000, academyPlayerIds: [],
      playerIds: Object.values(players).filter(p => p.clubId === id).map(p => p.id),
    }])), leagues: { league: { country: "England" } },
    freeAgentPool: { agents: [], totalSignedThisSeason: 0, totalReleasedThisSeason: 0, totalRetiredThisSeason: 0 },
    observations: {}, inbox: [],
  } as unknown as GameState;
}

function accepting(seed = "outfield-loans") {
  const rng = new RNG(seed);
  rng.chance = () => true;
  return rng;
}

function outfield(state: GameState, clubId: string) {
  return state.clubs[clubId].playerIds.filter(id => state.players[id].clubId === clubId
    && state.players[id].position !== "GK");
}

it("fills an opening outfield vacancy through a real loan agreement when no free agents exist", () => {
  const state = world();
  state.observations.known = { playerId: "reserve-0" } as never;
  const original = JSON.stringify(state);
  const result = recruitOpeningLoans(state, accepting());
  expect(result.activeLoans).toHaveLength(1);
  const deal = result.activeLoans![0];
  expect(deal).toMatchObject({ playerId: "reserve-0", parentClubId: "parent", loanClubId: "host", status: "active" });
  expect(outfield(result, "host")).toHaveLength(10);
  expect(result.players["reserve-0"]).toMatchObject({ clubId: "host", contractClubId: "parent", onLoan: true,
    wage: 500, contractExpiry: 5 });
  expect(result.clubs.host.budget).toBe(state.clubs.host.budget - deal.loanFee);
  expect(result.clubs.parent.budget).toBe(state.clubs.parent.budget + deal.loanFee);
  expect(result.clubs.host.financialObligations?.some(obligation =>
    obligation.playerId === "reserve-0" && obligation.weeklyAmount === Math.round(500 * deal.wageContribution / 100))).toBe(true);
  expect(result.inbox).toHaveLength(1);
  expect(result.freeAgentPool).toEqual(state.freeAgentPool);
  expect(Object.keys(result.players)).toEqual(Object.keys(state.players));
  expect(JSON.stringify(state)).toBe(original);
  expect(recruitOpeningLoans(result, accepting("covered"))).toBe(result);
});

it("fills two outfield vacancies while retaining the donor's first-team minimum", () => {
  const state = world(8, 2);
  const result = recruitOpeningLoans(state, accepting());
  expect(result.activeLoans).toHaveLength(2);
  expect(outfield(result, "host")).toHaveLength(10);
  expect(outfield(result, "parent")).toHaveLength(18);
  expect(result.clubs.parent.playerIds).toContain("parent-keeper");
});

it("can pursue both the missing goalkeeper and outfield place in the same opening", () => {
  const state = world();
  state.clubs.host.playerIds = state.clubs.host.playerIds.filter(id => id !== "host-keeper");
  delete state.players["host-keeper"];
  for (const [id, ability] of [["keeper-cover", 150], ["keeper-reserve", 40]] as const) {
    state.players[id] = { ...state.players["parent-keeper"], id, age: 24, currentAbility: ability,
      firstName: "Loan", lastName: "Keeper", marketValue: 10_000 };
    state.clubs.parent.playerIds.push(id);
  }
  const result = recruitOpeningLoans(state, accepting("both-vacancies"));
  expect(result.activeLoans).toHaveLength(2);
  expect(outfield(result, "host")).toHaveLength(10);
  expect(result.clubs.host.playerIds.filter(id => result.players[id].position === "GK")).toHaveLength(1);
  expect(result.clubs.parent.playerIds.filter(id => result.players[id].position === "GK")).toHaveLength(2);
});

it.each(["declined", "cash", "wages", "parent-cover", "injured", "contract", "route"])(
  "does not repair an outfield gap by bypassing %s constraints", reason => {
    const state = world();
    if (reason === "cash") state.clubs.host.budget = 0;
    if (reason === "wages") state.clubs.host.weeklyWageBudget = 5_000;
    if (reason === "parent-cover") {
      for (const id of ["parent-0", "parent-1"]) {
        state.clubs.parent.playerIds = state.clubs.parent.playerIds.filter(p => p !== id);
        delete state.players[id];
      }
    }
    if (reason === "injured") state.players["reserve-0"].injured = true;
    if (reason === "contract") state.players["reserve-0"].contractExpiry = 2;
    if (reason === "route") state.clubs.host.reputation = 99;
    const rng = accepting(reason);
    rng.chance = () => reason !== "declined";
    const before = JSON.stringify(state);
    expect(recruitOpeningLoans(state, rng)).toBe(state);
    expect(JSON.stringify(state)).toBe(before);
  },
);

it("settles a reserve only once when two depleted clubs compete", () => {
  const state = world();
  const ids = Array.from({ length: 9 }, (_, i) => `other-${i}`);
  state.clubs.other = { ...state.clubs.host, id: "other", playerIds: [...ids, "other-keeper"] };
  for (const id of [...ids, "other-keeper"]) state.players[id] = { ...state.players["host-0"], id,
    clubId: "other", contractClubId: "other", position: id === "other-keeper" ? "GK" : "CM" };
  const result = recruitOpeningLoans(state, accepting());
  expect(result.activeLoans).toHaveLength(1);
  expect(["host", "other"].filter(id => outfield(result, id).length === 10)).toHaveLength(1);
  expect(Object.values(result.clubs).filter(club => club.playerIds.includes("reserve-0"))).toHaveLength(1);
  expect(result.inbox).toHaveLength(0);
});

it("keeps optional goalkeeper cover from spending the last funds while outfield vacancies remain", () => {
  const state = world(9, 0);
  state.clubs.parent.budget = 0;
  state.clubs.host.weeklyWageBudget = 6_000;
  state.players.backup = { ...state.players["host-keeper"], id: "backup", clubId: "", contractClubId: "",
    currentAbility: 60, firstName: "Reserve", lastName: "Keeper" };
  state.freeAgentPool.agents = [{ playerId: "backup", status: "available", weeksInPool: 2,
    country: "england", releasedFrom: "former-club", releasedSeason: 2,
    discoverySource: null, discoveredByScout: false,
    maxWeeksInPool: 100, wageExpectation: 500, signingBonusExpectation: 100, npcInterest: [] }];
  const before = JSON.stringify(state);
  expect(recruitOpeningLoans(state, accepting())).toBe(state);
  expect(JSON.stringify(state)).toBe(before);
});

it("does not arrange an optional outfield loan for an already playable club", () => {
  const state = world(10, 1);
  expect(recruitOpeningLoans(state, accepting())).toBe(state);
});

it("keeps the donor's tenth fit outfielder at home", () => {
  const state = world(9, 1);
  for (let i = 0; i < 9; i++) state.players[`parent-${i}`].injured = true;
  expect(recruitOpeningLoans(state, accepting())).toBe(state);
});

it("reserves the weekly instalments of each accepted loan before approaching another player", () => {
  let completed = 0;
  for (const cash of [4_000, 6_000, 9_000, 15_000, 30_000]) {
    const state = world(8, 2);
    state.clubs.host.budget = cash;
    const result = recruitOpeningLoans(state, accepting());
    const fees = cash - result.clubs.host.budget;
    const promised = (result.clubs.host.financialObligations ?? []).reduce((n, o) => n + (o.amount ?? 0), 0);
    expect(fees + promised).toBeLessThanOrEqual(cash);
    completed += result.activeLoans?.length ?? 0;
  }
  expect(completed).toBeGreaterThan(1);
});

it("uses available academy outfield cover when a second keeper masks the missing playing place", () => {
  const state = world();
  const host = state.clubs.host;
  state.players.spare = { ...state.players["host-keeper"], id: "spare", currentAbility: 190, form: 5 };
  state.players.intake = { ...state.players["host-0"], id: "intake", age: 17, currentAbility: 38, form: 5 };
  host.playerIds.push("spare");
  host.academyPlayerIds = ["intake"];
  expect(recruitOpeningLoans(state, accepting())).toBe(state);
  expect(getEligibleMatchRoster(host, state.players).map(p => p.id)).toContain("intake");
  expect(selectStartingXI(host, state.players).filter(player => player.position !== "GK")).toHaveLength(10);
});

it("can decline, fund or leave uncovered a role-only outfield vacancy without manufacturing a permanent signing", () => {
  const state = world(9, 0);
  const host = state.clubs.host;
  const parent = state.clubs.parent;
  state.players.spare = { ...state.players["host-keeper"], id: "spare" };
  host.playerIds.push("spare");
  state.players["parent-spare"] = { ...state.players["parent-keeper"], id: "parent-spare" };
  parent.playerIds.push("parent-spare");
  expect(repairCompetitiveRosterGaps(state, accepting(), true)).toBe(state);
  const player = { ...state.players["host-0"], id: "agent", firstName: "Lee", lastName: "Young",
    clubId: "", contractClubId: undefined, currentAbility: 60 };
  state.players[player.id] = player;
  state.freeAgentPool.agents = [{ playerId: player.id, status: "available", weeksInPool: 2,
    releasedFrom: "former", releasedSeason: 2, country: "england", discoveredByScout: false, discoverySource: null,
    maxWeeksInPool: 100, wageExpectation: 600, signingBonusExpectation: 100, npcInterest: [] }];
  const declining = new RNG("no-deal");
  declining.chance = () => false;
  expect(repairCompetitiveRosterGaps(state, declining, true)).toBe(state);
  expect(repairCompetitiveRosterGaps(state, accepting())).toBe(state);
  host.weeklyWageBudget = 5_100;
  expect(repairCompetitiveRosterGaps(state, accepting(), true)).toBe(state);
  host.weeklyWageBudget = 20_000;
  const funded = repairCompetitiveRosterGaps(state, accepting(), true);
  expect(outfield(funded, host.id)).toHaveLength(10);
  expect(funded.players.agent.contractClubId).toBe(host.id);
  expect(funded.clubs.host.budget).toBe(host.budget - 100);
  expect(funded.inbox).toEqual([]);
  state.freeAgentPool.agents[0].discoveredByScout = true;
  expect(repairCompetitiveRosterGaps(state, declining, true).inbox).toEqual([]);
  const knownSigning = repairCompetitiveRosterGaps(state, accepting(), true);
  expect(knownSigning.inbox).toEqual([expect.objectContaining({
    week: state.currentWeek, season: state.currentSeason, title: "Lee Young Signs with host",
    relatedEntityType: "player", relatedId: "agent",
  })]);
  expect(repairCompetitiveRosterGaps(knownSigning, accepting(), true).inbox).toEqual(knownSigning.inbox);
});
