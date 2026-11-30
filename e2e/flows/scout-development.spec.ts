import type { useGameStore } from "../../src/stores/gameStore";
import { dismissCareerMomentOverlays, expect, test, type GamePage } from "../fixtures";

type TestWindow = Window & { __GAME_STORE__: typeof useGameStore };

async function seedStudySource(gamePage: GamePage) {
  await gamePage.goto();
  await gamePage.injectMidGameState("youth");
  return gamePage.page.evaluate(() => {
    const api = (window as unknown as TestWindow).__GAME_STORE__;
    const state = api.getState().gameState!;
    const player = Object.values(state.players)[0];
    const observation = {
      id: "practice-first-watch", playerId: player.id, scoutId: state.scout.id,
      week: state.currentWeek - 1, season: state.currentSeason, context: "schoolMatch" as const,
      sourceSessionId: "independent-school-watch", focusLens: "tactical" as const,
      attributeReadings: [{ attribute: "offTheBall" as const, perceivedValue: 11, confidence: 0.53, observationCount: 1 }],
      notes: ["The midfielder stepped wide before the pass."], flaggedMoments: [],
    };
    const activities = state.schedule.activities.slice();
    activities[0] = { type: "rest", description: "Booked recovery", slots: 1 };
    api.setState({ gameState: {
      ...state, observations: { [observation.id]: observation },
      schedule: { ...state.schedule, activities }, scout: { ...state.scout, fatigue: 0 },
    } });
    return { id: player.id, name: `${player.firstName} ${player.lastName}` };
  });
}

for (const withPrediction of [false, true]) {
  test(`coaching fits one study around a busy week ${withPrediction ? "with an optional unfamiliar exercise" : "in one click"}`, async ({ gamePage, page }, testInfo) => {
    await page.setViewportSize(withPrediction ? { width: 1280, height: 800 } : { width: 390, height: 844 });
    await seedStudySource(gamePage);
    await gamePage.setScreen("training");
    await dismissCareerMomentOverlays(page);
    const coaching = page.getByRole("region", { name: "Scout coaching" });
    await expect(coaching).toContainText("One study day, no fee");
    await expect(coaching.getByRole("radio")).toHaveCount(0);
    if (withPrediction) {
      await coaching.getByText("Try an unfamiliar example during that study", { exact: true }).click();
      const example = coaching.getByRole("slider", { name: "Film time" });
      await example.press("End");
      const lastPreviewSecond = Number(await example.inputValue());
      const question = await coaching.locator("legend").innerText();
      expect(lastPreviewSecond).toBeLessThan(Number(question.match(/(\d+(\.\d+)?)s\?/)![1]));
      const book = coaching.getByRole("button", { name: "Book study with my prediction" });
      await expect(book).toBeDisabled();
      await coaching.getByRole("radio").first().check();
      await book.click();
    } else {
      await coaching.getByRole("button", { name: "Book suggested study" }).click();
    }
    const scheduled = await page.evaluate(() => {
      const state = (window as unknown as TestWindow).__GAME_STORE__.getState().gameState!;
      return { first: state.schedule.activities[0], lessons: state.schedule.activities.filter(a => a?.scoutPractice) };
    });
    expect(scheduled.first?.description).toBe("Booked recovery");
    expect(scheduled.lessons).toHaveLength(1);
    const lesson = scheduled.lessons[0]!;
    expect(lesson).toMatchObject({ slots: 1, type: "study", scoutPractice: { observationId: "practice-first-watch" } });
    expect(Boolean(lesson.scoutPractice?.exercise)).toBe(withPrediction);
    await page.getByRole("button", { name: "View in Planner" }).click();
    await gamePage.advanceCanonicalWeek();
    await gamePage.setScreen("career");
    await dismissCareerMomentOverlays(page);
    await page.getByRole("tab", { name: "Development" }).click();
    const practice = page.getByRole("listitem").filter({ hasText: "Player Judgment" });
    if (withPrediction) {
      const exercise = practice.filter({ hasText: "Practice example" });
      await expect(exercise).toHaveCount(1);
      await exercise.getByText("Replay marked passage", { exact: true }).click();
      await expect(exercise.getByRole("slider", { name: "Film time" })).toBeVisible();
    } else {
      await expect(practice.filter({ hasText: "Practice example" })).toHaveCount(0);
      await expect(practice.filter({ hasText: /\+\d+ XP/ }).first()).toBeVisible();
    }
    await testInfo.attach("coaching-outcome", { body: await page.getByRole("region", { name: "Scout development" }).screenshot(), contentType: "image/png" });
    gamePage.expectNoConsoleErrors();
  });
}

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  test.describe(`scout development at ${viewport.width}px`, () => {
    test.use({ viewport });
    test("a scout books a case study around existing work and opens the lesson's dossier", async ({ gamePage }, testInfo) => {
      const page = gamePage.page;
      const prospect = await seedStudySource(gamePage);

      await gamePage.setScreen("career");
      await dismissCareerMomentOverlays(page);
      await page.getByRole("tab", { name: "Development" }).click();
      await page.getByRole("combobox", { name: "Training focus", exact: true }).selectOption("tacticalUnderstanding");
      await page.getByRole("button", { name: /Courses & qualifications/ }).click();
      await gamePage.waitForScreen("training");

      await expect(page.getByRole("combobox", { name: "Training focus", exact: true })).toHaveValue("tacticalUnderstanding");
      await expect(page.getByRole("combobox", { name: "Study day", exact: true }).getByRole("option", { name: "Mon" })).toHaveCount(0);
      await page.getByRole("combobox", { name: "Prospect to study", exact: true }).selectOption(prospect.id);
      await page.getByRole("combobox", { name: "Study day", exact: true }).selectOption("2");
      const panel = page.getByRole("region", { name: "Scout development" });
      expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      const notification = page.getByRole("button", { name: "Dismiss achievement notification" }).first();
      if (await notification.isVisible()) await notification.click();
      await testInfo.attach("training", { body: await panel.screenshot(), contentType: "image/png" });
      await page.getByRole("button", { name: "Book practice" }).click();
      await expect(page.getByRole("region", { name: "Scout development" }).getByRole("status")).toContainText(prospect.name);
      await page.getByRole("button", { name: "View in Planner" }).click();
      await gamePage.waitForScreen("calendar");

      const booked = await page.evaluate(() => {
        const state = (window as unknown as TestWindow).__GAME_STORE__.getState().gameState!;
        return [state.schedule.activities[0]?.description, state.schedule.activities[2]?.scoutPractice?.observationId];
      });
      expect(booked).toEqual(["Booked recovery", "practice-first-watch"]);
      await gamePage.advanceCanonicalWeek();
      await gamePage.setScreen("career");
      await dismissCareerMomentOverlays(page);
      await page.getByRole("tab", { name: "Development" }).click();

      const lesson = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: `Open dossier for ${prospect.name}` }) });
      await expect(lesson).toContainText("Tactical Understanding +2 XP");
      await lesson.getByRole("button").click();
      await gamePage.waitForScreen("playerProfile");
      expect(await page.evaluate(() => (window as unknown as TestWindow).__GAME_STORE__.getState().selectedPlayerId)).toBe(prospect.id);
      gamePage.expectNoConsoleErrors();
    });
  });
}
