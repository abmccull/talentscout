import { test, expect } from "../fixtures";

test.describe("Achievement feedback", () => {
  test("toast body never intercepts core gameplay controls", async ({ gamePage }) => {
    await gamePage.goto();
    await gamePage.injectState({
      currentWeek: 2,
      scout: {
        careerTier: 2,
        primarySpecialization: "youth",
        careerPath: "independent",
        reputation: 35,
      },
    });

    const page = gamePage.page;
    const toast = page.getByRole("status").filter({ hasText: "Achievement unlocked" });
    await expect(toast).toBeVisible();
    await page.getByRole("button", { name: "Dismiss achievement notification" }).focus();
    const planner = page.locator('[data-tutorial-id="nav-calendar"]:visible').first();
    await expect(planner).toBeVisible();
    await planner.click();
    await gamePage.waitForScreen("calendar");
  });
});
