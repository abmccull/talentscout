import { expect, test } from "../fixtures";
import { readNativeSave } from "../helpers/native-save";
import type { Page } from "@playwright/test";
import type { GameState, SeasonEventType } from "../../src/engine/core/types";
import type { useGameStore } from "../../src/stores/gameStore";

type GameWindow = Window & { __GAME_STORE__: typeof useGameStore };

async function loadBeforeGeneratedEvent(page: Page, type: SeasonEventType, withCase = false) {
  return page.evaluate(({ type, withCase }) => {
    const store = (window as unknown as GameWindow).__GAME_STORE__;
    const state = store.getState().gameState!;
    const event = state.seasonEvents.find((candidate) => candidate.type === type)!;
    const currentWeek = event.startWeek - 1;
    const player = withCase ? Object.values(state.players)[0] : undefined;
    const contact = withCase ? Object.values(state.contacts)[0] : undefined;
    if (withCase && (!player || !contact)) throw new Error("Context test needs a known player and contact");
    store.getState().loadGame({
      ...state,
      ...(player && contact && {
        reports: { ...state.reports, "context-test-file": {
          id: "context-test-file", scoutId: state.scout.id, playerId: player.id,
          submittedWeek: currentWeek, submittedSeason: state.currentSeason, recommendedAction: "inviteForTrial",
          forecastWatchSourceIds: ["first-test-watch", "second-test-watch"],
        } as GameState["reports"][string] },
        contacts: { [contact.id]: { ...contact, trustLevel: 60, knownPlayerIds: [player.id] } },
      }),
      currentWeek,
      schedule: {
        week: currentWeek,
        season: state.currentSeason,
        activities: Array(7).fill(null),
        completed: false,
      },
    });
    return {
      id: event.id, week: event.startWeek, endsAt: event.endWeek,
      playerName: player ? `${player.firstName} ${player.lastName}` : "",
      contactName: contact?.name ?? "", contactId: contact?.id ?? "",
    };
  }, { type, withCase });
}

async function enterEventWeek(page: Page) {
  await page.evaluate(async () => {
    const store = (window as unknown as GameWindow).__GAME_STORE__;
    store.getState().startWeekSimulation();
    await store.getState().fastForwardWeek();
  });
}

test("a generated season decision fits a short phone and records the selected choice", async ({ gamePage, page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await gamePage.goto();
  await gamePage.injectState();
  const target = await loadBeforeGeneratedEvent(page, "earlySeasonAssessment");
  await enterEventWeek(page);
  await gamePage.dismissBlockingDialogs();
  await gamePage.setScreen("dashboard");
  await page.addStyleTag({ content: "html { font-size: 32px; }" });
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe("32px");

  const open = page.getByRole("button", { name: "Choose how to handle Early Season Assessment" });
  const dialog = page.getByRole("dialog", { name: "Early Season Assessment" });
  const defer = dialog.getByRole("button", { name: "Decide later" });
  const choice = dialog.getByRole("button", { name: "Defend your scouting calls", exact: true });
  await open.press("Enter");
  await expect(defer).toBeFocused();
  await expect(dialog).toContainText(`Choose before you advance Week ${target.endsAt}`);
  await expect(dialog).toContainText("If you skip this choice, the usual calendar effect applies");
  await expect(choice).toHaveAccessibleDescription(/No cash cost/);
  const geometry = await dialog.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return { left: box.left, top: box.top, right: box.right, bottom: box.bottom,
      scrollWidth: element.scrollWidth, clientWidth: element.clientWidth };
  });
  expect(geometry.left).toBeGreaterThanOrEqual(0);
  expect(geometry.top).toBeGreaterThanOrEqual(0);
  expect(geometry.right).toBeLessThanOrEqual(320);
  expect(geometry.bottom).toBeLessThanOrEqual(568);
  expect(geometry.scrollWidth).toBe(geometry.clientWidth);
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: "Keep time for an evidence check", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(defer).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();

  await open.press("Enter");
  await choice.press("Enter");
  await expect(dialog).toBeHidden();
  const receipt = page.getByRole("region", { name: /^Season (timeline|decisions)$/ }).getByRole("status")
    .filter({ hasText: "Choice recorded: Defend your scouting calls" });
  await expect(receipt).toBeFocused();
  await expect(open).toHaveCount(0);
  await expect.poll(async () => {
    const save = await readNativeSave(page, 0, ["seasonEvents"]);
    return (save?.state as Partial<GameState> | undefined)?.seasonEvents?.find(({ id }) => id === target.id)?.resolved;
  }, { timeout: 20_000 }).toBe(true);
});

test("Inbox names the case and contact and protects a paid commitment", async ({ gamePage, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gamePage.goto();
  await gamePage.injectState();
  const target = await loadBeforeGeneratedEvent(page, "midSeasonReview", true);
  await enterEventWeek(page);
  await gamePage.dismissBlockingDialogs();
  await gamePage.setScreen("inbox");

  const notice = page.getByRole("button", { name: /message: Mid-Season Review — Choice available/i });
  await page.getByRole("tab", { name: /^Unread/ }).click();
  await expect(notice).toBeVisible();
  await notice.click();
  await expect(page.getByText(`Choose before you advance Week ${target.endsAt}.`, { exact: true })).toBeVisible();
  const context = page.getByRole("list", { name: "What shapes these choices" });
  await expect(context).toContainText(target.playerName);
  await expect(context).toContainText(target.contactName);
  await expect(context).toContainText("2 distinct watch sources");
  const pay = page.getByRole("button", { name: "Hire a second reader · £90", exact: true });
  await expect(pay).toHaveAccessibleDescription(/£90 paid when you choose/);
  async function setTestBalance(balance: number) {
    await page.evaluate((balance) => {
      const store = (window as unknown as GameWindow).__GAME_STORE__;
      const state = store.getState().gameState!;
      store.setState({ gameState: { ...state, finances: { ...state.finances!, balance } } });
    }, balance);
  }
  await setTestBalance(89);
  await expect(pay).toBeDisabled();
  await expect(pay).toHaveAccessibleDescription(/Insufficient cash/);
  await setTestBalance(100);
  await expect(page.getByText(/Monthly costs( at opening)? £/)).toBeVisible();
  await expect(pay).toBeEnabled();
  await expect(pay).toHaveAccessibleDescription(/leaves less cash than one month/);
  await setTestBalance(500);
  await expect(pay).toBeEnabled();
  await pay.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Choice recorded: Hire a second reader" })).toBeFocused();
  expect(await gamePage.getGameStateValue("finances.balance")).toBe(410);
  await expect(page.getByRole("status").filter({ hasText: "Choice recorded: Hire a second reader" }))
    .toContainText(`${target.contactName}'s trust changed by -1`);
  await expect(page.getByRole("button", { name: /message: Mid-Season Review — Choice recorded/i })).toBeVisible();
});
