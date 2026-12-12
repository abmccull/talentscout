import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import {
  applyScoutCardToGameState,
  YOUTH_INSTINCT_PRESETS,
} from "@/components/game/new-game/scoutCardPresets";
import { validateRunManifest } from "@/engine/run";
import { migrateSaveState } from "@/lib/localSaveCodec";
import { useGameStore } from "@/stores/gameStore";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

describe("Scout Card play-first save integrity", () => {
  it("recomputes a valid runManifest fingerprint and runId for every instinct preset", async () => {
    await useGameStore.getState().startNewGame({
      scoutFirstName: "Sam",
      scoutLastName: "Mercer",
      scoutAge: 28,
      nationality: "English",
      specialization: "youth",
      difficulty: "normal",
      worldSeed: "scout-card-save-integrity-seed",
      worldSeedSource: "explicit",
      selectedCountries: ["england"],
      startingCountry: "england",
      originId: "academy-apprentice",
      flawId: "stubborn-convictions",
      doctrineIds: ["evidence-first"],
      skillAllocations: { potentialAssessment: 5, psychologicalRead: 2, playerJudgment: 1 },
      openingMode: "tutorial",
      guideFirstHour: true,
    });
    const baseState = useGameStore.getState().gameState;
    expect(baseState).toBeTruthy();

    for (const preset of YOUTH_INSTINCT_PRESETS) {
      const updated = applyScoutCardToGameState(baseState!, {
        firstName: "Alex",
        lastName: "Rivera",
        avatarId: 3,
        age: 31,
        nationality: "Spain",
        presetId: preset.id,
      });

      expect(updated.scout.firstName).toBe("Alex");
      expect(updated.scout.lastName).toBe("Rivera");
      expect(updated.runManifest.originId).toBe(preset.originId);
      expect(updated.runManifest.flawId).toBe(preset.flawId);
      expect(updated.runManifest.doctrineIds).toEqual([preset.doctrineId]);

      expect(validateRunManifest(updated.runManifest, updated.seed)).toEqual([]);
      expect(() => migrateSaveState(updated)).not.toThrow();

      const welcome = updated.inbox.find((msg) => msg.id === "welcome");
      expect(welcome?.body).toContain("Welcome, Alex.");
      const worldMsg = updated.inbox.find((msg) => msg.id.startsWith("run-conditions-"));
      expect(worldMsg?.id).toBe(`run-conditions-${updated.runManifest.fingerprint}`);
      expect(worldMsg?.body).toContain(updated.runManifest.fingerprint.toUpperCase());
    }
  }, 30_000);
});
