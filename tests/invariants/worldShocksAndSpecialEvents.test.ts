import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { useGameStore } from "@/stores/gameStore";
import { SCOUTING_SPECIAL_EVENT_DECK } from "@/engine/events/specialEventDeck";
import {
  getActiveWorldShockModifiers,
  rollWorldShock,
  WORLD_SHOCK_CATALOG,
} from "@/engine/world/worldShocks";
import { getTournamentVisitCosts } from "@/engine/finance/tournamentVisitCosts";
import { advanceProspectMarketExposureWeekly } from "@/engine/scout/visibilityRace";
import type { GameState } from "@/engine/core/types";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

async function startCareer(seed: string): Promise<GameState> {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Sam",
    scoutLastName: "Vance",
    scoutAge: 31,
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

describe("Wave 4: Expanded Special Event Deck (36) & Seed-Defining World History Shocks", () => {
  it("expands SCOUTING_SPECIAL_EVENT_DECK to 36 unique, multi-option events across all 8 categories", () => {
    expect(SCOUTING_SPECIAL_EVENT_DECK).toHaveLength(36);
    const ids = new Set(SCOUTING_SPECIAL_EVENT_DECK.map((e) => e.id));
    expect(ids.size).toBe(36);

    const categories = new Set(SCOUTING_SPECIAL_EVENT_DECK.map((e) => e.category));
    expect(categories).toEqual(
      new Set([
        "discovery",
        "access",
        "ethics",
        "media",
        "playerWelfare",
        "marketShock",
        "rivalConflict",
        "careerPolitics",
      ]),
    );

    for (const def of SCOUTING_SPECIAL_EVENT_DECK) {
      expect(def.options.length).toBeGreaterThanOrEqual(2);
      expect(def.defaultChoiceIndex).toBeGreaterThanOrEqual(0);
      expect(def.defaultChoiceIndex).toBeLessThan(def.options.length);
      for (const opt of def.options) {
        expect(opt.label.trim().length).toBeGreaterThan(0);
        expect(opt.knownTradeoffs.length).toBeGreaterThan(0);
      }
    }
  });

  it("rolls diverse, deterministic opening World History Shocks across seeds and a distinct mid-career pivot", async () => {
    expect(WORLD_SHOCK_CATALOG).toHaveLength(10);
    const base = await startCareer("world-shock-base-1");
    expect(base.worldShocks).toHaveLength(1);
    expect(base.worldShocks![0].phase).toBe("opening");
    expect(base.inbox.some((m) => m.id.startsWith("world-shock:opening:"))).toBe(true);

    // Deterministic across same seed, diverse across 20 seeds
    const seenIds = new Set<string>();
    for (let i = 1; i <= 25; i++) {
      const rolled = rollWorldShock(
        { ...base, seed: `shock-seed-${i}`, worldShocks: [] },
        "opening",
      );
      const rolledAgain = rollWorldShock(
        { ...base, seed: `shock-seed-${i}`, worldShocks: [] },
        "opening",
      );
      expect(rolledAgain.shock.id).toBe(rolled.shock.id);
      seenIds.add(rolled.shock.id);
    }
    expect(seenIds.size).toBeGreaterThanOrEqual(6);

    // Mid-career shock at Season 3 is distinct from opening shock
    const mid = rollWorldShock({ ...base, currentSeason: 3 }, "midCareer");
    expect(mid.shock.phase).toBe("midCareer");
    expect(mid.shock.id).not.toBe(base.worldShocks![0].id);
  });

  it("applies real club budget mutations on firesale/takeover and drives live scouting costs & exposure drift", async () => {
    const base = await startCareer("world-shock-mechanics");
    // Find a seed that triggers club_administration_firesale and one for lower_league_takeover_surge
    let firesaleRes;
    let takeoverRes;
    for (let i = 1; i <= 120 && (!firesaleRes || !takeoverRes); i++) {
      const r = rollWorldShock({ ...base, seed: `mutate-seed-${i}`, worldShocks: [] }, "opening");
      if (r.shock.id === "club_administration_firesale" && !firesaleRes) firesaleRes = r;
      if (r.shock.id === "lower_league_takeover_surge" && !takeoverRes) takeoverRes = r;
    }
    expect(firesaleRes).toBeDefined();
    expect(takeoverRes).toBeDefined();

    // Firesale actually slashes club budgets
    const slashedId = firesaleRes!.shock.affectedClubIds![0]!;
    expect(firesaleRes!.updatedClubs[slashedId].budget).toBeLessThan(
      base.clubs[slashedId].budget,
    );

    // Takeover actually injects +£1.5M into lower-league clubs
    const boostedId = takeoverRes!.shock.affectedClubIds![0]!;
    expect(takeoverRes!.updatedClubs[boostedId].budget).toBe(
      base.clubs[boostedId].budget + 1_500_000,
    );

    // Scouting cost modifier changes real tournament visit costs
    const squeezeShock = WORLD_SHOCK_CATALOG.find((s) => s.id === "grassroots_funding_squeeze")!;
    const overhaulShock = WORLD_SHOCK_CATALOG.find((s) => s.id === "category_one_academy_overhaul")!;
    const sampleTournament = {
      ...Object.values(base.youthTournaments)[0]!,
      attended: false,
      travelCost: 400,
    };
    const stateSqueeze: GameState = {
      ...base,
      worldShocks: [{
        id: squeezeShock.id,
        phase: "opening",
        seasonStarted: 1,
        seasonEnds: 3,
        title: squeezeShock.title,
        headline: squeezeShock.headline,
        description: squeezeShock.description([]),
        strategicImplication: squeezeShock.strategicImplication,
        effects: squeezeShock.effects,
      }],
    };
    const stateOverhaul: GameState = {
      ...base,
      worldShocks: [{
        id: overhaulShock.id,
        phase: "opening",
        seasonStarted: 1,
        seasonEnds: 3,
        title: overhaulShock.title,
        headline: overhaulShock.headline,
        description: overhaulShock.description([]),
        strategicImplication: overhaulShock.strategicImplication,
        effects: overhaulShock.effects,
      }],
    };
    const squeezeCost = Math.abs(getTournamentVisitCosts(stateSqueeze, sampleTournament).reduce((s, c) => s + c.amount, 0));
    const overhaulCost = Math.abs(getTournamentVisitCosts(stateOverhaul, sampleTournament).reduce((s, c) => s + c.amount, 0));
    expect(squeezeCost).toBeGreaterThan(overhaulCost);

    // Super-agency shock accelerates weekly market exposure drift
    const superAgency = WORLD_SHOCK_CATALOG.find((s) => s.id === "rival_super_agency_consolidation")!;
    const youth = Object.values(base.unsignedYouth).find((u) => !u.placed && !u.retired)!;
    const neutralExp = advanceProspectMarketExposureWeekly({
      ...base,
      worldShocks: [],
      prospectMarketExposure: { [youth.player.id]: 25 },
    })[youth.player.id];
    const shockExp = advanceProspectMarketExposureWeekly({
      ...base,
      worldShocks: [{
        id: superAgency.id,
        phase: "opening",
        seasonStarted: 1,
        seasonEnds: 3,
        title: superAgency.title,
        headline: superAgency.headline,
        description: superAgency.description([]),
        strategicImplication: superAgency.strategicImplication,
        effects: superAgency.effects,
      }],
      prospectMarketExposure: { [youth.player.id]: 25 },
    })[youth.player.id];
    expect(shockExp).toBeGreaterThan(neutralExp);
    expect(getActiveWorldShockModifiers({ worldShocks: stateOverhaul.worldShocks, currentSeason: 4 }).activeShocks).toHaveLength(0);
  });
});
