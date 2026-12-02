import { expect, type GamePage } from "../fixtures";

export async function startAtDesk(gamePage: GamePage, seed: string, freshProfile = false) {
  const { page } = gamePage;
  if (freshProfile) await page.goto("/play");
  else await gamePage.goto();
  await page.getByRole("button", { name: "Start Youth Scout Career", exact: true }).click();
  await page.locator("#scout-first-name").fill("Parker");
  await page.locator("#scout-last-name").fill("Lowe");
  if (freshProfile) await page.getByRole("checkbox", { name: "Start at the Youth Desk and plan my own week" }).check();
  else await page.getByRole("radio", { name: /^Plan the week yourself/ }).locator("..").click();
  await page.getByRole("button", { name: /Projection Specialist/ }).click();
  await page.getByRole("button", { name: "Customize scout first" }).click();
  const seedField = page.getByLabel("World Seed", { exact: true });
  for (let index = 0; index < 5 && !(await seedField.isVisible()); index++)
    await page.getByRole("button", { name: "Continue", exact: true }).click();
  await seedField.fill(seed);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Begin Career", exact: true }).click();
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
