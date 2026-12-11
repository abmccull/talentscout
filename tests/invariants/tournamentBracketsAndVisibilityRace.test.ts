import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { useGameStore } from "@/stores/gameStore";
import {
  advanceTournamentBrackets,
  createTournamentBracket,
} from "@/engine/youth/tournamentBrackets";
import {
  advanceProspectMarketExposureWeekly,
  executeCounterPitchClub,
  executeFastTrackFamilyPitch,
  getFirstMoverReputationMultiplier,
  getMarketExposureTier,
  getProspectClubPitchBoost,
  getProspectExposureScore,
  isProspectExclusivityActive,
} from "@/engine/scout/visibilityRace";
import type { GameState, Observation } from "@/engine/core/types";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

async function makeCareer(seed = "wave3-bracket-race-seed"): Promise<GameState> {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Maya",
    scoutLastName: "Cole",
    scoutAge: 29,
    specialization: "youth",
    worldSeed: seed,
    selectedCountries: ["england"],
    startingCountry: "england",
    difficulty: "normal",
    openingMode: "desk",
    skillAllocations: {
      technicalEye: 2,
      psychologicalRead: 2,
      playerJudgment: 2,
      potentialAssessment: 2,
    },
  });
  return useGameStore.getState().gameState!;
}

describe("Wave 3: Multi-Round Showcase Tournaments & Visibility Race Counterplay", () => {
  it("runs a real 8-team multi-round bracket (Group -> QF -> SF -> Final) with Golden Boot and rising exposure", async () => {
    const base = await makeCareer("wave3-bracket-sim");
    const targetTournament = Object.values(base.youthTournaments)[0];
    expect(targetTournament).toBeDefined();

    // Mark discovered and step week by week from startWeek to endWeek
    let state: GameState = {
      ...base,
      youthTournaments: {
        ...base.youthTournaments,
        [targetTournament.id]: { ...targetTournament, discovered: true },
      },
    };

    const initBracket = createTournamentBracket(state.youthTournaments[targetTournament.id], state);
    expect(initBracket.teams).toHaveLength(8);
    expect(initBracket.teams.some((t) => t.playerIds.length > 0)).toBe(true);

    for (let week = targetTournament.startWeek; week <= targetTournament.endWeek; week++) {
      state = { ...state, currentWeek: week };
      const tick = advanceTournamentBrackets(state);
      state = {
        ...state,
        youthTournaments: tick.youthTournaments,
        unsignedYouth: tick.unsignedYouth,
        prospectMarketExposure: tick.prospectMarketExposure,
        inbox: tick.inbox,
      };
    }

    const finished = state.youthTournaments[targetTournament.id].bracket!;
    expect(finished).toBeDefined();
    expect(finished.currentRound).toBe("completed");
    expect(finished.championTeamId).toBeDefined();
    expect(finished.championTeamName).toBeDefined();
    expect(finished.matches.some((m) => m.round === "group")).toBe(true);
    expect(finished.matches.some((m) => m.round === "quarterfinal")).toBe(true);
    expect(finished.matches.some((m) => m.round === "semifinal")).toBe(true);
    expect(finished.matches.some((m) => m.round === "final")).toBe(true);
    expect(finished.goldenBoot.length).toBeGreaterThan(0);
    expect(finished.mvpPlayerId).toBeDefined();
    expect(finished.attendingRivalIds.length).toBeGreaterThanOrEqual(1);

    // Standout player got real market exposure & inbox bulletin generated
    expect(state.prospectMarketExposure?.[finished.mvpPlayerId!]).toBeGreaterThan(22);
    expect(
      state.inbox.some((m) => m.id === `tournament-final:${targetTournament.id}:s${state.currentSeason}`),
    ).toBe(true);
  });

  it("computes First-Mover standing multipliers across exposure tiers and drifts exposure weekly", async () => {
    expect(getMarketExposureTier(15)).toBe("hidden");
    expect(getFirstMoverReputationMultiplier(15).successMultiplier).toBe(1.45);
    expect(getMarketExposureTier(35)).toBe("whispered");
    expect(getFirstMoverReputationMultiplier(35).successMultiplier).toBe(1.2);
    expect(getMarketExposureTier(60)).toBe("trackedByRivals");
    expect(getFirstMoverReputationMultiplier(60).successMultiplier).toBe(1.0);
    expect(getMarketExposureTier(85)).toBe("publicBuzz");
    expect(getFirstMoverReputationMultiplier(85).successMultiplier).toBe(0.85);

    const base = await makeCareer("wave3-drift-seed");
    const youth = Object.values(base.unsignedYouth).find((u) => !u.placed && !u.retired)!;
    const rival = Object.values(base.rivalScouts)[0]!;
    const contestedState: GameState = {
      ...base,
      prospectMarketExposure: { [youth.player.id]: 30 },
      rivalScouts: {
        ...base.rivalScouts,
        [rival.id]: {
          ...rival,
          scoutingProgress: { ...(rival.scoutingProgress ?? {}), [youth.player.id]: 2 },
        },
      },
    };
    const nextExp = advanceProspectMarketExposureWeekly(contestedState);
    expect(nextExp[youth.player.id]).toBeGreaterThan(30);
  });

  it("executes Fast-Track Family Pitch and Counter-Pitch Club with real exclusivity, rival pushback, and club pitch boost", async () => {
    const base = await makeCareer("wave3-counterplay-seed");
    const youth = Object.values(base.unsignedYouth).find((u) => !u.placed && !u.retired)!;
    const pid = youth.player.id;
    const rival = Object.values(base.rivalScouts)[0]!;

    // Without observations, both actions reject cleanly
    expect(executeFastTrackFamilyPitch(base, pid).ok).toBe(false);
    expect(executeCounterPitchClub(base, pid).ok).toBe(false);

    const obs1: Observation = {
      id: "obs-cp-1",
      playerId: pid,
      scoutId: base.scout.id,
      week: 1,
      season: 1,
      context: "schoolMatch",
      attributeReadings: [{ attribute: "passing", perceivedValue: 13, confidence: 0.6, observationCount: 1 }],
      notes: ["Watch 1"],
      flaggedMoments: [],
    };
    const obs2: Observation = { ...obs1, id: "obs-cp-2", week: 2, notes: ["Watch 2"] };

    const prepared: GameState = {
      ...base,
      scout: { ...base.scout, careerPath: "independent", fatigue: 10 },
      finances: base.finances ? { ...base.finances, balance: 1000 } : undefined,
      observations: { ...base.observations, [obs1.id]: obs1, [obs2.id]: obs2 },
      prospectMarketExposure: { [pid]: 55 },
      rivalScouts: {
        ...base.rivalScouts,
        [rival.id]: {
          ...rival,
          scoutingProgress: { ...(rival.scoutingProgress ?? {}), [pid]: 3 },
        },
      },
    };

    const familyRes = executeFastTrackFamilyPitch(prepared, pid);
    expect(familyRes.ok).toBe(true);
    expect(isProspectExclusivityActive(familyRes.state, pid)).toBe(true);
    expect(getProspectExposureScore(familyRes.state, pid)).toBe(40);
    expect(familyRes.state.finances?.balance).toBe(800);
    expect(familyRes.state.scout.fatigue).toBe(14);
    expect(familyRes.state.prospectRivalExclusivity?.[pid]?.rivalBlockedIds).toContain(rival.id);

    // Active exclusivity cools exposure during weekly drift instead of rising
    const cooledDrift = advanceProspectMarketExposureWeekly(familyRes.state);
    expect(cooledDrift[pid]).toBeLessThan(40);

    // Counter-Pitch Club blunts rival scoutingProgress (-2) and grants +12 club pitch boost
    const clubRes = executeCounterPitchClub(familyRes.state, pid);
    expect(clubRes.ok).toBe(true);
    expect(clubRes.state.rivalScouts[rival.id].scoutingProgress?.[pid]).toBe(1);
    expect(getProspectClubPitchBoost(clubRes.state, pid)).toBe(12);
    expect(clubRes.state.scout.fatigue).toBe(19);
  });
});
