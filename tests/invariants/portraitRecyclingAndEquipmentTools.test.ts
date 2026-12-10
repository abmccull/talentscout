import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { useGameStore } from "@/stores/gameStore";
import {
  RECYCLED_PORTRAIT_MIN_RETIRED_SEASONS,
  resolvePortrait,
  revealPortraits,
} from "@/engine/players/portraits/allocation";
import { bundledPortraitCatalog } from "@/engine/players/portraits/bundledCatalog";
import { portraitContinuityViolations } from "../release/portraitRetentionDiagnostics";
import {
  executeScoutingEquipmentTool,
  hasShowcaseAccreditationPass,
  isScoutingToolUnlocked,
  SCOUTING_EQUIPMENT_TOOLS,
} from "@/engine/finance/equipmentTools";
import { getTournamentVisitCosts } from "@/engine/finance/tournamentVisitCosts";
import { getCastPortraitPath } from "@/components/game/CastPortrait";
import type { GameState, Observation } from "@/engine/core/types";
import type { CatalogEntry, PortraitCatalog, PortraitWorld } from "@/engine/players/portraits/types";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

async function startCareer(seed = "wave5-tools-portraits"): Promise<GameState> {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Clara",
    scoutLastName: "Hollis",
    scoutAge: 34,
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

describe("Wave 5: Safe Long-Retired Portrait Recycling, Cast Portraits, & Active Equipment Tools", () => {
  it("recycles ONLY long-retired (>=10 seasons), non-alumni, non-archived faces once fresh catalog entries are full without breaking tombstones", () => {
    // Build a 2-lineage mini-catalog from real bundled entries so exhaustion happens immediately
    const realEntries = [...bundledPortraitCatalog.values()]
      .filter((e) => e.allocationAllowed !== false)
      .slice(0, 2);
    const miniCatalog: PortraitCatalog = new Map<string, CatalogEntry>(
      realEntries.map((e) => [e.lineageId, e]),
    );

    // Season 1: allocate both lineages to p1 (will retire) and p2 (will be alumni)
    const s1World: PortraitWorld = {
      players: {
        p1: { id: "p1", age: 30, firstName: "Old", lastName: "Retiree" },
        p2: { id: "p2", age: 18, firstName: "Club", lastName: "Alumni" },
      },
      unsignedYouth: {},
      retiredPlayers: {},
    };
    const afterS1 = revealPortraits(s1World, ["p1", "p2"], { season: 1, week: 1 }, "observed", miniCatalog);
    const s1LedgerSnapshot = structuredClone(afterS1.playerPortraits);

    // Season 8 (< 10 seasons): p1 retired, p2 is alumni, p3 appears -> must NOT recycle yet
    const s8World: PortraitWorld = {
      players: {
        p3: { id: "p3", age: 16, firstName: "Too", lastName: "Soon" },
      },
      unsignedYouth: {},
      retiredPlayers: { p1: s1World.players.p1 },
      alumniRecords: [{ playerId: "p2" }],
      playerPortraits: afterS1.playerPortraits,
    };
    const afterS8 = revealPortraits(s8World, ["p3"], { season: 8, week: 1 }, "observed", miniCatalog);
    expect(afterS8.playerPortraits.reservations["person:v1:p3"]?.recycledFallback).toBeUndefined();

    // Season 11 (>= 10 seasons): p4 appears -> safely recycles p1's lineage, never p2 (alumni), and preserves all faceOwners!
    const s11World: PortraitWorld = {
      players: {
        p4: { id: "p4", age: 17, firstName: "New", lastName: "Prospect" },
      },
      unsignedYouth: {},
      retiredPlayers: { p1: s1World.players.p1 },
      alumniRecords: [{ playerId: "p2" }],
      playerPortraits: afterS8.playerPortraits,
    };
    const afterS11 = revealPortraits(
      s11World,
      ["p4"],
      { season: 1 + RECYCLED_PORTRAIT_MIN_RETIRED_SEASONS, week: 1 },
      "observed",
      miniCatalog,
    );

    const p1Lineage = afterS1.playerPortraits.reservations["person:v1:p1"]!.binding!.lineageId;
    const p4Res = afterS11.playerPortraits.reservations["person:v1:p4"]!;
    expect(p4Res.binding).toBeUndefined();
    expect(p4Res.recycledFallback?.lineageId).toBe(p1Lineage);

    const resolved = resolvePortrait(p4Res.identity, 17, afterS11.playerPortraits, miniCatalog);
    expect(resolved.status).toBe("available");
    if (resolved.status === "available") {
      expect(resolved.recycled).toBe(true);
    }

    // Zero tombstone or continuity violations!
    expect(portraitContinuityViolations(s1LedgerSnapshot, afterS11.playerPortraits)).toEqual([]);
  });

  it("maps contacts, rival scouts, and directors deterministically to the 14 documentary cast portraits", () => {
    const seen = new Set<string>();
    for (let i = 1; i <= 40; i++) {
      const p1 = getCastPortraitPath(`contact-${i}`, "contact");
      const p2 = getCastPortraitPath(`contact-${i}`, "contact");
      expect(p1).toBe(p2);
      expect(p1).toMatch(/^\/images\/portraits\/cast\/cast-(0[1-9]|1[0-4])\.webp$/);
      seen.add(p1);
    }
    expect(seen.size).toBeGreaterThanOrEqual(10);
  });

  it("gates and executes all 4 active/passive Equipment & Course Scouting Tools with real effects", async () => {
    expect(SCOUTING_EQUIPMENT_TOOLS).toHaveLength(4);
    const base = await startCareer("wave5-equipment-tools-seed");
    const youth = Object.values(base.unsignedYouth).find((u) => !u.placed && !u.retired)!;
    const pid = youth.player.id;

    // Locked by default before buying Tier 2+ gear or finishing courses
    const lockedBase: GameState = {
      ...base,
      finances: base.finances
        ? {
            ...base.finances,
            completedCourses: [],
            equipment: {
              ...base.finances.equipment,
              ownedItems: ["notebook_t1"],
              loadout: {
                notebook: "notebook_t1",
                video: "",
                travel: "",
                network: "",
                analysis: "",
              },
            },
          }
        : undefined,
    };
    expect(isScoutingToolUnlocked(lockedBase, "medical_load_screen")).toBe(false);
    expect(executeScoutingEquipmentTool(lockedBase, "medical_load_screen", pid).ok).toBe(false);
    expect(hasShowcaseAccreditationPass(lockedBase)).toBe(false);

    // Unlock all 4 via owned equipment / completed courses + 1 prior watch for remote film
    const priorObs: Observation = {
      id: "obs-prior-tool",
      playerId: pid,
      scoutId: base.scout.id,
      week: 1,
      season: 1,
      context: "schoolMatch",
      attributeReadings: [{ attribute: "passing", perceivedValue: 12, confidence: 0.5, observationCount: 1 }],
      notes: ["Live watch"],
      flaggedMoments: [],
    };
    const unlocked: GameState = {
      ...lockedBase,
      scout: { ...lockedBase.scout, fatigue: 10 },
      observations: { ...lockedBase.observations, [priorObs.id]: priorObs },
      finances: lockedBase.finances
        ? {
            ...lockedBase.finances,
            completedCourses: ["advanced_video_analysis", "psychological_profiling"],
            equipment: {
              ...lockedBase.finances.equipment,
              ownedItems: ["analysis_t2", "travel_t2"],
              loadout: {
                notebook: "notebook_t1",
                video: "",
                network: "",
                analysis: "analysis_t2",
                travel: "travel_t2",
              },
            },
          }
        : undefined,
    };

    // 1. Medical & Load Screen reveals injuryProneness
    const med = executeScoutingEquipmentTool(unlocked, "medical_load_screen", pid);
    expect(med.ok).toBe(true);
    expect(med.state.scout.fatigue).toBe(13);
    const medObs = Object.values(med.state.observations).find((o) => o.id.includes("medical_load_screen"));
    expect(medObs?.attributeReadings.some((r) => r.attribute === "injuryProneness")).toBe(true);
    // Cooldown prevents repeating same season
    expect(executeScoutingEquipmentTool(med.state, "medical_load_screen", pid).ok).toBe(false);

    // 2. Remote Film Cross-Check logs desk videoAnalysis without travelling
    const film = executeScoutingEquipmentTool(med.state, "remote_film_crosscheck", pid);
    expect(film.ok).toBe(true);
    const filmObs = Object.values(film.state.observations).find((o) => o.id.includes("remote_film_crosscheck"));
    expect(filmObs?.context).toBe("videoAnalysis");
    expect(filmObs?.attributeReadings.length).toBe(3);

    // 3. Character & Background Check reveals professionalism, bigGameTemperament, consistency
    const bg = executeScoutingEquipmentTool(film.state, "character_background_check", pid);
    expect(bg.ok).toBe(true);
    const bgObs = Object.values(bg.state.observations).find((o) => o.id.includes("character_background_check"));
    expect(bgObs?.attributeReadings.map((r) => r.attribute)).toEqual(
      expect.arrayContaining(["professionalism", "bigGameTemperament", "consistency"]),
    );

    // 4. Showcase Accreditation Pass reduces tournament visit costs by 35%
    expect(hasShowcaseAccreditationPass(unlocked)).toBe(true);
    const sampleTournament = {
      ...Object.values(base.youthTournaments)[0]!,
      attended: false,
      travelCost: 400,
    };
    const costWithoutPass = Math.abs(getTournamentVisitCosts(lockedBase, sampleTournament).reduce((s, c) => s + c.amount, 0));
    const costWithPass = Math.abs(getTournamentVisitCosts(unlocked, sampleTournament).reduce((s, c) => s + c.amount, 0));
    expect(costWithPass).toBeLessThan(costWithoutPass);
  });
});
