import { test, expect } from "../fixtures";

test.describe("Reports Screen", () => {
  test("youth reports opens on the accountability-first workspace", async ({ gamePage }) => {
    await gamePage.goto();
    await gamePage.injectLateGameState("youth");

    await gamePage.setScreen("reportHistory");
    await gamePage.page.waitForTimeout(500);

    await expect(gamePage.page.getByTestId("reports-command-deck")).toBeVisible();
    await expect(gamePage.page.getByTestId("reports-comparison-tray")).toHaveCount(0);
    await expect(gamePage.page.getByRole("heading", { name: "Your first report starts with a player." })).toBeVisible();
    await gamePage.page.getByRole("button", { name: "Plan a scouting visit" }).click();
    await gamePage.waitForScreen("calendar");

    gamePage.expectNoConsoleErrors();
  });
});
