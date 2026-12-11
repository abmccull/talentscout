import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "../fixtures";
import { markNamedFieldAccount } from "../helpers/fieldwork";

test("keyboard navigation places focus in the mounted workspace", async ({ gamePage, page }) => {
  await gamePage.goto();
  await gamePage.injectLateGameState("youth");
  const navigation = page.getByRole("complementary", { name: "Game navigation", exact: true });
  const planner = navigation.getByRole("button", { name: "Planner", exact: true });
  await planner.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Planner", exact: true })).toBeVisible();
  await expect(page.locator("#game-main")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect.poll(() => page.evaluate(() =>
    Boolean(document.activeElement?.closest("#game-main")),
  )).toBe(true);
  gamePage.expectNoConsoleErrors();
});

test("the week agenda precedes advancing and fits the phone first view", async ({ gamePage, page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gamePage.goto();
  await gamePage.injectState({ currentWeek: 1, scout: { primarySpecialization: "youth" } });
  await gamePage.navigateTo("calendar");
  const agenda = page.getByRole("heading", { name: "Your seven days", exact: true });
  const advance = page.getByRole("button", { name: "Advance Week", exact: true });
  await expect(agenda).toBeInViewport();
  const [agendaBounds, advanceBounds] = await Promise.all([agenda.boundingBox(), advance.boundingBox()]);
  expect(agendaBounds!.y).toBeLessThan(advanceBounds!.y);
  await expect(page.getByRole("button", { name: /mon open day — choose work/i })).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath("planner-phone-first-view.png") });
  gamePage.expectNoConsoleErrors();
});

test("country list contains keyboard focus on phone and restores the opener", async ({ gamePage, page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gamePage.goto();
  await gamePage.injectState({
    currentWeek: 1,
    countries: ["england", "nigeria"],
    scout: { careerTier: 2, primarySpecialization: "youth" },
  });
  await gamePage.navigateTo("internationalView");
  await expect(page.locator('[data-tutorial-id="travel-world-map"] [tabindex="0"]')).toHaveCount(0);
  const opener = page.getByRole("button", { name: /^Choose a scouting destination\b/ });
  await opener.press("Enter");
  const browser = page.getByRole("dialog", { name: "Browse active countries" });
  const search = browser.getByRole("textbox", { name: "Search active countries" });
  await expect(search).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath("country-browser-phone.png") });
  await page.keyboard.press("Shift+Tab");
  await expect(browser.getByRole("button", { name: "Close country browser" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect.poll(() => browser.evaluate(panel => panel.contains(document.activeElement))).toBe(true);

  const scan = await new AxeBuilder({ page }).include("#country-browser").analyze();
  expect(scan.violations.filter(item => item.impact === "serious" || item.impact === "critical")).toEqual([]);
  await search.fill("Nigeria");
  await browser.getByRole("button", { name: /^Nigeria, Scouting network/ }).press("Enter");
  const dossier = page.getByRole("dialog", { name: "Nigeria intel dossier" });
  await expect(dossier.getByRole("button", { name: "Close", exact: true })).toBeFocused();
  await expect(dossier).toHaveCSS("opacity", "1");
  await page.screenshot({ path: testInfo.outputPath("country-dossier-phone.png") });
  await page.keyboard.press("Escape");
  await expect(dossier).toBeHidden();
  await expect(opener).toBeFocused();
  gamePage.expectNoConsoleErrors();
});

test("expanded opening mentor occupies a separate row from the evidence", async ({ gamePage, page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/play");
  const skip = page.getByRole("button", { name: /Skip intro|Skip/i });
  if (await skip.isVisible({ timeout: 1_500 }).catch(() => false)) {
    await skip.click();
  }
  await page.getByRole("button", { name: "Custom Setup", exact: true }).click();
  await page.getByRole("textbox", { name: "Scout Name" }).fill("Casey Morgan");
  await page.getByRole("button", { name: /Follow the New Lead|Start My Career/i }).click();
  await gamePage.waitForScreen("observation", 60_000);
  const begin = page.getByTestId("fieldwork-begin");
  if (await begin.isVisible({ timeout: 2_000 }).catch(() => false)) {
    await begin.click();
  }
  await markNamedFieldAccount(page);
  const finish = page.getByTestId("fieldwork-finish");
  if (await finish.isVisible({ timeout: 2_000 }).catch(() => false)) {
    await finish.click();
  }
  const debriefConfirm = page.getByTestId("fieldwork-debrief-confirm");
  if (await debriefConfirm.isVisible({ timeout: 2_000 }).catch(() => false)) {
    await debriefConfirm.click();
  }
  await gamePage.waitForScreen("openingDiscovery");
  const evidence = page.getByTestId("opening-discovery");
  const panel = page.getByRole("complementary", { name: /^Mentor:/ });
  for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    const show = panel.getByRole("button", { name: "Show mentor help" });
    if (viewport.width < 768) {
      await expect(show).toBeVisible();
      await show.click();
    } else if (await show.isVisible()) {
      await show.click();
    }
    await expect(panel.getByRole("button", { name: "Hide mentor help" })).toBeVisible();
    const [mentorBounds, evidenceBounds] = await Promise.all([panel.boundingBox(), evidence.boundingBox()]);
    expect(mentorBounds!.y + mentorBounds!.height).toBeLessThanOrEqual(evidenceBounds!.y);
    await page.screenshot({ path: testInfo.outputPath("mentor-" + viewport.width + ".png") });
    if (viewport.width >= 768) {
      await panel.getByRole("button", { name: "Hide mentor help" }).click();
      await expect(show).toBeVisible();
    }
  }
  gamePage.expectNoConsoleErrors();
});
