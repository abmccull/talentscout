import { markNamedFieldAccount } from "../helpers/fieldwork";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { dismissCareerMomentOverlays, expect, test, type GamePage } from "../fixtures";
import type { useGameStore } from "../../src/stores/gameStore";

type GameWindow = Window & { __GAME_STORE__: typeof useGameStore };
const viewport = { width: 1920, height: 1080 };

async function scheduleVisits(gamePage: GamePage) {
  await gamePage.page.evaluate(() => {
    const api = (window as unknown as GameWindow).__GAME_STORE__.getState();
    api.scheduleActivity({ type: "schoolMatch", slots: 1, description: "Watch a school match" }, 0);
    api.scheduleActivity({ type: "academyTrialDay", slots: 1, description: "Assess academy trialists" }, 3);
  });
}

async function discoverProspects(gamePage: GamePage) {
  await gamePage.navigateTo("calendar");
  await scheduleVisits(gamePage);
  await gamePage.page.evaluate(async () => {
    const store = (window as unknown as GameWindow).__GAME_STORE__;
    store.getState().startWeekSimulation();
    await store.getState().fastForwardWeek();
  });
  const retry = gamePage.page.getByRole("button", { name: "Retry Week" });
  if (await retry.isVisible()) await retry.click();
  await expect.poll(() => gamePage.getGameStateValue("currentWeek"), { timeout: 45_000 }).toBe(2);
  const known = await gamePage.page.evaluate(() => {
    const state = (window as unknown as GameWindow).__GAME_STORE__.getState().gameState!;
    return Object.values(state.unsignedYouth)
      .filter(youth => youth.discoveredBy.includes(state.scout.id))
      .map(youth => ({ id: youth.player.id, name: youth.player.firstName + " " + youth.player.lastName }));
  });
  expect(known.length, "Visits must introduce real generated youth").toBeGreaterThan(0);
  await dismissCareerMomentOverlays(gamePage.page);
  return known;
}

async function openFirstWitness(gamePage: GamePage) {
  const page = gamePage.page;
  await page.goto("/play");
  await page.getByRole("button", { name: "Start Youth Scout Career", exact: true }).click();
  await page.locator("#scout-first-name").fill("Maya");
  await page.locator("#scout-last-name").fill("Reed");
  await page.getByRole("button", { name: /Projection Specialist/ }).click();
  await page.getByRole("button", { name: "Take the call", exact: true }).click();
  await page.getByRole("button", { name: "Watch the match", exact: true }).click();
  const reader = page.getByTestId("fieldwork-reader");
  const { account } = await markNamedFieldAccount(page);
  await expect(reader.getByRole("complementary", { name: "Your scouting notebook" })).toContainText(account);
  return { reader, account };
}

async function hideMentorHelp(gamePage: GamePage) {
  const hideHelp = gamePage.page.getByRole("button", { name: "Hide mentor help" });
  if (await hideHelp.isVisible()) await hideHelp.click();
}

async function capture(gamePage: GamePage, fileName: string) {
  const page = gamePage.page;
  await dismissCareerMomentOverlays(page);
  // Toasts can expire between a visibility check and a click. Wait for the
  // actual notification queue to drain before recording this viewport.
  await expect(page.getByRole("button", { name: "Dismiss achievement notification" }))
    .toHaveCount(0, { timeout: 30_000 });
  await page.evaluate(async () => {
    await document.fonts.ready;
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  });
  await expect.poll(() => page.evaluate(() => [...document.images].every(image => {
    const rect = image.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0 || rect.bottom <= 0 || rect.top >= innerHeight
      || rect.right <= 0 || rect.left >= innerWidth) return true;
    return image.complete && image.naturalWidth > 0;
  })), { message: "Visible images must finish loading before capture" }).toBe(true);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(page.viewportSize()).toEqual(viewport);
  gamePage.expectNoConsoleErrors();
  const directory = process.env.STEAM_SCREENSHOT_DIR || test.info().outputDir;
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: path.join(directory, fileName), animations: "disabled", caret: "hide" });
}

test.describe("Steam store screenshot capture", () => {
  test.setTimeout(120_000);

  test.beforeEach(async ({ gamePage }, testInfo) => {
    await gamePage.page.setViewportSize(viewport);
    await gamePage.page.emulateMedia({ reducedMotion: "reduce" });
    if (testInfo.title === "02–03 Live Observation and Report Writer") return;
    await gamePage.goto();
    // Each shot starts from the same generated career. The scout works independently,
    // as in Youth Early Access. No names, dialogue or branding are painted onto captures.
    await gamePage.injectState({
      scout: { firstName: "Maya", lastName: "Reed", primarySpecialization: "youth" },
      countries: ["england", "brazil", "spain"],
    });
  });

  test("01 Scouting Desk", async ({ gamePage }) => {
    await discoverProspects(gamePage);
    await gamePage.setScreen("dashboard");
    await expect(gamePage.page.getByRole("heading", { name: "The scouting desk" })).toBeVisible();
    await expect(gamePage.page.getByTestId("desk-week-status")).toBeVisible();
    await capture(gamePage, "01-dashboard.png");
  });

  test("02–03 Live Observation and Report Writer", async ({ gamePage }) => {
    const page = gamePage.page;
    const { reader, account } = await openFirstWitness(gamePage);
    await expect(reader.getByTestId("fieldwork-finish")).toBeVisible();
    const showArea = reader.getByRole("button", { name: "Show pitch area" });
    if (await showArea.isVisible()) await showArea.click();
    await hideMentorHelp(gamePage);
    await capture(gamePage, "02-observation.png");

    await reader.getByTestId("fieldwork-finish").click();
    await page.getByRole("button", { name: /Keep the name private/ }).click();
    await gamePage.waitForScreen("reportWriter");
    await expect(page.getByRole("heading", { name: "Write Scouting Report" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Saved evidence" })).toContainText(account);
    await hideMentorHelp(gamePage);
    await capture(gamePage, "03-report-writer.png");
  });

  test("04 Prospects", async ({ gamePage }) => {
    const known = await discoverProspects(gamePage);
    await gamePage.setScreen("youthScouting");
    await expect(gamePage.page.getByRole("heading", { name: "Prospects", exact: true })).toBeVisible();
    await expect(gamePage.page.getByText(known[0].name, { exact: true }).first()).toBeVisible();
    await capture(gamePage, "04-prospects.png");
  });

  test("05 World Map", async ({ gamePage }) => {
    await gamePage.setScreen("internationalView");
    await expect(gamePage.page.getByTestId("open-world-outlook")).toBeVisible();
    await gamePage.page.getByText("Map key & local knowledge", { exact: true }).click();
    await capture(gamePage, "05-world-map.png");
  });

  test("06 Rivals", async ({ gamePage }) => {
    await gamePage.setScreen("rivals");
    await expect(gamePage.page.getByRole("heading", { name: "Rival Scouts", exact: true })).toBeVisible();
    await expect(gamePage.page.getByTestId("rival-operations-network")).toBeVisible();
    await capture(gamePage, "06-rivals.png");
  });

  test("07 Career", async ({ gamePage }) => {
    await discoverProspects(gamePage);
    await gamePage.setScreen("career");
    const page = gamePage.page;
    await expect(page.getByTestId("career-command-bridge").getByRole("heading", { level: 1, name: "Maya Reed" })).toBeVisible();
    await page.getByRole("tab", { name: "Development" }).click();
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      document.querySelector("#game-main")?.scrollTo(0, 0);
    });
    await capture(gamePage, "07-career-progression.png");
  });

  test("08 Calendar", async ({ gamePage }) => {
    await scheduleVisits(gamePage);
    await gamePage.setScreen("calendar");
    const itinerary = gamePage.page.locator('[data-tutorial-id="calendar-grid"]');
    await expect(itinerary).toBeVisible();
    await expect(itinerary.getByRole("button", { name: /Remove (?:Grassroots|School) match from Mon/i })).toBeVisible();
    await expect(itinerary.getByRole("button", { name: /Remove Academy trial from Thu/i })).toBeVisible();
    await capture(gamePage, "08-calendar.png");
  });
});
