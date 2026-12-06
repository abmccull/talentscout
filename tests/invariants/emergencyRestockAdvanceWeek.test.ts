import { describe, expect, it, vi } from "vitest";
import { advanceWeek, processWeeklyTick } from "@/engine/core/gameLoop";
import { repairCompetitiveRosterGaps } from "@/engine/freeAgents/emergencyRestock";
import { NPC_ACCEPTANCE_CHANCE } from "@/engine/freeAgents/pool";
import { getSeasonLength } from "@/engine/core/gameDate";
import { createRNG } from "@/engine/rng";
import {
  COMPETITIVE_REGISTERED_FLOOR,
  countRegisteredAtClub,
  countRegisteredKeepers,
} from "@/engine/match/eligibleRoster";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

vi.mock("@/lib/db", () => ({
  AUTOSAVE_SLOT: 0,
  migrateSaveState: (state: unknown) => state,
  db: {
    mods: { toArray: async () => [] },
    leaderboard: { put: async () => undefined, clear: async () => undefined },
  },
}));

describe("emergency restock through advanceWeek", () => {
  it.each([false, true])("delivers only completed scouting news through a career week (rollover=%s)", async rollover => {
    const { useGameStore } = await import("@/stores/gameStore");
    await useGameStore.getState().startNewGame({
      scoutFirstName: "Scout", scoutLastName: "News", scoutAge: 28,
      specialization: "youth", difficulty: "normal", worldSeed: "committed-registration-news",
      selectedCountries: ["england"], startingCountry: "england", nationality: "English",
      skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
      originId: "academy-apprentice", flawId: "fragile-network", doctrineIds: ["evidence-first"],
    });
    const state = structuredClone(useGameStore.getState().gameState!);
    if (rollover) state.currentWeek = getSeasonLength(state.fixtures, state.currentSeason);
    const club = Object.values(state.clubs)[0];
    const template = state.players[club.playerIds[0]];
    const academy = { ...template, id: "known-graduate", firstName: "Alex", lastName: "Walker",
      age: rollover ? 17 : 18, clubId: club.id, contractClubId: club.id, contractExpiry: state.currentSeason + 4 };
    state.players[academy.id] = academy;
    club.academyPlayerIds = [...(club.academyPlayerIds ?? []), academy.id];
    state.watchlist = [academy.id];
    const player = { ...template, id: "known-free-agent", firstName: "Lee", lastName: "Young",
      clubId: "", contractClubId: undefined, wage: 0, contractExpiry: 0 };
    state.players[player.id] = player;
    state.freeAgentPool.agents = [{
      playerId: player.id, country: "england", releasedFrom: "old", releasedSeason: 1,
      weeksInPool: 0, maxWeeksInPool: 100, wageExpectation: 500, signingBonusExpectation: 100,
      discoverySource: "contactTip", discoveredByScout: true, status: "available",
      npcInterest: [{ clubId: club.id, offerWeek: state.currentWeek, accepted: false }],
    }];
    club.weeklyWageBudget = 10_000_000;
    club.budget = 10_000_000;
    const rng = createRNG("committed-registration-news");
    const ordinaryChance = rng.chance.bind(rng);
    rng.chance = probability => probability === NPC_ACCEPTANCE_CHANCE || ordinaryChance(probability);
    const tick = processWeeklyTick(state, rng);
    expect(tick.endOfSeasonTriggered).toBe(rollover);
    const offer = tick.freeAgentNPCSignings?.find(candidate => candidate.playerId === player.id);
    expect(offer?.clubId).toBe(club.id);
    expect(tick.newMessages.some(message => message.title === `Lee Young Signs with ${club.name}`)).toBe(false);
    const accepted = advanceWeek(state, tick);
    expect(accepted.clubs[club.id].playerIds).toContain(academy.id);
    expect(accepted.inbox.filter(message => message.id.startsWith("academy-senior:") && message.relatedId === academy.id))
      .toEqual([expect.objectContaining({ week: accepted.currentWeek, season: accepted.currentSeason })]);
    expect(accepted.players[player.id].clubId).toBe(club.id);
    expect(accepted.inbox.filter(message => message.relatedId === player.id && message.title.includes("Signs with")))
      .toEqual([expect.objectContaining({ week: state.currentWeek, season: state.currentSeason,
        title: `Lee Young Signs with ${club.name}` })]);
    const refused = advanceWeek(state, { ...tick, freeAgentNPCSignings: [{ ...offer!, signingBonus: 1_000_000_000 }] });
    expect(refused.players[player.id].clubId).toBe("");
    expect(refused.inbox.filter(message => message.title === `Lee Young Signs with ${club.name}`)).toEqual([]);
  }, 120_000);

  it("restocks a funded club that lost every registered keeper", async () => {
    const { useGameStore } = await import("@/stores/gameStore");
    await useGameStore.getState().startNewGame({
      scoutFirstName: "Emg",
      scoutLastName: "Keeper",
      scoutAge: 28,
      specialization: "youth",
      difficulty: "normal",
      worldSeed: "emergency-advance-keeper",
      selectedCountries: ["england"],
      startingCountry: "england",
      nationality: "English",
      skillAllocations: {
        technicalEye: 2,
        psychologicalRead: 2,
        playerJudgment: 2,
        potentialAssessment: 2,
      },
      originId: "academy-apprentice",
      flawId: "fragile-network",
      doctrineIds: ["evidence-first"],
    });

    const generated = useGameStore.getState().gameState!;
    const clubId = Object.keys(generated.clubs)[0]!;
    const club = generated.clubs[clubId]!;
    const players = { ...generated.players };
    for (const player of Object.values(players)) {
      if (player.clubId === clubId && player.position === "GK") {
        players[player.id] = {
          ...player,
          clubId: "",
          contractClubId: undefined,
          contractExpiry: 0,
        };
      }
    }
    const state = {
      ...generated,
      players,
      clubs: {
        ...generated.clubs,
        [clubId]: {
          ...club,
          budget: Math.max(club.budget, 500_000),
          weeklyWageBudget: Math.max(club.weeklyWageBudget ?? 0, 50_000),
          playerIds: club.playerIds.filter((id) => players[id]?.clubId === clubId),
          academyPlayerIds: (club.academyPlayerIds ?? [])
            .filter((id) => players[id]?.clubId === clubId),
        },
      },
      freeAgentPool: {
        agents: [],
        lastRefreshSeason: generated.currentSeason,
        totalReleasedThisSeason: 0,
        totalSignedThisSeason: 0,
        totalRetiredThisSeason: 0,
      },
      currentWeek: Math.min(generated.currentWeek, 20),
    };
    expect(countRegisteredKeepers(state.clubs[clubId]!, state.players)).toBe(0);

    const tick = processWeeklyTick(state, createRNG(`${state.seed}:emergency-advance-keeper`));
    expect(tick.freeAgentNPCSignings?.some((signing) =>
      signing.clubId === clubId && signing.relaxWeeklyWageCap)).toBe(true);
    expect(tick.emergencySpawnedPlayers?.some((player) => player.position === "GK")).toBe(true);

    const next = advanceWeek(state, tick);
    expect(countRegisteredKeepers(next.clubs[clubId]!, next.players)).toBeGreaterThanOrEqual(1);
  }, 120_000);

  it("post-advance repair fills residual XI/GK gaps after lifecycle apply", async () => {
    const { useGameStore } = await import("@/stores/gameStore");
    await useGameStore.getState().startNewGame({
      scoutFirstName: "Emg",
      scoutLastName: "Repair",
      scoutAge: 28,
      specialization: "youth",
      difficulty: "normal",
      worldSeed: "emergency-post-advance-repair",
      selectedCountries: ["england"],
      startingCountry: "england",
      nationality: "English",
      skillAllocations: {
        technicalEye: 2,
        psychologicalRead: 2,
        playerJudgment: 2,
        potentialAssessment: 2,
      },
      originId: "academy-apprentice",
      flawId: "fragile-network",
      doctrineIds: ["evidence-first"],
    });

    const generated = useGameStore.getState().gameState!;
    const clubId = Object.keys(generated.clubs)[0]!;
    const club = generated.clubs[clubId]!;
    const players = { ...generated.players };
    for (const player of Object.values(players)) {
      if (player.clubId === clubId && player.position === "GK") {
        players[player.id] = {
          ...player,
          clubId: "",
          contractClubId: undefined,
          contractExpiry: 0,
        };
      }
    }
    const broken = {
      ...generated,
      players,
      clubs: {
        ...generated.clubs,
        [clubId]: {
          ...club,
          budget: Math.max(club.budget, 500_000),
          weeklyWageBudget: Math.max(club.weeklyWageBudget ?? 0, 50_000),
          playerIds: club.playerIds.filter((id) => players[id]?.clubId === clubId),
          academyPlayerIds: (club.academyPlayerIds ?? [])
            .filter((id) => players[id]?.clubId === clubId),
        },
      },
      freeAgentPool: {
        agents: [],
        lastRefreshSeason: generated.currentSeason,
        totalReleasedThisSeason: 0,
        totalSignedThisSeason: 0,
        totalRetiredThisSeason: 0,
      },
    };
    expect(countRegisteredKeepers(broken.clubs[clubId]!, broken.players)).toBe(0);
    const repaired = repairCompetitiveRosterGaps(broken, createRNG("post-advance-repair"));
    expect(countRegisteredKeepers(repaired.clubs[clubId]!, repaired.players))
      .toBeGreaterThanOrEqual(1);
    expect(countRegisteredAtClub(repaired.clubs[clubId]!, repaired.players))
      .toBeGreaterThanOrEqual(COMPETITIVE_REGISTERED_FLOOR);
  }, 120_000);

  it("restocks a funded thin club up to the competitive registered floor", async () => {
    const { useGameStore } = await import("@/stores/gameStore");
    await useGameStore.getState().startNewGame({
      scoutFirstName: "Emg",
      scoutLastName: "Depth",
      scoutAge: 28,
      specialization: "youth",
      difficulty: "normal",
      worldSeed: "emergency-advance-depth",
      selectedCountries: ["england"],
      startingCountry: "england",
      nationality: "English",
      skillAllocations: {
        technicalEye: 2,
        psychologicalRead: 2,
        playerJudgment: 2,
        potentialAssessment: 2,
      },
      originId: "academy-apprentice",
      flawId: "fragile-network",
      doctrineIds: ["evidence-first"],
    });

    const generated = useGameStore.getState().gameState!;
    const clubId = Object.keys(generated.clubs).find((id) => {
      const entry = generated.clubs[id]!;
      return countRegisteredAtClub(entry, generated.players) >= COMPETITIVE_REGISTERED_FLOOR;
    })!;
    const club = generated.clubs[clubId]!;
    const keepers = Object.values(generated.players)
      .filter((player) => player.clubId === clubId && player.position === "GK");
    const keepIds = new Set(keepers.slice(0, 1).map((player) => player.id));
    const outfield = Object.values(generated.players)
      .filter((player) => player.clubId === clubId && player.position !== "GK")
      .slice(0, 6)
      .map((player) => player.id);
    const retained = new Set([...keepIds, ...outfield]);
    const players = { ...generated.players };
    for (const player of Object.values(players)) {
      if (player.clubId === clubId && !retained.has(player.id)) {
        players[player.id] = {
          ...player,
          clubId: "",
          contractClubId: undefined,
          contractExpiry: 0,
        };
      }
    }
    const state = {
      ...generated,
      players,
      clubs: {
        ...generated.clubs,
        [clubId]: {
          ...club,
          budget: Math.max(club.budget, 500_000),
          weeklyWageBudget: Math.max(club.weeklyWageBudget ?? 0, 50_000),
          playerIds: club.playerIds.filter((id) => retained.has(id)),
          academyPlayerIds: (club.academyPlayerIds ?? []).filter((id) => retained.has(id)),
        },
      },
      freeAgentPool: {
        agents: [],
        lastRefreshSeason: generated.currentSeason,
        totalReleasedThisSeason: 0,
        totalSignedThisSeason: 0,
        totalRetiredThisSeason: 0,
      },
      currentWeek: Math.min(generated.currentWeek, 20),
    };
    expect(countRegisteredAtClub(state.clubs[clubId]!, state.players)).toBeLessThan(
      COMPETITIVE_REGISTERED_FLOOR,
    );

    const tick = processWeeklyTick(state, createRNG(`${state.seed}:emergency-advance-depth`));
    const next = advanceWeek(state, tick);
    expect(countRegisteredAtClub(next.clubs[clubId]!, next.players))
      .toBeGreaterThanOrEqual(COMPETITIVE_REGISTERED_FLOOR);
    expect(countRegisteredKeepers(next.clubs[clubId]!, next.players)).toBeGreaterThanOrEqual(1);
  }, 120_000);
});
