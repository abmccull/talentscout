import type { Page } from "@playwright/test";
import type { useGameStore } from "../../src/stores/gameStore";
import { expect, GamePage, test } from "../fixtures";
import { readNativeSave } from "../helpers/native-save";

type BridgeWindow = Window & { __GAME_STORE__: typeof useGameStore };

const reading = "Watch whether the covering player checks the far-side runner.";
const nextTest = "Compare the same movement after a switch of play.";

async function bookReferenceFixture(game: GamePage) {
  await game.goto();
  const fixture = await game.page.evaluate(async () => {
    const bridge = (window as unknown as BridgeWindow).__GAME_STORE__;
    await bridge.getState().startNewGame({
      scoutFirstName: "Casey", scoutLastName: "Ward", scoutAge: 32,
      worldSeed: "standing-fixture-week", specialization: "youth", difficulty: "normal",
      skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
      selectedCountries: ["england"], startingCountry: "england", openingMode: "desk",
    });
    const state = bridge.getState().gameState!;
    bridge.setState({ gameState: { ...state, scout: { ...state.scout, primarySpecialization: "firstTeam" } } });
    const fixture = Object.values(state.fixtures).find(entry => !entry.continentalHostCountry
      && !entry.played && entry.week === state.currentWeek && (entry.season ?? state.currentSeason) === state.currentSeason
      && state.clubs[entry.homeClubId] && state.clubs[entry.awayClubId]);
    if (!fixture || !bridge.getState().scheduleMatch(fixture.id)) {
      throw new Error("The reference fixture could not be booked");
    }
    return { id: fixture.id, week: state.currentWeek };
  });
  await game.dismissBlockingDialogs();
  await game.navigateTo("calendar");
  await expect(game.page.getByRole("heading", { name: "Planner", exact: true })).toBeVisible();
  await expect(game.page.getByRole("checkbox", { name: "Stop for this visit", exact: true }).first()).toBeChecked();
  return fixture;
}

async function fixtureState(page: Page, fixtureId: string) {
  return page.evaluate(id => {
    const { activeMatch, currentScreen, gameState, weeklyTransactionError } =
      (window as unknown as BridgeWindow).__GAME_STORE__.getState();
    const fixture = gameState!.fixtures[id];
    return {
      week: gameState!.currentWeek, activeFixture: activeMatch?.fixtureId ?? null, screen: currentScreen,
      played: fixture.played, score: [fixture.homeGoals, fixture.awayGoals],
      marked: fixture.fieldworkAccount?.marks.length ?? 0, weeklyTransactionError,
      authoredObservations: Object.values(gameState!.observations).filter(observation =>
        observation.matchId === id && observation.fieldworkMarkIds?.length),
    };
  }, fixtureId);
}

test("standing instructions settle the same fixture that a personal visit interrupts and documents", async ({ gamePage, page, browser, baseURL }, testInfo) => {
  test.skip(process.env.NEXT_PUBLIC_YOUTH_EARLY_ACCESS !== "false", "Official fixture attendance belongs to the full edition");
  const fixture = await bookReferenceFixture(gamePage);
  const continueWeek = (surface: Page) => surface.getByRole("button", { name: "Continue to next decision", exact: true });

  const attended = await test.step("Attend and review the saved firsthand account", async () => {
    await continueWeek(page).click();
    const reader = page.getByRole("region", { name: "Match visit", exact: true });
    await expect(reader).toBeVisible();
    expect(await fixtureState(page, fixture.id)).toMatchObject({
      week: fixture.week, activeFixture: fixture.id, screen: "match", played: false, authoredObservations: [],
    });

    const mark = reader.getByRole("button", { name: /^Mark .+ at [0-9]+ minutes$/ }).first();
    const nextPhase = reader.getByRole("button", { name: "Next Phase", exact: true });
    while (!await mark.isVisible() && await nextPhase.isVisible()) await nextPhase.click();
    await expect(mark).toBeVisible();
    const label = await mark.getAttribute("aria-label");
    const subject = label?.match(/^Mark (.+) at [0-9]+ minutes$/)?.[1];
    if (!subject) throw new Error("The reference fixture left no named firsthand account");
    await mark.click();
    await expect(reader.getByRole("status")).toHaveText("1 observation marked");
    await reader.getByText("Add your reading", { exact: true }).click();
    await reader.getByLabel("What did you make of it?").fill(reading);
    await reader.getByLabel("What would you look for next?").fill(nextTest);
    await reader.getByRole("button", { name: "Save reading", exact: true }).click();
    await expect(reader.getByRole("button", { name: "Reading saved", exact: true })).toBeDisabled();
    await reader.getByRole("button", { name: /^(Finish visit now|End Match)$/ }).click();

    const summary = page.locator('[data-game-screen="matchSummary"]');
    await expect(summary.getByText(`Your reading · ${reading}`, { exact: true })).toBeVisible();
    await expect(summary.getByText(`Next visit · ${nextTest}`, { exact: true })).toBeVisible();
    const attended = await fixtureState(page, fixture.id);
    expect(attended).toMatchObject({ week: fixture.week, played: true,
      marked: 1, weeklyTransactionError: null });
    expect(attended.authoredObservations).toHaveLength(1);
    const observation = attended.authoredObservations[0];
    expect(observation.notes).toEqual(expect.arrayContaining([`Your reading · ${reading}`, `Next visit · ${nextTest}`]));
    await expect.poll(async () => (await readNativeSave(page, 0, ["fixtures", "observations"]))
      ?.state.observations[observation.id]?.fieldworkMarkIds).toEqual(observation.fieldworkMarkIds);
    await page.screenshot({ path: testInfo.outputPath("personal-visit-notebook.png") });

    const players = summary.getByRole("region", { name: "Observed players" });
    await expect(players.getByText(subject, { exact: true })).toBeVisible();
    await players.getByRole("button", { name: "View Profile", exact: true }).click();
    const player = page.locator('[data-game-screen="playerProfile"]');
    const playerHeading = player.getByRole("heading", { name: subject, exact: true });
    await expect(playerHeading).toBeVisible();
    await player.getByRole("tab", { name: "Evidence", exact: true }).click();
    const evidence = player.getByRole("tabpanel", { name: "Evidence", exact: true });
    await expect(evidence.getByRole("heading", { name: "Evidence Board", exact: true })).toBeVisible();
    await expect(evidence.getByText(observation.notes[0], { exact: true }).first()).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("player-review-evidence.png") });

    await player.getByRole("region", { name: "Current scouting judgment" })
      .getByRole("button", { name: /^(File Report|Write the report)$/i }).click();
    const writer = page.locator('[data-game-screen="reportWriter"]');
    await expect(writer.getByRole("heading", { name: "Write Scouting Report", exact: true })).toBeVisible();
    await expect(writer.locator("header").getByText(subject, { exact: true })).toBeVisible();
    await writer.getByRole("button", { name: "Back to player profile", exact: true }).click();
    await expect(playerHeading).toBeVisible();
    gamePage.expectNoConsoleErrors();
    return attended;
  });

  await test.step("Delegate the same two-day booking and settle the ordinary week", async () => {
    const delegatedContext = await browser.newContext({ baseURL });
    try {
      const delegatedPage = await delegatedContext.newPage();
      const delegatedGame = new GamePage(delegatedPage);
      expect(await bookReferenceFixture(delegatedGame)).toEqual(fixture);
      const preference = delegatedPage.getByRole("checkbox", { name: "Stop for this visit", exact: true });
      await expect(preference).toHaveCount(1);
      await preference.uncheck();
      expect(await delegatedPage.evaluate(id => {
        const { schedule } = (window as unknown as BridgeWindow).__GAME_STORE__.getState().gameState!;
        return schedule.activities.filter(slot => slot?.targetId === id).map(slot => slot?.attendPersonally);
      }, fixture.id)).toEqual([false, false]);
      await continueWeek(delegatedPage).click();
      const weekSummary = delegatedPage.getByRole("dialog", { name: "Week Summary", exact: true });
      await expect(weekSummary).toBeVisible({ timeout: 45_000 });
      const delegated = await fixtureState(delegatedPage, fixture.id);
      expect(delegated).toMatchObject({ week: fixture.week + 1, activeFixture: null, played: true,
        marked: 0, authoredObservations: [], weeklyTransactionError: null });
      expect(delegated.score.every(Number.isInteger)).toBe(true);
      expect(delegated.score).toEqual(attended.score);
      await delegatedPage.screenshot({ path: testInfo.outputPath("delegated-week-summary.png") });
      delegatedGame.expectNoConsoleErrors();
    } finally {
      await delegatedContext.close();
    }
  });
});
