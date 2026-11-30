import type { GameState } from "../../src/engine/core/types";
import type { useGameStore } from "../../src/stores/gameStore";
import { dismissCareerMomentOverlays, expect, test } from "../fixtures";
import { fileFilmReflection, finishFilmWatch, saveFilmMark } from "../helpers/eyeTestWatch";
import { readNativeSave } from "../helpers/native-save";

type TestWindow = Window & { __GAME_STORE__: typeof useGameStore };

test("a scout plans a test from their dossier and can leave it honestly untested on the return visit", async ({ page, gamePage }) => {
  test.setTimeout(100_000);
  await gamePage.goto();
  await gamePage.injectState({ currentWeek: 8, currentSeason: 1, scout: { primarySpecialization: "youth", careerPath: "independent" } });
  const prospect = await page.evaluate(() => {
    const api = (window as unknown as TestWindow).__GAME_STORE__.getState();
    const state = api.gameState!;
    const player = Object.values(state.unsignedYouth).find(youth => !youth.placed && !youth.retired)!.player;
    const name = `${player.firstName} ${player.lastName}`;
    api.startObservationSession("schoolMatch", [{ playerId: player.id, name, position: player.position }], player.id,
      { activityInstanceId: "school-match-initial-watch", returnScreen: "career" });
    return { id: player.id, name };
  });
  const question = "Can the same player do this when pressed?";
  await page.getByRole("button", { name: "Begin Observation" }).click();
  await saveFilmMark(page, { playerName: prospect.name, nextTest: question });
  await finishFilmWatch(page);
  await fileFilmReflection(page);
  await gamePage.waitForScreen("career");
  await dismissCareerMomentOverlays(page);
  await page.getByRole("tab", { name: "Development" }).click();
  await page.getByRole("button", { name: `Open dossier for ${prospect.name}` }).click();
  await page.getByRole("tab", { name: /^Evidence/ }).click();

  const note = page.getByTestId("witnessed-frame").filter({ hasText: question });
  await expect(note).toContainText("Your original read");
  await note.getByRole("combobox", { name: "On the next watch" }).selectOption("underPressure");
  await note.getByRole("button", { name: "Plan this test" }).click();
  await gamePage.waitForScreen("calendar");
  const day = page.locator('[data-planner-day-button][data-day-index="0"]');
  await expect(day).toHaveAccessibleName(/^Place .+ on Mon/);
  await day.click();
  const booked = await page.evaluate(() => {
    const state = (window as unknown as TestWindow).__GAME_STORE__.getState().gameState!;
    const mark = Object.values(state.reflectionJournal).flatMap(record => record.eyeTestMarks ?? [])[0];
    return { activity: state.schedule.activities[0], markId: mark.id };
  });
  expect(booked.activity).toMatchObject({ type: "followUpSession", targetId: prospect.id, slots: 1,
    eyeTestFollowUp: { markId: booked.markId, condition: "underPressure" } });

  await page.getByRole("button", { name: /^Advance Week$/ }).click();
  const openDays = page.getByRole("button", { name: "Advance", exact: true });
  if (await openDays.isVisible()) await openDays.click();
  const confirm = page.getByRole("dialog", { name: "Advance this week?" });
  if (await confirm.isVisible()) await confirm.getByRole("button", { name: "Advance week", exact: true }).click();
  await gamePage.waitForScreen("weekSimulation");
  await page.getByRole("button", { name: "Launch Live Session" }).click();
  await gamePage.waitForScreen("observation");
  const brief = page.getByRole("region", { name: "Your planned test" });
  await expect(brief).toContainText("Against pressure");
  await expect(brief).toContainText(question);
  await page.getByRole("button", { name: "Begin Observation" }).click();
  await finishFilmWatch(page);
  await fileFilmReflection(page);
  await gamePage.waitForScreen("weekSimulation");

  await expect.poll(async () => {
    const save = await readNativeSave(page, 0, ["reflectionJournal"]);
    const journal: GameState["reflectionJournal"] = save?.state.reflectionJournal ?? {};
    return Object.values(journal).find(entry => entry.eyeTestFollowUp?.markId === booked.markId)?.eyeTestFollowUp;
  }, { timeout: 20_000 }).toMatchObject({ markId: booked.markId, playerId: prospect.id, question,
    condition: "underPressure", outcome: "untested", markIds: [] });
  gamePage.expectNoConsoleErrors();
});
