import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { acceptJobOffer, calculatePerformanceReview } from "@/engine/career/progression";
import { createWeekSchedule } from "@/engine/core/calendar";
import { getSeasonLength } from "@/engine/core/gameDate";
import type { GameState, NewGameConfig } from "@/engine/core/types";
import { expect, GamePage, test } from "../fixtures";

const newCareer: NewGameConfig = {
  scoutFirstName: "Native", scoutLastName: "Test", scoutAge: 30, specialization: "youth",
  difficulty: "ironman", worldSeed: "native-ironman-dismissal", startingCountry: "england",
  selectedCountries: ["england"], openingMode: "desk",
  skillAllocations: { playerJudgment: 2, technicalEye: 2, potentialAssessment: 2, psychologicalRead: 2 },
};

test("Ironman dismissal survives a fresh browser and blocks both save aliases", async ({ baseURL }, testInfo) => {
  test.setTimeout(120_000);
  const profile = mkdtempSync(join(tmpdir(), "ts-ironman-"));
  const launch = () => chromium.launchPersistentContext(profile, { headless: true, baseURL });
  let context = await launch();
  try {
    let game = new GamePage(context.pages()[0] ?? await context.newPage());
    await game.goto();
    const career = JSON.parse(await game.page.evaluate(async config => {
      const store = (window as any).__GAME_STORE__;
      await store.getState().startNewGame(config);
      const career = store.getState().gameState;
      await store.getState().saveToSlot(4, "Separate attempt");
      return JSON.stringify(career);
    }, newCareer)) as GameState;
    expect(career.runManifest.integrity).toBe("ironman");
    expect(career.careerAttemptId).toMatch(/^career_/);
    const club = Object.values(career.clubs)[0];
    const finalWeek = getSeasonLength(career.fixtures, career.currentSeason);
    const hired = acceptJobOffer(career.scout, {
      id: "native-ironman-offer", clubId: club.id, tier: 2, role: "Youth Scout", salary: 300,
      contractLength: 2, objectives: { reportsPerSeason: 12, minimumAverageQuality: 75, successfulRecommendations: 2 },
      signingBonus: 0, performanceBonusRate: 0, severanceWeeks: 0, educationBudget: 0, expiresWeek: 38,
    }, career.currentSeason);
    expect(calculatePerformanceReview(hired, [], career.currentSeason).outcome).toBe("fired");

    // Only the employed season-review setup is seeded. The week, commits and reloads use actual game actions.
    const dismissal = await game.page.evaluate(async ({ hired, finalWeek, schedule }) => {
      const store = (window as any).__GAME_STORE__;
      await store.getState().loadGame({
        ...store.getState().gameState, careerAttemptId: undefined, scout: hired, currentWeek: finalWeek, schedule,
      });
      store.setState({ currentScreen: "calendar" });
      await store.getState().saveToSlot(5, "Before dismissal");
      await store.getState().flushGameplaySave();
      store.getState().startWeekSimulation();
      await store.getState().fastForwardWeek();
      return store.getState().careerDismissal;
    }, { hired, finalWeek, schedule: createWeekSchedule(finalWeek, career.currentSeason) });
    expect(dismissal).toMatchObject({
      reason: "ironman-fired", scoutName: "Native Test", clubName: club.name, season: 1, week: finalWeek,
    });
    expect(dismissal.attemptId).toMatch(/^legacy_/);
    await expect(game.page.getByRole("heading", { name: "Ironman career ended" })).toBeVisible();
    await context.close();
    context = await launch();
    game = new GamePage(context.pages()[0] ?? await context.newPage());
    await game.goto();

    const recap = game.page.getByRole("heading", { name: "Ironman career ended" });
    await game.page.getByRole("button", { name: "Continue Career", exact: true }).click();
    await expect(recap).toBeVisible();
    await game.page.getByRole("button", { name: "Dismiss recap" }).click();
    await game.page.getByRole("button", { name: "Load Career", exact: true }).click();
    await game.page.getByRole("button", { name: "Load Before dismissal", exact: true }).click();
    await expect(recap).toBeVisible();
    expect(await game.getGameStateValue("careerAttemptId")).toBeUndefined();
    await testInfo.attach("ironman-dismissal-recap", {
      body: await game.page.screenshot(), contentType: "image/png",
    });
    await game.page.getByRole("button", { name: "Dismiss recap" }).click();
    await game.page.getByRole("button", { name: "Load Career", exact: true }).click();
    await game.page.getByRole("button", { name: "Load Separate attempt", exact: true }).click();
    await expect.poll(() => game.getGameStateValue("careerAttemptId")).toBe(career.careerAttemptId);
    await expect(recap).toHaveCount(0);
    expect(await game.getGameStateValue("runManifest.fingerprint")).toBe(career.runManifest.fingerprint);
    game.expectNoConsoleErrors();
  } finally {
    await context.close();
  }
});
