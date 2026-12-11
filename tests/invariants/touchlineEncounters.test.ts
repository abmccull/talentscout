import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { useGameStore } from "@/stores/gameStore";
import {
  applyTouchlineEncounterChoice,
  rollTouchlineEncounterForDay,
  type TouchlineEncounterKind,
} from "@/engine/core/touchlineEncounters";
import { nextWeekDecision } from "@/engine/core/weekDecisions";
import { DEFAULT_SETTINGS, useSettingsStore } from "@/stores/settingsStore";
import type { Activity, DayResult, GameState } from "@/engine/core/types";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

async function makeBaseState(seed = "touchline-audit-seed"): Promise<GameState> {
  await useGameStore.getState().startNewGame({
    scoutFirstName: "Alex",
    scoutLastName: "Mercer",
    scoutAge: 30,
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

describe("High-Stakes Touchline Encounters & Auto-Run Routine Days", () => {
  it("keeps autoRunRoutineDays defaulting to false so existing flows remain intact", () => {
    expect(DEFAULT_SETTINGS.autoRunRoutineDays).toBe(false);
    useSettingsStore.getState().resetDefaults();
    expect(useSettingsStore.getState().autoRunRoutineDays).toBe(false);
    useSettingsStore.getState().setSetting("autoRunRoutineDays", true);
    expect(useSettingsStore.getState().autoRunRoutineDays).toBe(true);
    useSettingsStore.getState().resetDefaults();
  });

  it("never triggers on non-field activities, Day 0 by default, or more than once per week", async () => {
    const state = await makeBaseState("touchline-cap-seed");
    const restActivity: Activity = { type: "rest", slots: 1, description: "Rest" };
    const netActivity: Activity = { type: "networkMeeting", slots: 1, description: "Coffee" };
    const matchActivity: Activity = { type: "attendMatch", slots: 1, description: "Match" };

    expect(rollTouchlineEncounterForDay({ state, activity: restActivity, dayIndex: 3 })).toBeUndefined();
    expect(rollTouchlineEncounterForDay({ state, activity: netActivity, dayIndex: 3 })).toBeUndefined();
    expect(rollTouchlineEncounterForDay({ state, activity: matchActivity, dayIndex: 0 })).toBeUndefined();

    const already = new Set<TouchlineEncounterKind>(["rival_two_rows_behind"]);
    expect(
      rollTouchlineEncounterForDay({
        state,
        activity: matchActivity,
        dayIndex: 4,
        alreadyTriggeredKindsThisWeek: already,
      }),
    ).toBeUndefined();
  });

  it("deterministically generates all 12 distinct encounter kinds across weeks and activities", async () => {
    const seen = new Set<TouchlineEncounterKind>();
    const activities: Activity[] = [
      { type: "schoolMatch", slots: 1, description: "School fixture" },
      { type: "grassrootsTournament", slots: 1, description: "Grassroots cup" },
      { type: "youthTournament", slots: 1, description: "Showcase tournament" },
      { type: "attendMatch", slots: 1, description: "League fixture" },
      { type: "academyTrialDay", slots: 1, description: "Trial day" },
    ];

    const state = await makeBaseState("touchline-variety-seed");
    if (state.finances) state.finances.balance = 1500;
    for (let week = 1; week <= 220; week++) {
      const weekState = { ...state, currentWeek: week };
      for (let day = 1; day <= 6; day++) {
        const activity = activities[(week + day) % activities.length]!;
        const rolled = rollTouchlineEncounterForDay({ state: weekState, activity, dayIndex: day });
        if (rolled) {
          seen.add(rolled.kind);
          const rolledAgain = rollTouchlineEncounterForDay({ state: weekState, activity, dayIndex: day });
          expect(rolledAgain?.id).toBe(rolled.id);
          expect(rolledAgain?.kind).toBe(rolled.kind);
        }
      }
      if (seen.size === 12) break;
    }

    expect(seen.size).toBe(12);
  });

  it("applies real permanent state mutations, enforces 3-week spacing, and schedules delayed callbacks", async () => {
    const baseState = await makeBaseState("touchline-mutations-seed");
    if (baseState.finances) baseState.finances.balance = 1200;

    let medicalEncounter;
    let medicalState = baseState;
    for (let week = 1; week <= 160 && !medicalEncounter; week++) {
      const s = { ...baseState, currentWeek: week };
      for (let day = 1; day <= 6; day++) {
        const enc = rollTouchlineEncounterForDay({
          state: s,
          activity: { type: "attendMatch", slots: 1, description: "Match" },
          dayIndex: day,
        });
        if (enc?.kind === "off_record_medical_whisper") {
          medicalEncounter = enc;
          medicalState = s;
          break;
        }
      }
    }
    expect(medicalEncounter).toBeDefined();

    // Insufficient funds blocks paid option cleanly
    const brokeState = {
      ...medicalState,
      finances: medicalState.finances ? { ...medicalState.finances, balance: 50 } : undefined,
    };
    const blocked = applyTouchlineEncounterChoice(brokeState, medicalEncounter!, "private_screen");
    expect(blocked.encounter.selectedOptionId).toBeUndefined();

    // Funded choice deducts £250, records observation reading for injuryProneness, writes consequence fact, and schedules a delayed callback
    const applied = applyTouchlineEncounterChoice(medicalState, medicalEncounter!, "private_screen");
    expect(applied.encounter.selectedOptionId).toBe("private_screen");
    expect(applied.encounter.outcomeSummary).toContain("-£250");
    expect(applied.state.finances?.balance).toBe(950);
    const addedObs = Object.values(applied.state.observations).find((o) =>
      o.id.startsWith(`touchline-obs:${medicalEncounter!.id}`),
    );
    expect(addedObs).toBeDefined();
    expect(addedObs?.attributeReadings.some((r) => r.attribute === "injuryProneness")).toBe(true);
    expect(applied.state.consequenceState.facts[`fact:touchline:${medicalEncounter!.id}`]?.kind).toBe(
      "TouchlineEncounterOutcome",
    );
    const decision = applied.state.consequenceState.decisions[`touchline:${medicalEncounter!.id}`];
    expect(decision?.consequenceIds.length).toBe(1);
    expect(applied.state.consequenceState.consequences[decision!.consequenceIds[0]!]?.tags).toContain("touchline-callback");

    // Global 3-week spacing prevents another encounter 1 week later
    const nextWeekState = { ...applied.state, currentWeek: medicalState.currentWeek + 1 };
    for (let day = 1; day <= 6; day++) {
      expect(
        rollTouchlineEncounterForDay({
          state: nextWeekState,
          activity: { type: "youthTournament", slots: 1, description: "Tournament" },
          dayIndex: day,
        }),
      ).toBeUndefined();
    }

    const unresolvedDay: DayResult = {
      dayIndex: 3,
      dayName: "Thursday",
      activity: { type: "attendMatch", slots: 1, description: "Match" },
      observations: [],
      playersDiscovered: 0,
      reportsWritten: [],
      profilesGenerated: 0,
      anomaliesFound: 0,
      xpGained: {},
      fatigueChange: 0,
      narrative: "Match day.",
      inboxMessages: [],
      touchlineEncounter: medicalEncounter,
    };
    const pauseBefore = nextWeekDecision(medicalState, 3, unresolvedDay);
    expect(pauseBefore?.kind).toBe("touchline");

    const resolvedDay: DayResult = { ...unresolvedDay, touchlineEncounter: applied.encounter };
    const pauseAfter = nextWeekDecision(applied.state, 3, resolvedDay);
    expect(pauseAfter?.kind).not.toBe("touchline");
  });

  it("discovers an unlisted youth player permanently on late_sub_impact pivot", async () => {
    const baseState = await makeBaseState("touchline-latesub-seed");
    let subEncounter;
    let subState = baseState;
    for (let week = 1; week <= 80 && !subEncounter; week++) {
      const s = { ...baseState, currentWeek: week };
      for (let day = 1; day <= 6; day++) {
        const enc = rollTouchlineEncounterForDay({
          state: s,
          activity: { type: "schoolMatch", slots: 1, description: "School match" },
          dayIndex: day,
        });
        if (enc?.kind === "late_sub_impact") {
          subEncounter = enc;
          subState = s;
          break;
        }
      }
    }
    expect(subEncounter).toBeDefined();
    const targetId = subEncounter!.relatedPlayerId!;
    const beforeDiscoveries = subState.discoveryRecords.length;
    const res = applyTouchlineEncounterChoice(subState, subEncounter!, "pivot_to_sub");
    expect(res.encounter.selectedOptionId).toBe("pivot_to_sub");
    expect(res.state.discoveryRecords.length).toBe(beforeDiscoveries + 1);
    expect(res.state.discoveryRecords.some((d) => d.playerId === targetId)).toBe(true);
    expect(res.state.prospectMarketExposure?.[targetId]).toBeLessThan(20);
  });

  it("auto-runs routine days via standing order when autoRunRoutineDays is enabled, pausing on encounters", async () => {
    await makeBaseState("touchline-autorun-seed");
    useSettingsStore.getState().setSetting("autoRunRoutineDays", true);
    try {
      const store = useGameStore.getState();
      store.autoSchedule();
      store.startWeekSimulation();
      const sim = useGameStore.getState().weekSimulation;
      expect(sim).not.toBeNull();
      // Routine Day 0 should already be delegated cleanly without waiting for a click
      const day0 = sim!.dayResults[0];
      if (day0?.interaction) {
        expect(day0.interaction.selectedOptionId).toBeDefined();
      }
      // Landing day is either an unresolved encounter, a marked personal visit, or final day 6
      const landing = sim!.dayResults[sim!.currentDay];
      const stoppedForEncounter = Boolean(landing?.touchlineEncounter && !landing.touchlineEncounter.selectedOptionId);
      const stoppedForPersonalVisit = Boolean(landing?.activity?.attendPersonally);
      expect(stoppedForEncounter || stoppedForPersonalVisit || sim!.currentDay === 6).toBe(true);
    } finally {
      useSettingsStore.getState().resetDefaults();
    }
  });
});
