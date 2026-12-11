import { test, expect } from "../fixtures";
import { SPECIALIZATIONS, SELECTORS } from "../helpers/selectors";

const youthEarlyAccess = process.env.NEXT_PUBLIC_YOUTH_EARLY_ACCESS !== "false";
const specializationsUnderTest = youthEarlyAccess
  ? (["youth"] as const)
  : SPECIALIZATIONS;

test.describe("New Game Wizard", () => {
  test.setTimeout(90_000);

  test.beforeEach(async ({ gamePage }) => {
    await gamePage.goto();
  });

  test("main menu uses the active entry point label", async ({ gamePage }) => {
    await expect(gamePage.page.locator(SELECTORS.newGameButton).first()).toBeVisible();

    if (youthEarlyAccess) {
      await expect(
        gamePage.page.getByRole("button", { name: /^Scenarios$/ }),
      ).toHaveCount(0);
    }
  });

  for (const specialization of specializationsUnderTest) {
    test(`complete wizard with ${specialization} specialization`, async ({ gamePage }) => {
      const expectedScreen = !youthEarlyAccess && specialization === "youth" ? "observation" : "dashboard";
      await gamePage.startNewGame({
        firstName: "E2E",
        lastName: `${specialization}Tester`,
        specialization,
        expectedScreen,
      });

      expect(await gamePage.getCurrentScreen()).toBe(expectedScreen);
      expect(await gamePage.getSpecialization()).toBe(specialization);
      expect(await gamePage.getGameStateValue("scout.firstName")).toBe("E2E");

      if (youthEarlyAccess) {
        expect(await gamePage.getGameStateValue("scout.currentClubId")).toBeFalsy();
        expect(await gamePage.getGameStateValue("scout.salary")).toBe(0);
        expect(await gamePage.getGameStateValue("runManifest.originId")).toBe("academy-apprentice");
        expect(await gamePage.getGameStateValue("runManifest.flawId")).toBe("stubborn-convictions");
        expect(await gamePage.getGameStateValue("runManifest.doctrineIds.0")).toBe("evidence-first");
      }

      gamePage.expectNoConsoleErrors();
    });
  }

  test("scout card pre-fills a default name, randomizes cleanly, and keeps launch enabled", async ({ gamePage }) => {
    const custom = gamePage.page.getByRole("button", { name: "Custom Setup", exact: true });
    if (await custom.isVisible({ timeout: 1_000 }).catch(() => false)) {
      await custom.click();
    } else {
      await gamePage.page.locator(SELECTORS.newGameButton).first().click();
    }

    const scoutNameInput = gamePage.page.getByRole("textbox", { name: "Scout Name" });
    const submitButton = gamePage.page.getByRole("button", {
      name: /Open Scouting Desk|Follow the New Lead|Start My Career/i,
    });
    await expect(scoutNameInput).toBeVisible();
    const initialName = await scoutNameInput.inputValue();
    expect(initialName.trim().length).toBeGreaterThan(2);
    await gamePage.page.getByRole("button", { name: "Randomize scout name" }).click();
    const randomizedName = await scoutNameInput.inputValue();
    expect(randomizedName).not.toBe(initialName);
    await expect(submitButton).toBeEnabled();
  });

  test("scouting instinct presets toggle cleanly and advanced options expose seed and difficulty", async ({ gamePage }) => {
    const custom = gamePage.page.getByRole("button", { name: "Custom Setup", exact: true });
    if (await custom.isVisible({ timeout: 1_000 }).catch(() => false)) {
      await custom.click();
    } else {
      await gamePage.page.locator(SELECTORS.newGameButton).first().click();
    }

    const eyePreset = gamePage.page.getByRole("button", { name: /Eye for Talent/i });
    const pitchPreset = gamePage.page.getByRole("button", { name: /Pitchside Instinct/i });
    await expect(eyePreset).toHaveAttribute("aria-pressed", "true");
    await pitchPreset.click();
    await expect(pitchPreset).toHaveAttribute("aria-pressed", "true");
    await expect(eyePreset).toHaveAttribute("aria-pressed", "false");

    const advancedSummary = gamePage.page.locator("summary").filter({ hasText: /Advanced & Veteran Options/i });
    await advancedSummary.click();
    await expect(gamePage.page.locator("#custom-difficulty")).toBeVisible();
    await expect(gamePage.page.locator("#custom-seed")).toBeVisible();
  });

  test("play-first Start Career opens the incoming scout tip for a fresh player", async ({ gamePage }) => {
    test.skip(!youthEarlyAccess, "Play-first cold open belongs to Youth Early Access");
    await gamePage.page.evaluate(() => {
      localStorage.removeItem("talentscout_player_experience");
      localStorage.removeItem("talentscout_tutorial");
    });
    await gamePage.page.reload({ waitUntil: "domcontentloaded" });
    const skip = gamePage.page.getByRole("button", { name: /Skip intro|Skip/i });
    if (await skip.isVisible({ timeout: 1_500 }).catch(() => false)) {
      await skip.click();
    }
    await gamePage.page.getByRole("button", { name: /Start Career/i }).click();
    await expect(gamePage.page.getByText(/Incoming Scout Tip/i)).toBeVisible();
    await expect(gamePage.page.getByRole("button", { name: /Head to the Touchline/i })).toBeEnabled();
  });
});
