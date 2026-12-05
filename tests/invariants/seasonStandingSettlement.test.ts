import { expect, it, vi } from "vitest";
import { createWeekSchedule } from "@/engine/core/calendar";
import { getSeasonLength } from "@/engine/core/gameDate";
import { createDecisionRecord, registerDecision, selectDecisionOption } from "@/engine/consequences";
import { migrateSaveState } from "@/lib/localSaveCodec";
import { useGameStore } from "@/stores/gameStore";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));
vi.mock("@/lib/db", () => ({
  AUTOSAVE_SLOT: 0, migrateSaveState: (state: unknown) => state,
  db: { mods: { toArray: async () => [] }, leaderboard: { put: async () => undefined, clear: async () => undefined } },
}));

it("closes the final week's work before a delayed opening-week consequence reaches the journal or awards", async () => {
  const store = () => useGameStore.getState();
  await store().startNewGame({
    scoutFirstName: "Harper", scoutLastName: "Bell", scoutAge: 30, specialization: "youth",
    difficulty: "normal", worldSeed: "closing-week-standing", startingCountry: "england", selectedCountries: ["england"],
    openingMode: "desk", skillAllocations: { playerJudgment: 2, technicalEye: 2, potentialAssessment: 2, psychologicalRead: 2 },
  });
  const career = store().gameState!;
  const finalWeek = getSeasonLength(career.fixtures, career.currentSeason);
  const closing = { season: career.currentSeason, week: finalWeek };
  const opening = { season: closing.season + 1, week: 1 };
  const label = "Stand behind the source";
  const advance = async () => {
    store().startWeekSimulation();
    await store().fastForwardWeek();
    store().dismissWeekSummary();
    return store().gameState!;
  };
  const run = async (delta: number) => {
    const decision = createDecisionRecord({
      id: "standing-at-rollover", source: { kind: "scout", id: career.scout.id },
      offeredAt: closing, deadlineAt: closing, visibility: "stakeholders", outcomeRoll: 0.5,
      options: [{ id: "back-source", label, knownTradeoffs: [], immediateEffects: [], scheduledConsequences: [{
        id: "director-responds", dueAt: opening,
        effects: [{ id: "response-standing", type: "adjustMetric", metricKey: "scout:reputation", delta, min: 0, max: 100 }],
      }] }, { id: "decline", label: "Decline", knownTradeoffs: [], immediateEffects: [], scheduledConsequences: [] }],
    });
    const registered = registerDecision(career.consequenceState, decision).state;
    const selected = selectDecisionOption(registered, decision.id, "back-source", closing, "player", finalWeek);
    expect(selected.error).toBeUndefined();
    const closingSave = migrateSaveState({ ...career, currentWeek: finalWeek, schedule: createWeekSchedule(finalWeek, closing.season),
      consequenceState: selected.state });
    useGameStore.setState({ gameState: closingSave, weekSimulation: null, currentScreen: "calendar" });
    const state = await advance();
    expect(state).toMatchObject({ currentSeason: opening.season, currentWeek: 1 });
    return state;
  };

  const control = await run(0), rewarded = await run(7);
  const journal = rewarded.scout.reputationJournal!, baseline = control.scout.reputationJournal!;
  const finalWeekEntry = journal.entries.find(row => row.id === "weekly-standing:" + closing.season + ":" + finalWeek);
  expect(finalWeekEntry).toMatchObject({ ...closing, delta: -1, label: expect.stringContaining("Idle week") });
  const lastSeason = journal.seasons.find(row => row.season === closing.season)!;
  const newSeason = journal.seasons.find(row => row.season === opening.season)!;
  expect(lastSeason.closing).toBeDefined();
  expect(newSeason.opening).toBe(lastSeason.closing);
  expect(journal.seasons).toEqual(baseline.seasons);
  expect(rewarded.seasonAwardsData?.stats).toMatchObject({
    reputationStart: lastSeason.opening, reputationEnd: lastSeason.closing,
    reputationChange: lastSeason.closing! - lastSeason.opening!,
  });
  expect(rewarded.seasonAwardsData).toEqual(control.seasonAwardsData);
  const due = journal.entries.filter(row => row.label.includes(label));
  expect(due).toHaveLength(1);
  expect(due[0]).toMatchObject({ ...opening, delta: 7, before: newSeason.opening, after: newSeason.opening! + 7 });
  expect(rewarded.scout.reputation).toBe(control.scout.reputation + 7);

  const restored = migrateSaveState(rewarded);
  expect(restored.scout.reputationJournal).toEqual(journal);
  expect(restored.seasonAwardsData).toEqual(rewarded.seasonAwardsData);
  useGameStore.setState({ gameState: restored, weekSimulation: null, currentScreen: "calendar" });
  const weekTwo = await advance();
  expect(weekTwo).toMatchObject({ currentSeason: opening.season, currentWeek: 2 });
  expect(weekTwo.scout.reputationJournal!.entries.filter(row => row.id === due[0].id)).toEqual(due);
}, 30_000);
