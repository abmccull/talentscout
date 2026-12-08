import { test, expect } from "../fixtures";
import type { useGameStore } from "../../src/stores/gameStore";

test.describe("Calendar Screen", () => {
  test.beforeEach(async ({ gamePage }) => {
    await gamePage.goto();
    await gamePage.injectState({
      currentWeek: 5,
      scout: { careerTier: 1, primarySpecialization: "youth" },
    });
  });

  test("calendar renders with weekly schedule", async ({ gamePage }) => {
    await gamePage.navigateTo("calendar");
    await gamePage.page.waitForTimeout(500);

    const screen = await gamePage.getCurrentScreen();
    expect(screen).toBe("calendar");

    const content = await gamePage.page.innerText("body");
    expect(content.length).toBeGreaterThan(50);

    gamePage.expectNoConsoleErrors();
  });

  test("calendar has day slots", async ({ gamePage }) => {
    await gamePage.navigateTo("calendar");
    await gamePage.page.waitForTimeout(500);

    const itinerary = gamePage.page.locator('[data-tutorial-id="calendar-grid"]');
    await expect(itinerary).toBeVisible();
    const openDay = /^(?:mon|tue|wed|thu|fri|sat|sun) open day — choose work$/i;
    await expect(itinerary.getByRole("button", { name: openDay })).toHaveCount(7);
    await expect(gamePage.page.getByRole("button", { name: openDay })).toHaveCount(7);
  });

  test("Planner puts the itinerary before the collapsed desk policy", async ({ gamePage }) => {
    await gamePage.navigateTo("calendar");

    const itinerary = gamePage.page.locator('[data-tutorial-id="calendar-grid"]');
    const policyPanel = gamePage.page.getByTestId("weekly-strategy-panel");
    const stanceCard = gamePage.page.getByTestId("weekly-stance-card");
    await expect(itinerary).toBeVisible();
    await expect(stanceCard).toBeVisible();
    await expect(policyPanel).toBeVisible();
    const careerPressure = stanceCard.getByTestId("planner-career-pressure");
    await expect(careerPressure).toBeVisible();
    await expect(careerPressure).toContainText(/this week's pressure/i);
    await expect(careerPressure).toHaveAttribute("data-career-fingerprint", /.+/);

    const itineraryComesFirst = await itinerary.evaluate((element, policyTestId) => {
      const policy = document.querySelector(`[data-testid="${policyTestId}"]`);
      return !!policy && !!(element.compareDocumentPosition(policy) & Node.DOCUMENT_POSITION_FOLLOWING);
    }, "weekly-strategy-panel");
    expect(itineraryComesFirst).toBe(true);

    const policyControl = policyPanel.locator("summary");
    await expect(policyControl).toContainText("Change desk policy");
    await expect(policyControl).toContainText(/how your desk prioritizes work/i);
    await expect(policyPanel.getByRole("radio", { name: /Chase an edge/i })).toBeHidden();

    await policyControl.focus();
    await gamePage.page.keyboard.press("Enter");
    await expect(policyPanel).toHaveAttribute("open", "");
    await expect(policyPanel.getByRole("radio", { name: /Chase an edge/i })).toBeVisible();
  });

  test("advance week button exists on calendar", async ({ gamePage }) => {
    await gamePage.navigateTo("calendar");
    await gamePage.page.waitForTimeout(500);

    // Look for various possible advance button texts
    const advanceBtn = gamePage.page.locator(
      'button:has-text("Advance"), button:has-text("End Week"), button:has-text("Next Week"), button:has-text("Advance Week")',
    );
    const count = await advanceBtn.count();
    expect(count).toBeGreaterThan(0);
  });

  test("Planner keeps one decision expanded and schedules a common activity in two actions", async ({ gamePage }) => {
    await gamePage.navigateTo("calendar");

    const itinerary = gamePage.page.locator('[data-tutorial-id="calendar-grid"]');
    await expect(itinerary).toBeVisible();
    await expect(itinerary.getByRole("heading", { name: "Your seven days", exact: true })).toBeVisible();

    const schoolMatch = gamePage.page.locator("article").filter({
      has: gamePage.page.getByRole("heading", { name: "School Match", exact: true }),
    }).first();
    await schoolMatch.getByRole("button", { name: /^Choose Day for School Match$/ }).click();

    await expect(gamePage.page.getByTestId("planner-compare-tray")).toContainText("School Match");
    await expect(schoolMatch.getByText("What this context reveals")).toBeVisible();
    await expect(schoolMatch.getByText(/^Tradeoff:/)).toBeVisible();
    await expect(gamePage.page.locator('article button[aria-expanded="true"]')).toHaveCount(1);

    await gamePage.page.getByRole("button", { name: "Place School Match on mon" }).click();

    await expect(itinerary.getByRole("status")).toContainText(/School Match scheduled for/i);

    const mondayActivity = await gamePage.page.evaluate(() => {
      const state = (window as any).__GAME_STORE__.getState().gameState;
      return state?.schedule.activities[0]?.type ?? null;
    });
    expect(mondayActivity).toBe("schoolMatch");
    await expect(gamePage.page.locator('article button[aria-expanded="true"]')).toHaveCount(0);
  });

  test("Planner exposes compact opportunity categories on mobile", async ({ gamePage }) => {
    await gamePage.page.setViewportSize({ width: 390, height: 844 });
    await gamePage.setScreen("calendar");

    const itinerary = gamePage.page.locator('[data-tutorial-id="calendar-grid"]');
    await expect(itinerary).toBeVisible();
    await expect(itinerary.getByRole("button", { name: /mon open day/i })).toBeVisible();

    const mobileTrigger = gamePage.page.getByTestId("planner-mobile-opportunities-trigger");
    await expect(mobileTrigger).toBeVisible();
    await expect(mobileTrigger).toContainText("Choose the next live call");

    await mobileTrigger.click();
    const mobileSheet = gamePage.page.getByRole("dialog", {
      name: "Choose an opportunity",
    });
    await expect(mobileSheet).toBeVisible();

    const mobileSchoolMatch = mobileSheet.locator("article").filter({
      has: gamePage.page.getByRole("heading", { name: "School Match", exact: true }),
    }).first();
    await mobileSchoolMatch.getByRole("button", { name: /^Choose Day for School Match$/ }).click();
    await expect(mobileSheet).toBeHidden();
    await expect(gamePage.page.getByTestId("planner-compare-tray")).toContainText("School Match");
    await expect(gamePage.page.getByRole("button", { name: "Place School Match on mon" })).toBeVisible();

    const monday = itinerary.getByRole("button", { name: "Place School Match on mon" });
    const tuesday = itinerary.getByRole("button", { name: "Place School Match on tue" });
    await monday.focus();
    await monday.press("ArrowRight");
    await expect(tuesday).toBeFocused();
    await expect(tuesday).toBeInViewport({ ratio: 0.95 });
    await expect.poll(() => tuesday.evaluate(button => {
      const box = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    })).toBe(true);
    await gamePage.page.keyboard.press("Enter");
    await expect(itinerary.getByRole("status")).toContainText(/School Match scheduled for Tue/i);

    const overflow = await gamePage.page.evaluate(() => ({
      document: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      main: (() => {
        const main = document.querySelector("#game-main");
        return main ? main.scrollWidth - main.clientWidth : 0;
      })(),
    }));
    expect(overflow.document).toBeLessThanOrEqual(1);
    expect(overflow.main).toBeLessThanOrEqual(1);
  });

  test("Planner reflows filtered fixtures and keeps keyboard focus at 200% text size", async ({ gamePage }) => {
    const { page } = gamePage;
    const fixture = await page.evaluate(() => {
      // Use genuine week fixtures. The E2E bridge supplies the First Team
      // specialization even when the candidate is the Youth-only edition.
      const store = (window as Window & { __GAME_STORE__?: typeof useGameStore }).__GAME_STORE__;
      const state = store?.getState().gameState;
      if (!store || !state) throw new Error("Planner test needs an initialized E2E game");
      const fixtures = Object.values(state.fixtures);
      const available = fixtures.filter((fixture) => fixture.week === state.currentWeek && !fixture.played);
      const [first, second] = new Map(available.map((fixture) => [fixture.leagueId, fixture])).values();
      if (!first || !second) throw new Error("Planner filter fixture needs two generated leagues");
      store.setState({gameState: {
        ...state,
        scout: { ...state.scout, primarySpecialization: "firstTeam" },
        fixtures: Object.fromEntries([first, second, ...fixtures.filter((fixture) => fixture.id !== first.id && fixture.id !== second.id)]
          .map((fixture) => [fixture.id, fixture])),
      }});
      return {
        leagueId: second.leagueId,
        league: state.leagues[second.leagueId].name,
        matchup: `${state.clubs[second.homeClubId].name} vs ${state.clubs[second.awayClubId].name}`,
        fixtureId: second.id,
      };
    });
    await page.setViewportSize({ width: 320, height: 844 });
    await page.evaluate(() => document.documentElement.style.fontSize = "32px");
    await gamePage.setScreen("calendar");

    const trigger = page.getByTestId("planner-mobile-opportunities-trigger");
    await trigger.click();
    const sheet = page.getByRole("dialog", { name: "Choose an opportunity", exact: true });
    const title = sheet.getByRole("heading", { name: "Choose an opportunity" });
    await expect(title).toBeVisible();
    expect(await title.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    })).toBe(true);
    const tabs = sheet.getByRole("tablist", { name: "Opportunity categories" });
    const scouting = tabs.getByRole("tab", { name: /Scouting & First Team/ });
    await scouting.focus();
    await scouting.press("ArrowRight");
    await expect(tabs.getByRole("tab", { selected: true })).not.toHaveText(/Scouting & First Team/);
    await expect(tabs.getByRole("tab", { selected: true })).toBeFocused();
    await page.keyboard.press("Home");
    await expect(scouting).toBeFocused();
    await expect(scouting).toHaveAttribute("aria-selected", "true");
    expect(await tabs.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);

    const league = sheet.getByRole("combobox", { name: "Match league" });
    await league.focus();
    await league.selectOption(fixture.leagueId);
    await expect(league).toBeFocused();
    await expect(sheet.getByRole("status")).toHaveText(`1 match · ${fixture.league}`);
    const choice = sheet.getByRole("button", { name: /^Choose Day for Attend Match:/ });
    await expect(choice).toHaveCount(1);
    await expect(choice).toHaveAccessibleName(`Choose Day for Attend Match: ${fixture.matchup}`);
    const matchDescription = choice.getByText(fixture.matchup, { exact: false });
    const descriptionBounds = await matchDescription.evaluate((element) => ({
      width: element.clientWidth,
      overflow: element.scrollWidth - element.clientWidth,
    }));
    expect(descriptionBounds.width).toBeGreaterThan(150);
    expect(descriptionBounds.overflow).toBeLessThanOrEqual(1);
    await choice.click();
    await expect(sheet).toBeHidden();

    await trigger.click();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(page.getByTestId("planner-compare-tray")).toContainText(fixture.matchup);
    const monday = page.getByRole("button", { name: "Place Attend Match on mon" });
    await monday.focus();
    await expect(monday).toBeInViewport({ ratio: 0.95 });
    await monday.press("Enter");
    await expect(page.locator('[data-tutorial-id="calendar-grid"]').getByRole("status")).toContainText(/Attend Match scheduled for Mon/i);
    await expect.poll(() => gamePage.getGameStateValue("schedule.activities.0.targetId")).toBe(fixture.fixtureId);

    // The large-text desktop board must also fit beside the navigation pane.
    await page.setViewportSize({ width: 1024, height: 900 });
    const board = page.locator('[data-tutorial-id="calendar-activities"]');
    await expect(board.getByRole("combobox", { name: "Match league" })).toHaveValue(fixture.leagueId);
    expect(await page.locator("#game-main").evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    gamePage.expectNoConsoleErrors();
  });
});
