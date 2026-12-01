import { dismissCareerMomentOverlays, expect, test } from "../fixtures";
import { fileFilmReflection, finishFilmWatch, saveFilmMark } from "../helpers/eyeTestWatch";
import type { useGameStore } from "../../src/stores/gameStore";

type TestWindow = Window & { __GAME_STORE__: typeof useGameStore };

test("keeps a private annotation out of a three-frame report and shows the filed pitches on phone and desktop", async ({ page, gamePage }, testInfo) => {
  test.setTimeout(120_000);
  await gamePage.goto();
  await gamePage.injectState({ currentWeek: 8, currentSeason: 1, scout: { primarySpecialization: "youth", careerPath: "independent" } });
  const prospect = await page.evaluate(() => {
    const store = (window as unknown as TestWindow).__GAME_STORE__;
    const state = store.getState().gameState!;
    const player = Object.values(state.unsignedYouth).find(youth => !youth.placed && !youth.retired)!.player;
    // This freelancer has no matching brief. Filing uses the ordinary initial-assessment path.
    store.setState({ gameState: { ...state, youthRecruitmentBriefs: {} } });
    return { playerId: player.id, name: player.firstName + " " + player.lastName, position: player.position };
  });
  for (const activity of ["schoolMatch", "academyVisit"] as const) {
    await page.evaluate(({ prospect, activity }) => {
      const api = (window as unknown as TestWindow).__GAME_STORE__.getState();
      api.startObservationSession(activity, [prospect], prospect.playerId, { activityInstanceId: activity + "-comparison", returnScreen: "career" });
    }, { prospect, activity });
    await page.getByRole("button", { name: "Begin Observation" }).click();
    await saveFilmMark(page, { playerName: prospect.name, note: "Private sideline thought" });
    if (activity === "academyVisit") {
      const rival = page.getByRole("region", { name: "Touchline decision" }).getByRole("button", { name: "Stay and watch" });
      if (await rival.isVisible()) await rival.click();
      const halftime = page.getByRole("button", { name: /^Try to prove yourself wrong/ });
      if (await halftime.isVisible()) await halftime.click();
      await page.getByTestId("mobile-observation-controls").getByRole("button", { name: "Next phase", exact: true }).click();
      await saveFilmMark(page, { playerName: prospect.name });
    }
    await finishFilmWatch(page);
    await fileFilmReflection(page);
    await gamePage.waitForScreen("career");
    await dismissCareerMomentOverlays(page);
  }
  const ids = await page.evaluate(player => {
    const api = (window as unknown as TestWindow).__GAME_STORE__.getState();
    const entries = Object.values(api.gameState!.reflectionJournal).filter(entry =>
      entry.eyeTestMarks?.some(mark => mark.playerId === player));
    const first = entries.find(entry => entry.activityType === "schoolMatch")!.eyeTestMarks![0].id;
    const rest = entries.find(entry => entry.activityType === "academyVisit")!.eyeTestMarks!;
    api.startReport(player);
    return { first, support: rest[0].id, challenge: rest[1].id };
  }, prospect.playerId);
  await gamePage.waitForScreen("reportWriter");
  await expect(page.getByRole("combobox", { name: "Original frame" })).toBeHidden();
  await page.getByText("Compare saved frames (optional)", { exact: true }).click();
  await page.getByRole("combobox", { name: "Original frame", exact: true }).selectOption(ids.first);
  await page.getByRole("combobox", { name: "Supporting frame", exact: true }).selectOption(ids.support);
  await page.getByRole("combobox", { name: "Challenging frame", exact: true }).selectOption(ids.challenge);
  await page.getByRole("combobox", { name: "My judgment now", exact: true }).selectOption("revised");
  await page.getByRole("combobox", { name: "My revised reading", exact: true }).selectOption("pressureResponse");
  await page.getByLabel("Reason to include in my report").fill("His options changed under pressure.");
  await page.getByRole("button", { name: "Attach comparison" }).click();
  await gamePage.submitCurrentReportViaUI("note");
  await expect.poll(() => page.evaluate(() => Object.values((window as unknown as TestWindow).__GAME_STORE__.getState().gameState!.reports)
    .some(report => Boolean(report.evidenceAssessment?.frameComparison)))).toBe(true);
  await gamePage.waitForScreen("reportHistory");
  await page.getByRole("button", { name: `View full report for ${prospect.name}`, exact: true }).click();
  const review = page.getByRole("dialog").getByRole("region", { name: "Witnessed frame comparison" });
  await expect(review.locator("figure")).toHaveCount(3);
  await expect(review).toContainText("I've changed my read");
  await expect(review).toContainText("His options changed under pressure.");
  await expect(review).not.toContainText("Private sideline thought");
  const original = review.locator("figure").first();
  await original.getByText("Replay marked passage", { exact: true }).click();
  await expect(original.locator("[data-camera-target]")).toHaveAttribute("data-camera-target", prospect.playerId);
  const excerpt = original.getByRole("slider", { name: "Film time" });
  const markedTime = await excerpt.inputValue();
  await excerpt.press("End");
  await original.getByRole("button", { name: "Return to my mark" }).click();
  await expect(excerpt).toHaveValue(markedTime);
  await expect(original.getByRole("combobox", { name: "Camera angle" })).toBeVisible();
  await original.getByText("Replay marked passage", { exact: true }).click();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const first = review.locator("figure").first();
    await first.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
    await expect(review).toBeVisible();
    expect(await review.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await expect(first).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath(`filed-frames-${width}.png`) });
    if (width === 390) {
      const last = review.locator("figure").last();
      await last.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
      await expect(last).toBeInViewport();
      await page.screenshot({ path: testInfo.outputPath("filed-frames-390-revision.png") });
    }
  }
  gamePage.expectNoConsoleErrors();
});
