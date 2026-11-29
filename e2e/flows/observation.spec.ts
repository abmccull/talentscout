import { test, expect } from "../fixtures";

const IS_YOUTH_EARLY_ACCESS = process.env.NEXT_PUBLIC_YOUTH_EARLY_ACCESS !== "false";

test.describe("Planned full-game fixture and match observation flow", () => {
  test.skip(
    IS_YOUTH_EARLY_ACCESS,
    "Fixture-browser and match-control observation are planned full-game systems; Youth EA uses the contextual Planner observation loop.",
  );
  test.beforeEach(async ({ gamePage }) => {
    await gamePage.goto();
    await gamePage.injectMidGameState("firstTeam");
  });

  test("fixture browser shows available fixtures", async ({ gamePage }) => {
    await gamePage.navigateTo("fixtureBrowser");
    await gamePage.page.waitForTimeout(500);

    const screen = await gamePage.getCurrentScreen();
    expect(screen).toBe("fixtureBrowser");

    // Should have content rendered
    const content = await gamePage.page.innerText("body");
    expect(content.length).toBeGreaterThan(100);

    gamePage.expectNoConsoleErrors();
  });

  test("schedules a first-team match, watches it and returns to the calendar", async ({ gamePage }) => {
    const page = gamePage.page;
    await page.locator('[data-tutorial-id="nav-fixtureBrowser"]').click();
    await page.getByRole("spinbutton", { name: /Minimum fixture week/ }).fill("20");
    await page.getByRole("spinbutton", { name: /Maximum fixture week/ }).fill("20");
    await page.getByRole("button", { name: "Schedule", exact: true }).first().click();
    await expect(page.getByText("Scheduled", { exact: true }).first()).toBeVisible();
    await page.locator('[data-tutorial-id="nav-calendar"]').click();
    await page.getByRole("button", { name: "Advance Week", exact: true }).click();
    await page.getByRole("button", { name: "Advance", exact: true }).click();
    const match = page.locator('[data-game-screen="match"]');
    await expect(match).toBeVisible();
    const next = match.getByRole("button", { name: "Next Phase", exact: true });
    const finish = match.getByRole("button", { name: "End Match", exact: true });
    for (let phase = 0; phase < 18 && !await finish.isVisible(); phase++) await next.click();
    await finish.click();
    const summary = page.locator('[data-game-screen="matchSummary"]');
    await expect(summary).toBeVisible();
    await summary.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.locator('[data-game-screen="calendar"]')).toBeVisible();
    gamePage.expectNoConsoleErrors();
  });

  test("observation session can be started via store", async ({ gamePage }) => {
    // Check for players in the database
    const hasPlayers = await gamePage.page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      const state = store?.getState()?.gameState;
      return state && Object.keys(state.players).length > 0;
    });

    if (hasPlayers) {
      // Start an observation session
      await gamePage.page.evaluate(() => {
        const store = (window as any).__GAME_STORE__;
        const state = store.getState().gameState;
        const players = Object.values(state.players).slice(0, 3) as any[];
        const pool = players.map((p: any) => ({
          playerId: p.id,
          name: `${p.firstName} ${p.lastName}`,
          position: p.position ?? "Forward",
        }));

        store.getState().startObservationSession(
          "matchAttendance",
          pool,
          pool[0].playerId,
        );
      });

      await gamePage.page.waitForTimeout(500);

      const screen = await gamePage.getCurrentScreen();
      expect(screen).toBe("observation");

      // Verify observation screen renders
      const content = await gamePage.page.innerText("body");
      expect(content.length).toBeGreaterThan(50);

      gamePage.expectNoConsoleErrors();
    }
  });

  test("observation screen has focus controls", async ({ gamePage }) => {
    // Start session via store
    const started = await gamePage.page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      const state = store.getState().gameState;
      if (!state || Object.keys(state.players).length === 0) return false;

      const players = Object.values(state.players).slice(0, 3) as any[];
      const pool = players.map((p: any) => ({
        playerId: p.id,
        name: `${p.firstName} ${p.lastName}`,
        position: p.position ?? "Forward",
      }));

      store.getState().startObservationSession("matchAttendance", pool, pool[0].playerId);
      return true;
    });

    if (started) {
      await gamePage.page.waitForTimeout(500);

      // Check for focus-related UI elements
      const hasSessionUI = await gamePage.page.evaluate(() => {
        const store = (window as any).__GAME_STORE__;
        return store.getState().activeSession !== null;
      });

      expect(hasSessionUI).toBe(true);
    }
  });
});
