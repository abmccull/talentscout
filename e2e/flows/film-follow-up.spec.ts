import type { GameState } from "../../src/engine/core/types";
import type { useGameStore } from "../../src/stores/gameStore";
import { dismissCareerMomentOverlays, expect, test } from "../fixtures";
import { seedArchivedVisit } from "../helpers/archived-field-visit";
import { readNativeSave } from "../helpers/native-save";

type TestWindow = Window & { __GAME_STORE__: typeof useGameStore };

test("a scout plans a test from their dossier and can leave it honestly untested on the return visit", async ({ page, gamePage }, testInfo) => {
  test.setTimeout(100_000);
  await gamePage.goto();
  await gamePage.injectState({ currentWeek: 8, currentSeason: 1, scout: { primarySpecialization: "youth", careerPath: "independent" } });
  const prospect = await page.evaluate(() => {
    const api = (window as unknown as TestWindow).__GAME_STORE__.getState();
    const state = api.gameState!;
    const player = Object.values(state.unsignedYouth).find(youth => !youth.placed && !youth.retired)!.player;
    const name = `${player.firstName} ${player.lastName}`;
    return { id: player.id, name, position: player.position };
  });
  const question = "Can the same player do this when pressed?";
  await seedArchivedVisit(page, { ...prospect, playerId: prospect.id }, "schoolMatch", question);
  await page.evaluate(playerId => (window as unknown as TestWindow).__GAME_STORE__.getState().openDashboardTarget({ screen: "playerProfile", playerId }), prospect.id);
  await dismissCareerMomentOverlays(page);
  await page.getByRole("tab", { name: /^Evidence/ }).click();

  const note = page.getByTestId("witnessed-frame").filter({ hasText: question });
  await expect(note).toContainText("Your original read");
  const archived = await page.evaluate(() => {
    const state = (window as unknown as TestWindow).__GAME_STORE__.getState().gameState!;
    const entry = Object.values(state.reflectionJournal).find(entry => entry.eyeTestMarks?.some(mark => !mark.contextual))!;
    const clip = entry.eyeTestClips![0];
    if (clip.v === 1) throw new Error("Expected a recorded venue");
    return { id: clip.id, ground: clip.ground.groundName, xp: state.scout.skillXp,
      observations: Object.keys(state.observations).length };
  });
  const replay = note.getByText("Read marked passage", { exact: true });
  await replay.click();
  const passage = note.locator("details[data-film-replay]");
  await expect(passage).toContainText(archived.ground);
  await expect(passage).toContainText("into the passage");
  await expect(passage.locator("canvas")).toHaveCount(0);
  const afterReplay = await page.evaluate(() => {
    const state = (window as unknown as TestWindow).__GAME_STORE__.getState().gameState!;
    return { observations: Object.keys(state.observations).length, xp: state.scout.skillXp };
  });
  expect(afterReplay).toEqual({ xp: archived.xp, observations: archived.observations });
  await replay.click();
  await expect(note.getByRole("button", { name: "Plan this test" })).toBeVisible();
  await expect(note.getByRole("combobox", { name: "Return match" })).toBeHidden();
  await note.getByText("Choose the next visit", { exact: true }).click();
  await note.getByRole("combobox", { name: "On the next watch" }).selectOption("underPressure");
  await note.getByRole("combobox", { name: "Return match" }).selectOption("smallSided");
  await note.getByRole("combobox", { name: "Viewing position" }).selectOption("goalEnd");
  await note.getByRole("button", { name: "Plan this test" }).click();
  await gamePage.waitForScreen("calendar");
  const day = page.locator('[data-planner-day-button][data-day-index="0"]');
  await expect(day).toHaveAccessibleName(/^Place .+ on Mon/);
  await day.click();
  const booked = await page.evaluate(() => {
    const state = (window as unknown as TestWindow).__GAME_STORE__.getState().gameState!;
    const mark = Object.values(state.reflectionJournal).flatMap(record => record.eyeTestMarks ?? [])[0];
    return { activity: state.schedule.activities[0], markId: mark.id, week: state.currentWeek, season: state.currentSeason };
  });
  expect(booked.activity).toMatchObject({ type: "followUpSession", targetId: prospect.id, slots: 1,
    eyeTestFollowUp: { markId: booked.markId, condition: "underPressure", match: "smallSided", viewpoint: "goalEnd" } });

  await page.getByRole("button", { name: "Plan my open days", exact: true }).click();
  const filled = await page.evaluate(() => {
    const state = (window as unknown as TestWindow).__GAME_STORE__.getState().gameState!;
    return { activities: state.schedule.activities, week: state.currentWeek, season: state.currentSeason };
  });
  expect(filled.week).toBe(booked.week);
  expect(filled.season).toBe(booked.season);
  expect(filled.activities[0]).toEqual(booked.activity);
  expect(filled.activities.slice(1).every(Boolean)).toBe(true);
  await expect(page.getByRole("button", { name: "Plan my open days", exact: true })).toBeHidden();

  await page.getByRole("button", { name: /^Advance Week$/ }).click();
  const openDays = page.getByRole("button", { name: "Advance", exact: true });
  if (await openDays.isVisible()) await openDays.click();
  const confirm = page.getByRole("dialog", { name: "Advance this week?" });
  if (await confirm.isVisible()) await confirm.getByRole("button", { name: "Advance week", exact: true }).click();
  await gamePage.waitForScreen("weekSimulation");
  await page.getByRole("button", { name: "Launch Live Session" }).click();
  await gamePage.waitForScreen("observation");
  const visit = page.getByTestId("fieldwork-reader");
  await expect(visit).toContainText(question);
  await page.getByTestId("fieldwork-begin").click();
  await expect(visit).toBeVisible();
  await expect(visit.locator("canvas")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("designed-return-watch.png") });
  await page.getByTestId("fieldwork-finish").click();
  await gamePage.waitForScreen("weekSimulation");

  await expect.poll(async () => {
    const save = await readNativeSave(page, 0, ["reflectionJournal"]);
    const journal: GameState["reflectionJournal"] = save?.state.reflectionJournal ?? {};
    return Object.values(journal).find(entry => entry.eyeTestFollowUp?.markId === booked.markId)?.eyeTestFollowUp;
  }, { timeout: 20_000 }).toMatchObject({ markId: booked.markId, playerId: prospect.id, question,
    condition: "underPressure", match: "smallSided", viewpoint: "goalEnd", outcome: "untested", markIds: [] });
  gamePage.expectNoConsoleErrors();
});
