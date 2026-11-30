import "fake-indexeddb/auto";
import { writeFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import { createWeekSchedule } from "@/engine/core/calendar";
import type { GameState, Observation, Scout } from "@/engine/core/types";
import { getEyeTestPossession } from "@/engine/observation/eyeTestPossessions";
import { DEVELOPMENT_FOCUSES, getScoutObservationTools } from "@/engine/scout/development";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { useGameStore } from "@/stores/gameStore";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

const store = () => useGameStore.getState();
const seed = "scout-development-matched-caseload-v1";
const weeks = 4;
type Approach = "cautious" | "assertive";

function earned(start: Scout, finish: Scout) {
  return Object.fromEntries(DEVELOPMENT_FOCUSES.map(({ skill }) => {
    const total = (scout: Scout) => 5 * scout.skills[skill] * (scout.skills[skill] - 1) + (scout.skillXp[skill] ?? 0);
    return [skill, total(finish) - total(start)];
  }));
}

async function play(base: GameState, size: number, approach: Approach) {
  const players = Object.values(base.unsignedYouth).slice(0, size).map(youth => youth.player);
  // Match a midcareer scout's already-known cases and distance to the workshop tool in all arms.
  // Each dossier starts with the same two separate contemporary tactical observations.
  const observations: Record<string, Observation> = {};
  for (const player of players) {
    for (const context of ["schoolMatch", "grassrootsTournament"] as const) {
      const id = player.id + ":" + context;
      observations[id] = { id, playerId: player.id, scoutId: base.scout.id, season: 1, week: 4,
        context, sourceSessionId: id, focusLens: "tactical", attributeReadings: [], flaggedMoments: [], notes: [] };
    }
  }
  const scout: Scout = { ...base.scout, skills: { ...base.scout.skills, tacticalUnderstanding: 11 },
    skillXp: { ...base.scout.skillXp, tacticalUnderstanding: 100 } };
  useGameStore.setState({ currentScreen: "training", activeSession: null, weekSimulation: null,
    gameState: { ...base, scout, currentWeek: 5, schedule: createWeekSchedule(5, 1), observations,
      openingCase: undefined, activeObservationSession: null, watchlist: players.map(player => player.id) } });
  store().setScoutDevelopmentFocus("tacticalUnderstanding");
  const watchIds = new Set<string>();
  let trainingDays = 0;
  let completedWatches = 0;
  let firstBenefit: number | undefined;
  let watchRewards = 0;
  const totals: Array<{ week: number; balance?: number; xp: Record<string, number>; practiceXp: number; judgmentXp: number }> = [];

  for (let index = 0; index < weeks; index++) {
    const before = store().gameState!;
    const subjects = [players[(index * 2) % size], players[(index * 2 + 1) % size]];
    const studySubject = players[index % size];
    if (store().scheduleScoutPractice(studySubject.id, 4)) trainingDays++;
    for (const [slot, player] of subjects.entries()) {
      store().scheduleActivity({ type: "schoolMatch", slots: 2, targetId: player.id, description: "Watch the school match" }, slot * 2);
    }
    const booked = store().gameState!.schedule;
    store().startWeekSimulation();
    for (const [slot, player] of subjects.entries()) {
      const day = slot * 2;
      const activity = booked.activities[day]!;
      const key = getInteractiveActivityCompletionKey(activity, day);
      // Controlled matched casts, retaining real source identity, minutes, calendar costs and end-of-week settlement.
      store().startObservationSession("schoolMatch", players.map(p => ({
        playerId: p.id, name: p.firstName + " " + p.lastName, position: p.position,
      })), player.id, { activityInstanceId: key, returnScreen: "weekSimulation" });
      store().beginSession();
      const setup = store().activeSession!;
      expect(setup.eyeTestVersion).toBe(1);
      for (let phase = 0; phase < setup.phases.length; phase++) {
        const session = store().activeSession!;
        if (session.phases[phase].isHalfTime) store().setSessionHalftimeApproach("challenge");
        const film = getEyeTestPossession(session, phase)!;
        const choices = film.frames.flatMap((frame, frameIndex) => {
          const fact = frame.facts[player.id];
          return fact ? [{ frameIndex, fact }] : [];
        });
        const preferred = choices.find(({ fact }) => fact.classifications.includes("offBallMovement")) ?? choices[0];
        const { frameIndex, fact } = preferred;
        const opinion = approach === "cautious" ? "noConclusion" :
          fact.classifications.find(c => c === "offBallMovement") ?? fact.classifications.find(c => c !== "noConclusion") ?? "noConclusion";
        expect(store().markEyeTestObservation({ phaseIndex: phase, frameIndex, playerId: player.id,
          factId: fact.id, interpretation: opinion, reaction: "interesting", confidence: approach === "cautious" ? "tentative" : "supported",
          nextTest: "Watch the space the player takes up under pressure in another match." })).toBe(true);
        store().advanceSessionPhase();
      }
      store().endObservationSession(player.id);
      expect(store().gameState!.completedInteractiveSessions).toContain(key);
      completedWatches++;
      watchIds.add(player.id);
    }
    await store().fastForwardWeek();
    const after = store().gameState!;
    expect(after.currentWeek).toBe(before.currentWeek + 1);
    if (!firstBenefit && getScoutObservationTools(after.scout).compareMovement) firstBenefit = index + 1;
    const lessons = (after.scout.development?.lessons ?? []).filter(l => l.week === before.currentWeek);
    watchRewards += lessons.filter(l => l.source === "watch").length;
    totals.push({ week: after.currentWeek, balance: after.finances?.balance, xp: earned(scout, after.scout),
      practiceXp: lessons.filter(l => l.source === "study").reduce((s, l) => s + (l.skillXp.tacticalUnderstanding ?? 0), 0),
      judgmentXp: lessons.filter(l => l.source === "watch").reduce((s, l) => s + (l.skillXp.playerJudgment ?? 0), 0) });
  }
  const after = store().gameState!;
  return { size, approach, weeks, completedWatches, distinctPlayersWatched: watchIds.size, watchRewards,
    trainingDays, firstComparisonToolWeek: firstBenefit ?? null, startingBalance: base.finances?.balance,
    xp: earned(scout, after.scout), totals };
}

// Explicitly opt in to the controlled development study independently of certification soaks.
describe.runIf(process.env.SCOUT_DEVELOPMENT_POLICY_OUTPUT)("matched scout development policies", () => {
  it("compares the same four ordinary weeks with two or six cases and cautious or assertive interpretations", async () => {
    await store().startNewGame({ scoutFirstName: "Rae", scoutLastName: "Ward", scoutAge: 32, specialization: "youth",
      difficulty: "normal", worldSeed: seed, selectedCountries: ["england"], startingCountry: "england", nationality: "English",
      skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 } });
    const base = store().gameState!;
    const matrix = [];
    for (const size of [2, 6]) for (const approach of ["cautious", "assertive"] as const) {
      const result = await play(base, size, approach);
      expect(result.completedWatches).toBe(8);
      expect(result.distinctPlayersWatched).toBe(size);
      expect(result.trainingDays).toBeGreaterThan(0);
      expect(result.xp.playerJudgment).toBeGreaterThan(0);
      expect(result.watchRewards).toBeLessThanOrEqual(result.completedWatches);
      matrix.push(result);
    }
    expect(matrix.some(r => r.firstComparisonToolWeek !== null)).toBe(true);
    expect(new Set(matrix.map(r => r.xp.playerJudgment)).size).toBeGreaterThan(1);
    await writeFile(process.env.SCOUT_DEVELOPMENT_POLICY_OUTPUT!, JSON.stringify({
      seed, method: "Four matched public-store careers. Curated casts and prior files; Tactical Understanding 11 with 100/110 XP at entry.",
      exclusion: "The initial academy and cohort are controlled. No clients or placements are simulated by this policy. Automated actions do not measure time spent by a person.",
      matrix,
    }, null, 2) + "\n", { flag: "wx" });
  });
});
