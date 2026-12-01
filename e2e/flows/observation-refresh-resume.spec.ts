import { fileFilmReflection, finishFilmWatch, saveFilmMark } from "../helpers/eyeTestWatch";
import { readNativeSave } from "../helpers/native-save";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";

async function readAutosave(page: Page) {
  const row = await readNativeSave(page, 0, ["activeObservationSession", "openingCase"]);
  return { session: row?.state.activeObservationSession, openingCase: row?.state.openingCase };
}

async function checkpointAndReload(page: Page) {
  const session = await page.evaluate(() => JSON.parse(JSON.stringify(
    (window as any).__GAME_STORE__.getState().activeSession,
  )));
  // Assert the authoritative save before unload. A best-effort pagehide flush
  // must not make missing gameplay autosaves appear to work.
  await expect.poll(async () => (await readAutosave(page)).session, { timeout: 15_000 }).toMatchObject(session);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Continue Career", exact: true }).click();
  await expect.poll(() => page.evaluate(() => {
    const state = (window as any).__GAME_STORE__.getState();
    return JSON.parse(JSON.stringify({ screen: state.currentScreen, session: state.activeSession }));
  })).toMatchObject({ screen: "observation", session });
}

test("opening watch resumes saved decisions through real browser reloads", async ({ page, gamePage }, testInfo) => {
  test.setTimeout(180_000);
  await page.goto("/play", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Start Youth Scout Career", exact: true }).click();
  await page.locator("#scout-first-name").fill("Resume");
  await page.locator("#scout-last-name").fill("Scout");
  await page.getByRole("button", { name: /Projection Specialist/ }).click();
  await page.getByRole("button", { name: "Take the call", exact: true }).click();
  await page.getByRole("button", { name: "Watch the match", exact: true }).click();

  await checkpointAndReload(page);
  await expect(page.getByRole("button", { name: "Watch the match", exact: true })).toHaveCount(0);
  const secondActor = await page.evaluate(() => {
    const state = (window as any).__GAME_STORE__.getState();
    return state.activeSession.players.find((actor: any) => actor.playerId !== state.gameState.openingCase.playerId);
  });
  const openingFrame = await saveFilmMark(page, {
    playerName: secondActor.name, note: "Watch the recovery run", nextTest: "Check movement against fresh legs.",
  });
  const mentorBeforeReload = page.getByRole("complementary", { name: /^Mentor: / });
  await expect(mentorBeforeReload).toBeVisible();
  const mentorLabel = await mentorBeforeReload.getAttribute("aria-label");
  expect(mentorLabel).toMatch(/^Mentor: /);
  await checkpointAndReload(page);
  const resumedMentor = page.getByLabel(mentorLabel!, { exact: true });
  await expect(resumedMentor).toBeVisible();
  // Resizing can capture a frame before the mentor has remeasured its target.
  // Require the actual settled panel to fit before saving visual evidence.
  const expectMentorWithinViewport = async () => {
    await expect.poll(() => resumedMentor.evaluate((panel) => {
      const rect = panel.getBoundingClientRect();
      return rect.left >= 0 && rect.top >= 0
        && rect.right <= window.innerWidth && rect.bottom <= window.innerHeight;
    })).toBe(true);
  };
  await expectMentorWithinViewport();
  await page.screenshot({ path: testInfo.outputPath("resumed-focus-desktop.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await expectMentorWithinViewport();
  await page.screenshot({ path: testInfo.outputPath("resumed-focus-mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });

  const controls = page.getByTestId("mobile-observation-controls");
  await controls.getByRole("button", { name: "Next phase", exact: true }).click();
  await expect(page.getByRole("button", { name: "Show mentor help", exact: true })).toBeVisible();
  const nextPassageFrame = await saveFilmMark(page, { playerName: secondActor.name, nextTest: "Check the next run under pressure." });
  await page.getByRole("button", { name: /^Confirm the first read/ }).click();
  await checkpointAndReload(page);
  await expect.poll(() => page.evaluate(() => {
    const session = (window as any).__GAME_STORE__.getState().activeSession;
    return { phase: session.currentPhaseIndex, approach: session.halftimeApproach, marks: session.eyeTestMarks };
  })).toMatchObject({ phase: 1, approach: "confirm", marks: [
    { playerId: secondActor.playerId, frameIndex: openingFrame, phaseIndex: 0, note: "Watch the recovery run" },
    { playerId: secondActor.playerId, frameIndex: nextPassageFrame, phaseIndex: 1, nextTest: "Check the next run under pressure." },
  ] });
  await controls.getByRole("button", { name: "Next phase", exact: true }).click();
  await controls.getByRole("button", { name: "Reflect on the watch", exact: true }).click();
  await checkpointAndReload(page);
  const reflection = page.getByRole("region", { name: "Your witnessed actions" });
  await expect(reflection).toContainText("Watch the recovery run");
  await expect(reflection).toContainText("Check the next run under pressure.");
  await page.getByRole("button", { name: "Complete Reflection", exact: true }).click();
  await gamePage.waitForScreen("openingDiscovery");
  await page.getByRole("button", { name: /Keep the name private/ }).click();
  await gamePage.waitForScreen("reportWriter");
  await expect.poll(async () => (await readAutosave(page)).openingCase).toMatchObject({ stage: "report", selectedChoiceId: "protect" });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Continue Career", exact: true }).click();
  await gamePage.waitForScreen("reportWriter");
  await expect(page.getByRole("group", { name: "Saved evidence" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const state = (window as any).__GAME_STORE__.getState().gameState;
    return state.consequenceState.decisions[state.openingCase.decisionId]?.selectedOptionId;
  })).toBe("protect");
  gamePage.expectNoConsoleErrors();
});


test("a trained scout compares the same named player in two independent watches", async ({ page, gamePage }) => {
  test.setTimeout(120_000);
  await gamePage.goto();
  await gamePage.injectMidGameState("youth");
  await page.evaluate(() => {
    const store = (window as any).__GAME_STORE__;
    const gameState = store.getState().gameState;
    const scout = gameState.scout;
    store.setState({ gameState: { ...gameState, scout: { ...scout, skills: {
      ...scout.skills, tacticalUnderstanding: 12, physicalAssessment: 10,
    } } } });
  });
  const startFixture = async (activity: "schoolMatch" | "academyVisit", activityId: string) => {
    const actorName = await page.evaluate(({ activity, id }) => {
      const state = (window as any).__GAME_STORE__.getState();
      const players = Object.values(state.gameState.players) as Array<{
        id: string; clubId: string; position: string; firstName: string; lastName: string;
      }>;
      const clubs = [...new Set(players.filter(p => p.clubId).map(p => p.clubId))].slice(0, 2);
      const actors = clubs.flatMap(club => players.filter(p => p.clubId === club && p.position !== "GK").slice(0, 3))
        .map(p => ({ playerId: p.id, position: p.position, name: p.firstName + " " + p.lastName }));
      state.startObservationSession(activity, actors, actors[0].playerId, { activityInstanceId: id });
      return actors[0].name;
    }, { activity, id: activityId });
    await page.getByRole("button", { name: "Begin Observation" }).click();
    return actorName;
  };
  const name = await startFixture("schoolMatch", "comparison-first-fixture");
  await saveFilmMark(page, { playerName: name });
  await expect(page.getByText(/Known age context/)).toContainText(name);
  await expect(page.getByRole("button", { name: "Compare earlier passage" })).toHaveCount(0);
  await finishFilmWatch(page);
  await fileFilmReflection(page);
  await startFixture("academyVisit", "comparison-second-fixture");
  await page.getByRole("group", { name: "Players in view" }).getByRole("button").filter({ hasText: name }).click();
  await page.getByRole("button", { name: "Compare earlier passage" }).click();
  const views = page.getByTestId("observation-pitch").locator("[data-camera-target]");
  await expect(views).toHaveCount(2);
  const subjectId = await views.first().getAttribute("data-note-subject");
  expect(subjectId).toBeTruthy();
  for (const view of await views.all()) await expect(view).toHaveAttribute("data-camera-target", subjectId!);
  await views.nth(1).getByRole("button", { name: "Follow play" }).click();
  for (const view of await views.all()) {
    await expect(view).toHaveAttribute("data-camera-target", "play");
    await expect(view).toHaveAttribute("data-note-subject", subjectId!);
  }
  await page.getByRole("slider", { name: "Passage frame" }).press("End");
  await page.getByRole("slider", { name: "Passage frame" }).press("Home");
  await page.getByRole("button", { name: "Frame transcript" }).click();
  const firstWatch = page.getByRole("region", { name: /^Earlier watch/ });
  const liveWatch = page.getByRole("region", { name: "Live frame transcript" });
  for (const text of [liveWatch, firstWatch]) await expect(text).toContainText(name);
  await page.getByRole("button", { name: "Next passage landmark" }).click();
  for (const text of [liveWatch, firstWatch]) await expect(text.getByRole("heading")).toContainText("2s");
  const earlierPicture = page.getByRole("combobox", { name: "Earlier picture" });
  const pinned = await earlierPicture.getByRole("option").nth(1).getAttribute("value");
  expect(pinned).toBeTruthy();
  await earlierPicture.selectOption(pinned!);
  await page.getByRole("button", { name: "Next passage landmark" }).click();
  await expect(views.first()).toHaveAttribute("data-film-seconds", "4");
  await expect(views.nth(1)).toHaveAttribute("data-film-seconds", pinned!);
  await expect(liveWatch.getByRole("heading")).toContainText("4s");
  await earlierPicture.selectOption("");
  await expect(views.nth(1)).toHaveAttribute("data-film-seconds", "4");
  await expect(firstWatch.getByRole("heading")).toContainText("4s");
  gamePage.expectNoConsoleErrors();
});
