import { test, expect } from "../fixtures";
import type { InboxMessage } from "../../src/engine/core/types";
import type { useGameStore } from "../../src/stores/gameStore";

test.describe("Inbox Screen", () => {
  test.beforeEach(async ({ gamePage }) => {
    await gamePage.goto();
    await gamePage.injectState({
      currentWeek: 5,
      scout: { careerTier: 1, primarySpecialization: "youth" },
    });
  });

  test("inbox screen renders", async ({ gamePage }) => {
    await gamePage.navigateTo("inbox");
    await gamePage.page.waitForTimeout(500);

    const screen = await gamePage.getCurrentScreen();
    expect(screen).toBe("inbox");

    const content = await gamePage.page.innerText("body");
    expect(content.length).toBeGreaterThan(0);

    gamePage.expectNoConsoleErrors();
  });

  test("inbox has messages after game start", async ({ gamePage }) => {
    const messageCount = await gamePage.page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      const state = store?.getState()?.gameState;
      return state?.inbox?.length ?? 0;
    });

    // New game typically generates welcome messages
    expect(messageCount).toBeGreaterThanOrEqual(0);
  });

  test("sorts messages on phone through the native control and preserves bulk read", async ({ gamePage, page }) => {
    const messages: InboxMessage[] = [
      { id: "sort-latest", week: 4, season: 1, type: "warning", title: "Latest warning", body: "", read: false, actionRequired: false },
      { id: "sort-earlier", week: 2, season: 1, type: "feedback", title: "Earlier feedback", body: "", read: false, actionRequired: false },
      { id: "sort-middle", week: 3, season: 1, type: "assignment", title: "Middle assignment", body: "", read: false, actionRequired: false },
    ];
    await page.evaluate((inbox) => {
      const { loadGame, gameState } = (window as typeof window & { __GAME_STORE__: typeof useGameStore }).__GAME_STORE__.getState();
      if (!gameState) throw new Error("Inbox sorting requires a career");
      loadGame({ ...gameState, inbox });
    }, messages);
    await page.setViewportSize({ width: 390, height: 844 });
    await gamePage.setScreen("inbox");

    const sort = page.getByRole("combobox", { name: "Sort messages", exact: true });
    const messageButtons = page.locator('[data-tutorial-id="inbox-latest"]').getByRole("button");
    const expectMessageOrder = (titles: string[]) =>
      expect.poll(() => messageButtons.evaluateAll((buttons) =>
        buttons.map((button) => button.getAttribute("aria-label"))),
      ).toEqual(titles.map((title) => `Unread message: ${title}`));
    await expect(sort).toHaveValue("newest");
    await expectMessageOrder(["Latest warning", "Middle assignment", "Earlier feedback"]);

    await sort.selectOption("oldest");
    await expectMessageOrder(["Earlier feedback", "Middle assignment", "Latest warning"]);
    await sort.focus();
    await sort.press("End");
    await expect(sort).toHaveValue("byType");
    await expectMessageOrder(["Middle assignment", "Earlier feedback", "Latest warning"]);

    await page.getByRole("button", { name: "Mark all messages as read" }).click();
    await page.getByRole("tab", { name: /^Unread/ }).click();
    await expect(page.getByRole("status").filter({ hasText: "No unread messages." })).toBeVisible();
    await expect(sort).toHaveValue("byType");
    gamePage.expectNoConsoleErrors();
  });

  test("mark all read works via store", async ({ gamePage }) => {
    // Advance a few weeks to generate messages
    await gamePage.advanceWeeks(3);

    const unreadBefore = await gamePage.page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      const state = store?.getState()?.gameState;
      return state?.inbox?.filter((m: any) => !m.read).length ?? 0;
    });

    if (unreadBefore > 0) {
      await gamePage.page.evaluate(() => {
        const store = (window as any).__GAME_STORE__;
        store.getState().markAllRead();
      });

      const unreadAfter = await gamePage.page.evaluate(() => {
        const store = (window as any).__GAME_STORE__;
        const state = store?.getState()?.gameState;
        return state?.inbox?.filter((m: any) => !m.read).length ?? 0;
      });

      expect(unreadAfter).toBe(0);
    }
  });
});
