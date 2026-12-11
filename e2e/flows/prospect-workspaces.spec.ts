import AxeBuilder from "@axe-core/playwright";
import type { Observation } from "../../src/engine/core/types";
import { expect, test } from "../fixtures";

test("archive and comparison retain their origin when reviewing a retired prospect", async ({ gamePage, page }) => {
  await gamePage.goto();
  await gamePage.injectMidGameState("youth");
  const name = await page.evaluate(() => {
    const store = (window as any).__GAME_STORE__;
    const state = store.getState().gameState;
    const players = { ...state.players };
    const [retired, active] = Object.values(players).filter((p: any) => p.clubId).slice(0, 2) as
      { id: string; firstName: string; lastName: string; clubId: string }[];
    delete players[retired.id];
    store.setState({ gameState: {
      ...state, players, retiredPlayers: { ...state.retiredPlayers, [retired.id]: retired },
      retiredPlayerIds: [...state.retiredPlayerIds, retired.id], watchlist: [retired.id, active.id],
    }, comparisonPlayerIds: [retired.id, active.id] });
    return [retired.firstName, retired.lastName].join(" ");
  });
  await gamePage.navigateTo("youthScouting");
  await page.getByRole("navigation", { name: "Prospect workspaces" })
    .getByRole("button", { name: "Scouted archive" }).click();
  const archive = page.getByRole("region", { name: "Scouted archive workspace" });
  await archive.getByRole("combobox", { name: "Status", exact: true }).selectOption("Retired");
  await archive.getByRole("button", { name, exact: true }).click();
  await expect(page.getByRole("heading", { name: "Career record" })).toBeVisible();
  await expect(page.getByText("Player actions & contacts", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Find Match|Tap Network|Plan next action|Write Report/i, includeHidden: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Review saved evidence" }).click();
  await expect(page.getByRole("tabpanel", { name: "Evidence" })).toBeVisible();
  await page.getByRole("button", { name: "Back to Scouted Archive" }).click();
  await expect(archive).toBeVisible();
  await archive.getByRole("button", { name: "Compare selected (2/3)", exact: true }).click();
  const comparison = page.getByRole("region", { name: "Player comparison workspace" });
  await comparison.getByRole("button", { name, exact: true }).click();
  await expect(page.getByRole("button", { name: "Back to Player Comparison" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(comparison.getByRole("button", { name, exact: true })).toBeVisible();
  await expect(comparison.getByText("2 of 3 prospects selected")).toBeVisible();
});

test("three known prospects can be tagged, filtered and compared before a report exists", async ({ gamePage, page }, testInfo) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await gamePage.goto();
  await gamePage.injectMidGameState("youth");
  const { names, position, firstId } = await page.evaluate(() => {
    const store = (window as any).__GAME_STORE__;
    const state = store.getState().gameState;
    const players = Object.values(state.players).slice(0, 5) as { id: string; firstName: string; lastName: string; position: string }[];
    const observations = Object.fromEntries(players.slice(0, 4).map((p, i) => {
      const id = `prospect-ledger-${i}`;
      const observation: Observation = { id, playerId: p.id, scoutId: state.scout.id, season: 1, week: 4 + i,
        context: "liveMatch", notes: [`Watch ${i + 1} field note`], flaggedMoments: [],
        attributeReadings: [{ attribute: i === 2 ? "shooting" : "passing", perceivedValue: 12 + i, confidence: 0.65, observationCount: 1, rangeLow: 10 + i, rangeHigh: 14 + i }] };
      return [id, observation];
    }));
    store.setState({ gameState: { ...state, observations, reports: {}, watchlist: [], watchlistTags: {}, watchlistNotes: {} }, comparisonPlayerIds: [] });
    return { names: players.map((p) => `${p.firstName} ${p.lastName}`), position: players[0].position, firstId: players[0].id };
  });
  await gamePage.navigateTo("youthScouting");
  const nav = page.getByRole("navigation", { name: "Prospect workspaces" });
  await nav.getByRole("button", { name: "Scouted archive" }).click();
  const archive = page.getByRole("region", { name: "Scouted archive workspace" });
  const search = archive.getByRole("searchbox", { name: "Search prospects" });
  await archive.getByRole("combobox", { name: "Status", exact: true }).selectOption("Signed");
  await archive.getByRole("combobox", { name: "Sort by", exact: true }).selectOption("age");
  await archive.getByRole("combobox", { name: "Then by", exact: true }).selectOption("name");
  await search.fill(names[4]);
  await expect(archive.getByRole("button", { name: names[4], exact: true })).toHaveCount(0);
  for (const name of names.slice(0, 3)) {
    await search.fill(name);
    await archive.getByRole("checkbox", { name: `Compare ${name}`, exact: true }).check();
  }
  await search.fill(names[3]);
  await expect(archive.getByRole("checkbox", { name: `Compare ${names[3]}`, exact: true })).toBeDisabled();
  await search.fill(names[0]);
  await archive.getByRole("button", { name: names[0], exact: true }).click();
  await expect(page.getByRole("heading", { name: names[0], exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add to watchlist", exact: true }).click();
  await page.getByRole("button", { name: /View watchlist|On Watchlist/i }).click();
  const board = page.getByRole("region", { name: "Watchlist workspace" });
  const watchedRow = board.getByRole("row").filter({ has: page.getByRole("button", { name: names[0], exact: true }) });
  await expect(watchedRow).toContainText("1 observation");
  await expect(watchedRow).toContainText("0 saved cues · 0 reports");
  await board.getByRole("button", { name: `Edit watchlist entry for ${names[0]}` }).click();
  const editor = board.getByRole("form", { name: `Edit watchlist entry for ${names[0]}` });
  await editor.getByRole("combobox", { name: "Watchlist tag", exact: true }).selectOption("readyToPitch");
  await editor.getByLabel("Scouting note").fill("Check the first touch under pressure.");
  await editor.getByRole("button", { name: "Save entry" }).click();
  await expect(board.getByText("Check the first touch under pressure.")).toBeVisible();
  await board.locator("summary").filter({ hasText: "Shadow squad" }).click();
  const firstChoice = board.getByRole("combobox", { name: `${position} first choice`, exact: true });
  await firstChoice.selectOption(firstId);
  await expect(firstChoice).toHaveValue(firstId);
  await board.locator("summary").filter({ hasText: "Shadow squad" }).click();
  await board.getByRole("combobox", { name: "Tag", exact: true }).selectOption("tooRisky");
  await expect(board.getByText("No prospects match these filters.")).toBeVisible();
  await board.getByRole("combobox", { name: "Tag", exact: true }).selectOption("readyToPitch");
  await expect(board.getByRole("button", { name: names[0], exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("watchlist-desktop.png") });
  const boardScan = await new AxeBuilder({ page }).include('[data-tutorial-id="prospect-ledger"]').analyze();
  expect(boardScan.violations.map((v) => v.id)).toEqual([]);
  await board.getByRole("button", { name: "Compare selected (3/3)", exact: true }).click();
  const comparison = page.getByRole("region", { name: "Player comparison workspace" });
  const table = comparison.getByRole("table");
  const passing = table.getByRole("rowheader", { name: "Passing" }).locator("..");
  await expect(passing).toContainText("10–14");
  await expect(passing).toContainText("11–15");
  await expect(passing).toContainText("Unobserved");
  await expect(table.getByRole("rowheader", { name: "Reports filed" }).locator("..").getByRole("cell")).toHaveText(["0", "0", "0"]);
  await expect(comparison).toContainText("Check the first touch under pressure.");
  await page.screenshot({ path: testInfo.outputPath("comparison-desktop.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: testInfo.outputPath("comparison-phone.png") });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const scan = await new AxeBuilder({ page }).include('[data-tutorial-id="prospect-comparison"]').analyze();
  expect(scan.violations.map((v) => ({ id: v.id, targets: v.nodes.map((node) => node.target) }))).toEqual([]);
  await comparison.getByRole("button", { name: `Remove ${names[1]} from comparison` }).click();
  await expect(comparison.getByText("2 of 3 prospects selected")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(nav.getByRole("button", { name: "Working cases" })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("button", { name: "Scouted archive" }).click();
  const firstResult = archive.getByRole("table", { name: "Scouted prospects" }).getByRole("row").nth(1);
  await expect(firstResult).toBeInViewport();
  const filters = archive.getByRole("button", { name: /^Filters/ });
  await expect(filters).toHaveAttribute("aria-expanded", "false");
  await filters.click();
  await archive.getByRole("combobox", { name: "Tag", exact: true }).selectOption("readyToPitch");
  await filters.click();
  await expect(filters).toHaveAccessibleName("Filters (1)");
  await expect(archive.getByRole("button", { name: names[0], exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("archive-phone.png") });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const archiveScan = await new AxeBuilder({ page }).include('[data-tutorial-id="prospect-ledger"]').analyze();
  expect(archiveScan.violations.map((v) => v.id)).toEqual([]);
  await nav.getByRole("button", { name: "Watchlist", exact: true }).click();
  await board.locator("summary").filter({ hasText: "Shadow squad" }).click();
  await expect(firstChoice).toHaveValue(firstId);
});
