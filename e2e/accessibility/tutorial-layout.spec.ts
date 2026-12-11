import { findWitnessedSubject } from "../helpers/eyeTestWatch";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "../fixtures";

test("the opening account supports keyboard marking and reachable controls at desktop and handheld sizes", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    localStorage.removeItem("talentscout_player_experience");
    localStorage.removeItem("talentscout_tutorial");
  });
  await page.goto("/play");
  const skip = page.getByRole("button", { name: /Skip intro|Skip/i });
  if (await skip.isVisible({ timeout: 1_500 }).catch(() => false)) {
    await skip.click();
  }
  await expect(page.getByRole("button", { name: /Start Career/i })).toBeVisible();
  await page.getByRole("button", { name: /Start Career/i }).click();
  await expect(page.getByRole("button", { name: /Head to the Touchline/i })).toBeVisible();
  await page.getByRole("button", { name: /Head to the Touchline/i }).click();
  await page.getByTestId("fieldwork-reader").waitFor({ state: "visible", timeout: 30_000 });
  const beginBtn = page.getByTestId("fieldwork-begin");
  if (await beginBtn.waitFor({ state: "visible", timeout: 2_000 }).then(() => true).catch(() => false)) {
    await beginBtn.click();
  }

  const reader = await findWitnessedSubject(page);
  for (const [width, height] of [[1280, 800], [1920, 1080], [2560, 1440], [3840, 2160], [820, 1180], [390, 844]]) {
    await page.setViewportSize({ width, height });
    const strength = reader.getByTestId("verdict-strength");
    await strength.focus();
    await page.keyboard.press("Enter");
    await expect(strength).toHaveAttribute("aria-pressed", "true");

    const redFlag = reader.getByTestId("verdict-redflag");
    await redFlag.focus();
    await page.keyboard.press("Enter");
    await expect(redFlag).toHaveAttribute("aria-pressed", "true");
    await expect(strength).toHaveAttribute("aria-pressed", "false");

    const skill = reader.locator('[data-testid^="skill-chip-"]').first();
    await skill.focus();
    await page.keyboard.press("Enter");
    await expect(skill).toHaveAttribute("aria-pressed", "true");

    const mark = reader.getByTestId("fieldwork-mark");
    await mark.scrollIntoViewIfNeeded();
    await expect(mark).toBeEnabled();
    expect(await reader.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(width + 1);

    await page.screenshot({ path: testInfo.outputPath(`watch-mark-${width}x${height}.png`) });
    const scan = await new AxeBuilder({ page }).include('[data-testid="fieldwork-reader"]').analyze();
    expect(
      scan.violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) })),
    ).toEqual([]);

    // Toggle selections off so next viewport tests clean unselected state
    await redFlag.click();
    await skill.click();
  }

  // Final keyboard commit with detailed note
  const detailsSummary = reader.locator("summary").filter({ hasText: /Detailed Note/i });
  await detailsSummary.click();
  await reader.getByLabel(/What to test next watch/i).fill("Watch the next run after the press.");
  await reader.getByTestId("verdict-strength").click();
  await reader.locator('[data-testid^="skill-chip-"]').first().click();
  await reader.getByTestId("fieldwork-mark").click();
  await expect(reader.getByRole("status")).toContainText(/saved/i);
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
