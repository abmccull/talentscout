import { beforeAll, describe, expect, it, vi } from "vitest";
import type { GameState, ReflectionJournalEntry, RivalScout, UnsignedYouth } from "@/engine/core/types";
import { identifyFieldShirt } from "@/engine/fieldwork/identification";
import { knownScoutingIds, resolvePlayerEntity } from "@/lib/playerResolution";
import { createSaveRecord, migrateSaveRecord } from "@/lib/localSaveCodec";
import { useGameStore } from "@/stores/gameStore";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));
vi.mock("@/lib/db", () => ({
  AUTOSAVE_SLOT: 0, migrateSaveState: (state: unknown) => state,
  db: { mods: { toArray: async () => [] }, leaderboard: { put: async () => undefined, clear: async () => undefined } },
}));

function confirmVisit(state: GameState, playerId: string): GameState {
  const note = "Away 3 screened the pass.";
  const entry: ReflectionJournalEntry = {
    id: "visit", sessionId: "visit", activityType: "schoolMatch", week: 1, season: 1,
    createdAt: 0, playerIds: [], notes: [], hypotheses: [],
    fieldSources: { ground: { country: "England", publishedSheet: "County tournament programme" } },
    fieldIdentityIndex: { "ground#3": playerId },
    fieldAccounts: [{ sourceId: "ground", factId: "fact", phaseIndex: 1, minute: 27, text: note, subject: { alias: 3, label: "Away 3" } }],
    eyeTestMarks: [{ id: "mark", contextual: true, clipId: "ground/1", factId: "fact", playerId: "shirt:3",
      phaseIndex: 1, frameIndex: 0, supported: [], interpretation: "noConclusion", confidence: "tentative", reaction: "needs_more_data",
      nextTest: "", description: note }],
  };
  return identifyFieldShirt({ ...state, reflectionJournal: { visit: entry } }, "visit", "mark", "sheet");
}

describe("youth opportunity lifecycle in a fieldwork career", () => {
  let baseline: GameState;
  let prospect: UnsignedYouth;

  beforeAll(async () => {
    await useGameStore.getState().startNewGame({
      scoutFirstName: "Rival", scoutLastName: "Invariant", scoutAge: 24,
      specialization: "youth", difficulty: "normal", worldSeed: "rival-youth-claim-cleanup",
      selectedCountries: ["england"], startingCountry: "england", nationality: "English",
      skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
      originId: "academy-apprentice", flawId: "fragile-network", doctrineIds: ["evidence-first"],
    });
    baseline = useGameStore.getState().gameState!;
    prospect = Object.values(baseline.unsignedYouth)[0];
  }, 45_000);

  function contestedVisit() {
    const club = Object.values(baseline.clubs).sort((a, b) => b.budget - a.budget)[0];
    const playerId = prospect.player.id;
    const rival: RivalScout = {
      id: "rival-youth-claim-invariant", name: "Rita Rival", quality: 5, specialization: "youth", clubId: club.id,
      targetPlayerIds: [playerId], reputation: 80, personality: "aggressive", isNemesis: true,
      competingForPlayers: [playerId], scoutingProgress: { [playerId]: 4 }, aggressiveness: 1,
      budgetTier: "high", winsAgainstPlayer: 0, lossesToPlayer: 0,
    };
    const career = confirmVisit({ ...baseline, seed: "rival-youth-claim-root-0",
      clubs: { ...baseline.clubs, [club.id]: { ...club, budget: Math.max(club.budget, 10_000_000), weeklyWageBudget: 1_000_000_000 } },
      unsignedYouth: { [prospect.id]: { ...prospect, visibility: 100, buzzLevel: 100 } },
      rivalScouts: { [rival.id]: rival },
    }, playerId);
    return { career, club, playerId, rival };
  }

  it("registers a rival signing once and retains the scout's original shirt confirmation and evidence", async () => {
    const { career, club, playerId } = contestedVisit();
    const receipt = career.reflectionJournal.visit;
    expect(receipt.fieldIdentifications?.[0]).toMatchObject({ confirmed: { playerId }, notesLinked: true });
    const observationId = receipt.observationIds![0];

    useGameStore.setState({ gameState: career });
    await useGameStore.getState().batchAdvance(1);

    const after = useGameStore.getState().gameState!;
    expect(after.currentWeek).toBe(career.currentWeek + 1);
    const movements = after.playerMovementHistory.filter(move => move.playerId === playerId && move.type === "youthSigning");
    expect(movements.map(move => move.toClubId)).toEqual([club.id]);
    expect(after.players[playerId]).toMatchObject({ id: playerId, clubId: club.id, contractClubId: club.id });
    const registrations = Object.values(after.clubs).flatMap(team => [...team.playerIds, ...(team.academyPlayerIds ?? [])]);
    expect(registrations.filter(id => id === playerId)).toHaveLength(1);
    expect(Object.values(after.unsignedYouth).some(youth => youth.player.id === playerId)).toBe(false);
    expect(after.reflectionJournal.visit).toEqual(receipt);
    expect(after.observations[observationId]).toEqual(career.observations[observationId]);
    expect(resolvePlayerEntity(after, playerId)?.isUnsignedYouth).toBe(false);
    expect(knownScoutingIds(after).has(playerId)).toBe(true);
  }, 45_000);

  it("leaves the opportunity open when the rival club cannot register the player", async () => {
    const { career, rival, playerId } = contestedVisit();
    career.rivalScouts = { [rival.id]: { ...rival, clubId: "closed-club" } };
    useGameStore.setState({ gameState: career });
    await useGameStore.getState().batchAdvance(1);
    const after = useGameStore.getState().gameState!;
    expect(after.currentWeek).toBe(career.currentWeek + 1);
    expect(after.unsignedYouth[prospect.id].placed).toBe(false);
    expect(after.players[playerId]).toBeUndefined();
    expect(after.playerMovementHistory.filter(move => move.playerId === playerId)).toHaveLength(0);
    expect(after.rivalScouts[rival.id].winsAgainstPlayer).toBe(0);
  }, 45_000);

  it("preserves the registration and identity of an established player if a historical generator reused the ID", async () => {
    const { career, club, playerId } = contestedVisit();
    const other = Object.values(career.clubs).find(team => team.id !== club.id && team.playerIds.length)!;
    const existing = { ...career.players[other.playerIds[0]], id: playerId, visualIdentity: prospect.player.visualIdentity, lastName: "Already registered" };
    career.players = { ...career.players, [playerId]: existing };
    career.clubs = { ...career.clubs, [other.id]: { ...other, playerIds: [...other.playerIds, playerId] } };
    useGameStore.setState({ gameState: career });
    await useGameStore.getState().batchAdvance(1);
    const after = useGameStore.getState().gameState!;
    expect(after.currentWeek).toBe(career.currentWeek + 1);
    expect(after.players[playerId]).toMatchObject({ clubId: other.id, lastName: existing.lastName });
    expect(after.clubs[other.id].playerIds).toContain(playerId);
    expect(after.playerMovementHistory.filter(move => move.playerId === playerId && move.type === "youthSigning")).toHaveLength(0);
  }, 45_000);

  it.each([5, 6])("repairs expired opportunities and committed duplicates on loading v%i without losing the last signing season", schemaVersion => {
    const youth = (id: string, generatedSeason: number): UnsignedYouth => ({
      ...prospect, id, generatedSeason, player: { ...prospect.player, id }, discoveredBy: [],
    });
    const tracked = youth("expired-tracked", 1);
    const unknown = youth("expired-unseen", 1);
    const lastChance = youth("fourth-season", 2);
    const signed = Object.values(baseline.players).find(player => player.clubId)!;
    const oldDuplicate = { ...youth(signed.id, 1), player: signed, placed: true, placedClubId: signed.clubId };
    const stale = confirmVisit({ ...baseline, currentSeason: 5, unsignedYouth: {
      [tracked.id]: tracked, [unknown.id]: unknown, [lastChance.id]: lastChance, [signed.id]: oldDuplicate,
    } }, tracked.player.id);

    const record = { ...createSaveRecord(1, "Rival watch", stale), schemaVersion };
    const repaired = migrateSaveRecord(record).state;
    expect(Object.keys(repaired.unsignedYouth)).toEqual([lastChance.id]);
    expect(repaired.retiredPlayers[tracked.player.id]).toMatchObject({ id: tracked.player.id });
    expect(resolvePlayerEntity(repaired, tracked.player.id)?.isRetired).toBe(true);
    expect(resolvePlayerEntity(repaired, unknown.player.id)).toBeNull();
    expect(repaired.players[signed.id]).toEqual(signed);
    expect(repaired.reflectionJournal.visit).toEqual(stale.reflectionJournal.visit);
    expect(repaired.observations).toEqual(stale.observations);
    expect(repaired.playerMovementHistory.filter(move => move.playerId === tracked.player.id && move.type === "footballExit")).toHaveLength(1);
    expect(stale.unsignedYouth[tracked.id]).toBeDefined();
    const again = migrateSaveRecord(createSaveRecord(1, "Rival watch", repaired, repaired.lastSaved)).state;
    expect(again).toEqual(repaired);
  });
});
