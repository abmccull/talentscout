import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "../fixtures";

test("the opening notebook scrolls reactions clear of the controls at desktop sizes", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/play");
  await expect(page.getByRole("button", { name: "Start Youth Scout Career" })).toBeVisible();
  await page.getByRole("button", { name: "Start Youth Scout Career" }).click();
  await page.locator("#scout-first-name").fill("Ava");
  await page.locator("#scout-last-name").fill("Morgan");
  await page.getByRole("button", { name: /Projection Specialist/ }).first().click();
  await page.getByRole("button", { name: "Take the call" }).click();
  const progress = page.locator("summary").filter({ hasText: /First week/i });
  await expect(progress).toBeVisible();
  await expect(page.getByRole("region", { name: "First week checklist" })).toBeHidden();
  await progress.click();
  await expect(page.getByRole("region", { name: "First week checklist" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(progress).toBeFocused();
  await page.getByRole("button", { name: "Watch the match" }).click();
  await page.getByRole("button", { name: /^Use technical lens for / }).click();
  const footer = page.getByTestId("mobile-observation-controls");
  await footer.getByRole("button", { name: "Next phase" }).click();
  const flag = page.locator('[data-tutorial-id="observation-flag-moment"]:visible');
  const reactions = page.locator('[data-tutorial-id="observation-reactions"]');
  const notebook = page.getByRole("complementary", { name: "Your scouting notebook" });
  for (const [width, height] of [[1280, 800], [1920, 1080], [2560, 1440], [3840, 2160]]) {
    await page.setViewportSize({ width, height });
    const reveal = footer.getByRole("button", { name: "Find a moment to flag" });
    await expect(reveal).toBeInViewport();
    await reveal.focus();
    await page.keyboard.press("Enter");
    await expect(flag).toBeFocused();
    await expect(flag).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Enter");
    await expect(reactions).toBeVisible();
    await expect.poll(() => page.evaluate(() => {
      const state = (window as any).__GAME_STORE__.getState();
      const session = state.activeSession;
      const lead = session.players.find((player: { playerId: string }) => player.playerId === state.gameState.openingCase.playerId);
      const cue = session.cueReadings.find((reading: { playerId: string; phaseIndex: number }) =>
        reading.playerId === lead.playerId && reading.phaseIndex === session.currentPhaseIndex);
      return lead.isFocused && ["usable", "strong", "exceptional"].includes(cue.clarity);
    })).toBe(true);
    await expect(footer).toHaveCSS("position", "static");
    await expect.poll(async () => {
      const [bar, pane, choices] = await Promise.all([
        footer.boundingBox(), notebook.boundingBox(), reactions.boundingBox(),
      ]);
      return Boolean(bar && pane && choices && pane.y + pane.height <= bar.y + 1
        && choices.y >= pane.y - 1 && choices.y + choices.height <= bar.y + 1
        && bar.y + bar.height <= height + 1);
    }).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`watch-reactions-${width}x${height}.png`) });
    const scan = await new AxeBuilder({ page }).include('[data-testid="active-observation-layout"]').analyze();
    expect(scan.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) }))).toEqual([]);
    await flag.click();
  }
  for (const [width, height] of [[820, 1180], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await footer.getByRole("button", { name: "Find a moment to flag" }).click();
    await expect(flag).toBeFocused();
    await expect(flag).toBeInViewport({ ratio: 1 });
  }
  await expect(footer).toHaveCSS("position", "fixed");
  await flag.click();
  const lastChoice = reactions.getByRole("button").last();
  await expect(lastChoice).toBeInViewport({ ratio: 1 });
  await lastChoice.click();
  await expect(notebook.getByLabel("Flagged", { exact: true })).toBeVisible();
});

test("the Planner shows the week alongside opportunities on wide displays and resizes scheduling details", async ({ page, gamePage }, testInfo) => {
  await gamePage.goto();
  await gamePage.injectMidGameState("youth");
  await gamePage.navigateTo("calendar");
  const planner = page.getByTestId("planner-scroll-region");
  const strip = page.locator("#planner-itinerary");
  const opportunities = page.locator('[data-tutorial-id="calendar-activities"]');
  for (const [width, height] of [[390, 844], [820, 1180], [1280, 800], [1920, 1080], [3840, 2160]]) {
    await page.setViewportSize({ width, height });
    await expect(planner).toBeVisible();
    const [week, choices] = await Promise.all([strip.boundingBox(), opportunities.boundingBox()]);
    expect(week && choices).toBeTruthy();
    if (width === 3840) {
      expect(week!.x + week!.width).toBeLessThanOrEqual(choices!.x);
      expect(Math.abs(week!.y - choices!.y)).toBeLessThan(3);
      expect((await planner.boundingBox())!.width).toBeGreaterThan(2000);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`planner-${width}x${height}.png`) });
  }

  const detail = opportunities.getByText(/uses .* open days/i).first();
  const small = await detail.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  await gamePage.navigateTo("settings");
  await page.getByRole("tab", { name: "Graphics", exact: true }).click();
  await page.getByRole("radio", { name: "Large", exact: true }).check();
  await gamePage.navigateTo("calendar");
  await expect.poll(() => detail.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThan(small);
});

test("the World tutorial and manual help dismiss with their owning workspace", async ({ gamePage, page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await gamePage.goto();
  await gamePage.injectMidGameState("youth");
  await gamePage.navigateTo("internationalView");
  const ask = page.getByRole("button", { name: /^Ask (Tommy|Margaret) for help$/ });
  const sidebar = page.getByRole("complementary", { name: "Game navigation" });
  await expect(sidebar.getByRole("button", { name: /^Ask (Tommy|Margaret) for help$/ })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("world-sidebar-help-1280x800.png") });
  await ask.click();
  await expect(page.getByRole("button", { name: "Close screen guide" })).toBeVisible();
  await expect(ask).toHaveCount(0);
  await gamePage.navigateTo("career");
  await expect(page.getByRole("button", { name: "Close screen guide" })).toHaveCount(0);
  await gamePage.navigateTo("internationalView");
  await page.evaluate(() => {
    const tutorial = (window as any).__TUTORIAL_STORE__;
    tutorial.setState({ dismissed: false });
    tutorial.getState().startSequence("firstTravel");
  });
  await expect(page.getByRole("heading", { name: "The World Map", exact: true })).toBeVisible();
  await expect(ask).toHaveCount(0);
  await page.evaluate(() => (window as any).__GAME_STORE__.getState().setScreen("settings"));
  await expect(page.getByRole("heading", { name: "The World Map", exact: true })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as any).__TUTORIAL_STORE__.getState().currentSequence)).toBeNull();
});
