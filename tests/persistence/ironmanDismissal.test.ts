import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { acceptJobOffer, calculatePerformanceReview } from "@/engine/career/progression";
import { careerAttemptIdOf } from "@/engine/career/careerAttempt";
import { createWeekSchedule } from "@/engine/core/calendar";
import { getSeasonLength } from "@/engine/core/gameDate";
import type { NewGameConfig } from "@/engine/core/types";
import { getLocalCareerDismissal, loadGame, migrateSaveState } from "@/lib/db";
import { useGameStore } from "@/stores/gameStore";

const ironman: NewGameConfig = {
  scoutFirstName: "Audit", scoutLastName: "Tester", scoutAge: 30, specialization: "youth",
  difficulty: "ironman", worldSeed: "audit-ironman-dismissal", startingCountry: "england",
  selectedCountries: ["england"], openingMode: "desk",
  skillAllocations: { playerJudgment: 2, technicalEye: 2, potentialAssessment: 2, psychologicalRead: 2 },
};

it("keeps older aliases and new attempts distinct after an Ironman dismissal", async () => {
  const store = useGameStore.getState;
  await store().startNewGame(ironman);
  const career = store().gameState!;
  expect(career.runManifest.integrity).toBe("ironman");
  const finalWeek = getSeasonLength(career.fixtures, career.currentSeason);
  const club = Object.values(career.clubs)[0];
  const hired = acceptJobOffer(career.scout, {
    id: "audit-club-offer", clubId: club.id, tier: 2, role: "Youth Scout", salary: 300, contractLength: 2,
    objectives: { reportsPerSeason: 12, minimumAverageQuality: 75, successfulRecommendations: 2 },
    signingBonus: 0, performanceBonusRate: 0, severanceWeeks: 0, educationBudget: 0, expiresWeek: 38,
  }, career.currentSeason);
  expect(calculatePerformanceReview(hired, [], career.currentSeason).outcome).toBe("fired");

  const legacy = {
    ...career, careerAttemptId: undefined, scout: hired, currentWeek: finalWeek,
    schedule: createWeekSchedule(finalWeek, career.currentSeason),
  };
  const legacyAttempt = careerAttemptIdOf(migrateSaveState(legacy));
  expect(careerAttemptIdOf(migrateSaveState({ ...legacy, lastSaved: legacy.lastSaved + 1 }))).toBe(legacyAttempt);
  expect(legacyAttempt).not.toBe(career.careerAttemptId);

  // The same seeded configuration can identify two different attempts.
  await store().saveToSlot(4, "Independent playthrough");
  await store().loadGame(legacy);
  useGameStore.setState({ currentScreen: "calendar" });
  await store().saveToSlot(5, "Before dismissal");
  await store().flushGameplaySave();

  store().startWeekSimulation();
  await store().fastForwardWeek();
  const receipt = { attemptId: legacyAttempt, reason: "ironman-fired", scoutName: "Audit Tester", clubName: club.name, season: 1, week: finalWeek };
  expect(await getLocalCareerDismissal(legacyAttempt)).toEqual(receipt);
  expect(store().gameState).toBeNull();
  expect(store().currentScreen).toBe("mainMenu");
  expect(store().careerDismissal).toEqual(receipt);

  for (const slot of [0, 5]) {
    expect((await loadGame(slot))?.scout.currentClubId).toBe(club.id);
    store().dismissCareerDismissal();
    await store().loadFromSlot(slot);
    expect(store().gameState).toBeNull();
    expect(store().careerDismissal).toEqual(receipt);
  }
  await store().loadGame(legacy);
  expect(store().gameState).toBeNull();

  await store().loadFromSlot(4);
  expect(store().gameState?.careerAttemptId).toBe(career.careerAttemptId);
  expect(store().careerDismissal).toBeNull();
  await store().startNewGame(ironman);
  expect(store().gameState?.runManifest.fingerprint).toBe(career.runManifest.fingerprint);
  expect(store().gameState?.careerAttemptId).not.toBe(career.careerAttemptId);
}, 90_000);
