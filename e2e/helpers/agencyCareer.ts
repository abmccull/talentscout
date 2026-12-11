import { expect, type GamePage } from "../fixtures";

export async function startAtDesk(gamePage: GamePage, seed: string, freshProfile = false) {
  const { page } = gamePage;
  if (freshProfile) await page.goto("/play");
  else await gamePage.goto();
  const skip = page.getByRole("button", { name: /Skip intro|Skip/i });
  if (await skip.isVisible({ timeout: 1_000 }).catch(() => false)) {
    await skip.click();
  }
  const customSetup = page.getByRole("button", { name: "Custom Setup", exact: true });
  if (await customSetup.isVisible({ timeout: 1_500 }).catch(() => false)) {
    await customSetup.click();
  } else {
    await page.getByRole("button", { name: /Start Career|New Career|Start Youth Scout Career/i }).first().click();
  }
  const scoutNameInput = page.getByRole("textbox", { name: "Scout Name" });
  await scoutNameInput.fill("Parker Lowe");
  const advancedSummary = page.locator("summary").filter({ hasText: /Advanced & Veteran Options/i });
  await advancedSummary.click();
  const deskRadio = page.getByRole("radio", { name: /^Plan the week yourself/ });
  const skipMatchCheckbox = page.getByLabel(/Skip opening match and start at the Desk/i);
  if (await deskRadio.isVisible({ timeout: 500 }).catch(() => false)) {
    await deskRadio.evaluate((input: HTMLInputElement) => input.click());
  } else if (await skipMatchCheckbox.isVisible({ timeout: 500 }).catch(() => false)) {
    await skipMatchCheckbox.check();
  }
  await page.locator("#custom-seed").fill(seed);
  await page.getByRole("button", { name: /Open Scouting Desk|Follow the New Lead|Start My Career/i }).click();
  await gamePage.waitForScreen("dashboard", 45_000);
}

export async function bookSchool(gamePage: GamePage) {
  const { page } = gamePage;
  await gamePage.navigateTo("calendar");
  const card = page.locator("article").filter({ has: page.getByRole("heading", { name: "School Match", exact: true }) }).first();
  await card.getByRole("button", { name: /^Choose Day for School Match$/ }).click();
  await page.getByRole("button", { name: /^Place School Match on / }).and(page.locator(":enabled")).first().click();
  await expect(page.locator('[data-tutorial-id="calendar-grid"]').getByRole("status")).toContainText(/school match scheduled/i);
}
