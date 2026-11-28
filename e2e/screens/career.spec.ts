import type { useGameStore } from "../../src/stores/gameStore";
type GameWindow = Window & { __GAME_STORE__: typeof useGameStore };
import { dismissCareerMomentOverlays, test, expect } from "../fixtures";

test.describe("Career Screen", () => {
  test("a signed prospect's profile opens Planner with that player ready to schedule", async ({ gamePage }) => {
    await gamePage.goto();
    await gamePage.injectLateGameState("youth");
    const page = gamePage.page;
    const playerId = await page.evaluate(() => {
      const api = (window as unknown as GameWindow).__GAME_STORE__;
      const state = api.getState().gameState!;
      const signed = Object.values(state.players).find(player => state.clubs[player.clubId]);
      if (!signed) throw new Error("Expected a signed player in this career");
      api.setState({ gameState: { ...state, scout: { ...state.scout, fatigue: 0 },
        schedule: { ...state.schedule, activities: Array(7).fill(null) } } });
      api.getState().selectPlayer(signed.id);
      api.getState().setScreen("playerProfile");
      return signed.id;
    });
    await gamePage.waitForScreen("playerProfile");
    await dismissCareerMomentOverlays(page).catch(() => {});
    await page.getByText("Player actions & contacts", { exact: true }).click();
    await expect(page.getByRole("button", { name: "Find Match" })).toHaveCount(0);
    await page.getByRole("button", { name: "Schedule Follow-Up", exact: true }).click();
    await gamePage.waitForScreen("calendar");
    await page.getByRole("button", { name: /^Place Follow-Up Session on /i }).first().click();
    const bookedPlayer = await page.evaluate(() =>
      (window as unknown as GameWindow).__GAME_STORE__.getState().gameState!.schedule.activities.find(activity => activity?.type === "followUpSession")?.targetId);
    expect(bookedPlayer).toBe(playerId);
    gamePage.expectNoConsoleErrors();
  });

  test("youth career opens on the command bridge workspace", async ({ gamePage }) => {
    await gamePage.goto();
    await gamePage.injectLateGameState("youth");

    await gamePage.setScreen("career");
    await dismissCareerMomentOverlays(gamePage.page).catch(() => {});
    await gamePage.page.waitForTimeout(500);

    await expect(gamePage.page.getByTestId("career-command-bridge")).toBeVisible();
    await expect(
      gamePage.page.getByTestId("career-command-bridge").getByRole("heading", { level: 1, name: "Test Scout" }),
    ).toBeVisible();

    for (const [label, screen] of [["Discoveries", "discoveries"], ["Hall of Fame", "hallOfFame"]]) {
      await gamePage.page.getByRole("tab", { name: "Track Record" }).click();
      await gamePage.page.getByTestId("career-record-drilldowns").getByRole("button", { name: new RegExp(label) }).click();
      await gamePage.waitForScreen(screen);
      await gamePage.setScreen("career");
    }

    gamePage.expectNoConsoleErrors();
  });
});
