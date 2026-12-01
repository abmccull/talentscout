import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "../fixtures";

test("the opening film supports keyboard marking and reachable controls at desktop and handheld sizes", async ({ page }, testInfo) => {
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
  const actors = page.getByRole("group", { name: "Players in view" }).getByRole("button");
  await actors.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(actors.nth(1)).toBeFocused();
  await expect(actors.nth(1)).toHaveAttribute("aria-pressed", "true");
  const footer = page.getByTestId("mobile-observation-controls");
  const mark = page.getByRole("button", { name: "Interpret this frame" });
  const editor = page.getByRole("form", { name: "Record your observation" });
  for (const [width, height] of [[1280, 800], [1920, 1080], [2560, 1440], [3840, 2160], [820, 1180], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.getByRole("button", { name: "Next passage landmark" }).click();
    await mark.click();
    await expect(editor.getByLabel("What might it show?")).toBeFocused();
    await expect(editor.getByLabel("What might it show?")).toBeInViewport();
    const cancel = editor.getByRole("button", { name: "Cancel" });
    await cancel.scrollIntoViewIfNeeded();
    await expect.poll(() => cancel.evaluate(el => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    })).toBe(true);
    await expect(footer).toHaveCSS("position", width >= 1024 ? "static" : "fixed");
    await page.screenshot({ path: testInfo.outputPath(`watch-mark-${width}x${height}.png`) });
    const scan = await new AxeBuilder({ page }).include('[data-testid="active-observation-layout"]').analyze();
    expect(scan.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) }))).toEqual([]);
    await cancel.click();
    await expect(mark).toBeFocused();
    await page.getByRole("button", { name: "Previous passage landmark" }).click();
  }

  await mark.click();
  await editor.getByLabel("What would you test next?").fill("Watch the next run after the press.");
  await editor.getByRole("button", { name: "Save mark" }).click();
  await expect(page.getByText(/Mark saved for .* at 0s/)).toBeVisible();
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
