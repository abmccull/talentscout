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

  test("Planner finds and books fixtures beyond the first five at 200% text size", async ({ gamePage }) => {
    const { page } = gamePage;
    const fixture = await page.evaluate(() => {
      // Use genuine week fixtures. The E2E bridge supplies the First Team
      // specialization even when the candidate is the Youth-only edition.
      const store = (window as Window & { __GAME_STORE__?: typeof useGameStore }).__GAME_STORE__;
      const state = store?.getState().gameState;
      if (!store || !state) throw new Error("Planner test needs an initialized E2E game");
      const available = Object.values(state.fixtures).filter((fixture) =>
        fixture.week === state.currentWeek && (fixture.season ?? state.currentSeason) === state.currentSeason && !fixture.played);
      const late = available.at(-1);
      if (!late || available.length <= 8 || available.slice(0, 5).some(fixture => fixture.leagueId === late.leagueId)) {
        throw new Error("Planner test needs a naturally offered league outside the first five fixtures");
      }
      store.setState({ gameState: {
        ...state,
        scout: { ...state.scout, primarySpecialization: "firstTeam" },
      } });
      return {
        leagueId: late.leagueId,
        league: state.leagues[late.leagueId].name,
        leagueMatches: available.filter(fixture => fixture.leagueId === late.leagueId).length,
        total: available.length,
        matchup: `${state.clubs[late.homeClubId].name} vs ${state.clubs[late.awayClubId].name}`,
        fixtureId: late.id,
      };
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await gamePage.setScreen("calendar");

    const trigger = page.getByTestId("planner-mobile-opportunities-trigger");
    await trigger.click();
    const sheet = page.getByRole("dialog", { name: "Choose an opportunity", exact: true });
    const fixtures = sheet.getByRole("button", { name: /^Choose Day for Attend Match:/ });
    await expect.poll(() => fixtures.evaluateAll((buttons) => buttons.filter((button) => {
      const article = button.closest("article");
      const scrollPanel = button.closest(".overflow-y-auto");
      if (!article || !scrollPanel || scrollPanel.scrollTop !== 0) return false;
      const bounds = article.getBoundingClientRect();
      const visible = scrollPanel.getBoundingClientRect();
      return bounds.top >= visible.top && bounds.bottom <= visible.bottom;
    }).length)).toBeGreaterThanOrEqual(2);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();

    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => document.documentElement.style.fontSize = "32px");
    await trigger.click();
    const title = sheet.getByRole("heading", { name: "Choose an opportunity" });
    await expect(title).toBeVisible();
    expect(await title.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    })).toBe(true);
    const tabs = sheet.getByRole("tablist", { name: "Opportunity categories" });
    const scouting = tabs.getByRole("tab", { name: /^Scouting\b/ });
    const networking = tabs.getByRole("tab", { name: /^Networking\b/ });
    await scouting.focus();
    await scouting.press("ArrowRight");
    await expect(networking).toHaveAttribute("aria-selected", "true");
    await expect(networking).toBeFocused();
    await page.keyboard.press("Home");
    await expect(scouting).toBeFocused();
    await expect(scouting).toHaveAttribute("aria-selected", "true");
    expect(await tabs.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);

    const status = sheet.getByRole("status");
    const nextMatches = sheet.getByRole("button", { name: "Next matches" });
    await expect(status).toHaveText(`Showing 1–8 of ${fixture.total} matches across all leagues`);
    await expect(fixtures).toHaveCount(8);
    await nextMatches.press("Enter");
    await expect(nextMatches).toBeFocused();
    await expect(status).toHaveText(`Showing 9–16 of ${fixture.total} matches across all leagues`);
    await expect(fixtures).toHaveCount(8);

    const league = sheet.getByRole("combobox", { name: "Match league" });
    await league.focus();
    await league.selectOption(fixture.leagueId);
    await expect(league).toBeFocused();
    await expect(status).toContainText(`${fixture.leagueMatches} matches · ${fixture.league}`);
    const search = sheet.getByRole("searchbox", { name: "Search matches" });
    await search.fill("no matching club");
    await expect(status).toHaveText(`No matches found · ${fixture.league}`);
    await expect(fixtures).toHaveCount(0);
    await search.fill(fixture.matchup.toUpperCase());
    await expect(search).toBeFocused();
    await expect(status).toHaveText(`1 match · ${fixture.league}`);
    await expect(fixtures).toHaveCount(1);
    const choice = sheet.getByRole("button", { name: `Choose Day for Attend Match: ${fixture.matchup}`, exact: true });
    await expect(choice).toBeEnabled();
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
    await expect(board.getByRole("searchbox", { name: "Search matches" })).toHaveValue(fixture.matchup.toUpperCase());
    await expect(board.getByRole("status")).toHaveText(`No matches found · ${fixture.league}`);
    expect(await page.locator("#game-main").evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    gamePage.expectNoConsoleErrors();
  });

  test("Planner explains host-country travel and then exposes the Wednesday window", async ({ gamePage, page }) => {
    const match = await page.evaluate(() => {
      const store = (window as Window & { __GAME_STORE__?: typeof useGameStore }).__GAME_STORE__;
      const state = store?.getState().gameState;
      if (!store || !state) throw new Error("Planner test needs an initialized E2E game");
      const fixture = Object.values(state.fixtures).find((candidate) =>
        candidate.week === state.currentWeek && candidate.season === state.currentSeason && !candidate.played);
      if (!fixture) throw new Error("Planner test needs a current fixture");
      store.setState({ gameState: {
        ...state,
        scout: { ...state.scout, primarySpecialization: "firstTeam", homeCountry: "england" },
        fixtures: { ...state.fixtures, [fixture.id]: { ...fixture, continentalHostCountry: "germany" } },
      } });
      return `${state.clubs[fixture.homeClubId].name} vs ${state.clubs[fixture.awayClubId].name}`;
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await gamePage.setScreen("calendar");
    await page.getByTestId("planner-mobile-opportunities-trigger").click();
    const sheet = page.getByRole("dialog", { name: "Choose an opportunity", exact: true });
    await sheet.getByRole("searchbox", { name: "Search matches" }).fill(match);
    const blocked = sheet.getByRole("button", { name: `Attend Match: ${match} unavailable. Travel to the host country to attend.` });
    await expect(blocked).toBeDisabled();
    await expect(blocked.getByText("Travel required", { exact: true })).toBeVisible();

    await page.evaluate(() => {
      const store = (window as Window & { __GAME_STORE__?: typeof useGameStore }).__GAME_STORE__;
      const state = store?.getState().gameState;
      if (!store || !state) throw new Error("Planner test needs an initialized E2E game");
      store.setState({ gameState: {
        ...state,
        scout: {
          ...state.scout,
          travelBooking: {
            destinationCountry: "germany",
            departureSeason: state.currentSeason, departureWeek: state.currentWeek,
            returnSeason: state.currentSeason, returnWeek: state.currentWeek + 1,
            isAbroad: true, cost: 0,
          },
        },
      } });
    });
    const available = sheet.getByRole("button", { name: `Choose Day for Attend Match: ${match}`, exact: true });
    await expect(available).toBeEnabled();
    await expect(available.getByText("Open Wed only", { exact: true })).toBeVisible();
    gamePage.expectNoConsoleErrors();
  });
});
