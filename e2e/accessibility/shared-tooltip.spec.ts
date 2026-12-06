import { expect, test, type GamePage } from "../fixtures";

const helpText = "Process all scheduled activities and advance to the next week.";

async function openPlanner(gamePage: GamePage) {
  await gamePage.goto();
  await gamePage.injectState({ currentWeek: 5, scout: { fatigue: 75 } });
  await gamePage.navigateTo("calendar");
}

test("Planner help stays with its trigger through hover, focus, clipping and Escape", async ({ gamePage, page }) => {
  await openPlanner(gamePage);
  const advance = page.getByRole("button", { name: "Advance Week", exact: true });
  const help = page.getByRole("tooltip").filter({ hasText: helpText });
  await expect(advance).toHaveAccessibleDescription(helpText);
  await advance.hover();
  await expect(help).toBeVisible();
  await help.hover();
  await expect(help).toBeVisible();
  await advance.focus();
  await page.mouse.move(1, 1);
  await expect(advance).toBeFocused();
  await expect(help).toBeVisible();

  await advance.hover();
  await page.keyboard.press("Tab");
  await expect(advance).not.toBeFocused();
  await expect(help).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(help).toBeHidden();
  await expect(advance).toBeVisible();
  await page.mouse.move(1, 1);
  await advance.focus();
  await page.setViewportSize({ width: 375, height: 700 });
  await advance.scrollIntoViewIfNeeded();
  await expect(help).toBeVisible();
  await expect.poll(() => help.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return box.left >= 0 && box.top >= 0
      && box.right <= document.documentElement.clientWidth && box.bottom <= window.innerHeight;
  })).toBe(true);

  const region = page.getByTestId("planner-scroll-region");
  await region.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect(help).toBeHidden();
  await advance.scrollIntoViewIfNeeded();
  await expect(help).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(help).toBeHidden();
  gamePage.expectNoConsoleErrors();
});

test.describe("touch Planner help", () => {
  test.use({ hasTouch: true });
  test("a tap opens a static reason and Advance Week still works on the first tap", async ({ gamePage, page }) => {
    await openPlanner(gamePage);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: /^Week Preview/ }).tap();
    const reason = page.locator("span[tabindex]").filter({ hasText: /Fatigue at 75%/ }).first();
    await reason.tap();
    await expect(reason).toBeFocused();
    await expect(page.getByRole("tooltip").filter({ hasText: /Fatigue at 75%/ })).toBeVisible();
    await page.getByRole("button", { name: "Advance Week", exact: true }).tap();
    const warning = page.getByRole("dialog", { name: "Unplanned Days" });
    await expect(warning).toBeVisible();
    await expect(warning.getByRole("button", { name: "Go Back" })).toBeFocused();
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    gamePage.expectNoConsoleErrors();
  });
});
