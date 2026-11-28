import { readFile } from "node:fs/promises";
import { test, expect } from "../fixtures";

async function openMainMenu(gamePage: import("../fixtures").GamePage) {
  await gamePage.goto();
  const skipIntro = gamePage.page.getByRole("button", { name: "Skip intro" });
  if (await skipIntro.isVisible({ timeout: 500 }).catch(() => false)) {
    await skipIntro.click();
  }
  await expect(gamePage.page.getByTestId("main-menu-actions")).toBeVisible();
}

test.describe("Main menu settings", () => {
  test("can import and reset a country pack before starting a career", async ({ gamePage }) => {
    await openMainMenu(gamePage);
    const page = gamePage.page;
    await page.getByTestId("main-menu-settings").click();
    await expect(page.getByRole("heading", { name: "Data Mods" })).toBeVisible();
    const [download] = await Promise.all([
      page.waitForEvent("download"), page.getByRole("button", { name: "Export Game Data" }).click(),
    ]);
    const path = await download.path();
    if (!path) throw new Error("Game data export did not produce a file");
    const exported = JSON.parse(await readFile(path, "utf8"));
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"), page.getByRole("button", { name: "Import Custom Data" }).click(),
    ]);
    await chooser.setFiles({ name: "england.json", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ england: exported.england })) });
    await expect(page.getByRole("status").filter({ hasText: "Imported 1 country" })).toBeVisible();
    await page.getByRole("button", { name: "Reset to Default" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Reset to default data" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Reset to Default" })).toHaveCount(0);
  });

  test("opens a real settings menu before a career starts", async ({ gamePage }) => {
    await openMainMenu(gamePage);

    await gamePage.page.getByTestId("main-menu-settings").click();
    await gamePage.waitForScreen("settings");
    await expect(gamePage.page.getByTestId("settings-screen")).toBeVisible();
    await expect(gamePage.page.getByTestId("settings-preferences")).toBeVisible();
    await expect(gamePage.page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();

    await expect(gamePage.page.getByRole("tab", { name: "Audio" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(gamePage.page.getByLabel("Mute all audio")).toBeVisible();
    await expect(gamePage.page.getByLabel("Master volume")).toBeVisible();

    await gamePage.page.getByRole("tab", { name: "Graphics" }).click();
    await expect(gamePage.page.getByRole("tab", { name: "Graphics" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(gamePage.page.getByText("Interface scale")).toBeVisible();
    await expect(gamePage.page.getByLabel("Toggle fullscreen")).toBeVisible();

    await gamePage.page.getByRole("radiogroup", { name: "fontSize" }).getByText("Large", { exact: true }).click();
    await expect(gamePage.page.locator("html")).toHaveClass(/font-large/);

    await gamePage.page.getByRole("tab", { name: "Gameplay" }).click();
    await expect(gamePage.page.getByLabel("Toggle auto-play week simulation")).toBeVisible();
    await expect(gamePage.page.getByLabel("Toggle confirm before advancing week")).toBeVisible();
    await expect(gamePage.page.getByText("Simulation speed")).toHaveCount(0);
    await expect(gamePage.page.getByText("Notifications")).toHaveCount(0);
    await expect(gamePage.page.getByText("Keyboard shortcuts")).toHaveCount(0);

    await gamePage.page.getByRole("tab", { name: "Accessibility" }).click();
    await expect(gamePage.page.getByLabel("Toggle reduced motion")).toBeVisible();
    await expect(gamePage.page.getByRole("combobox", { name: "Safer colors" })).toBeVisible();

    await gamePage.page.getByRole("button", { name: "Back to main menu" }).click();
    await gamePage.waitForScreen("mainMenu");
    await expect(gamePage.page.getByTestId("main-menu-actions")).toBeVisible();
  });
});
