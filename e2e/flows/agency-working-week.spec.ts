import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Page, TestInfo } from "@playwright/test";
import type { GameState } from "../../src/engine/core/types";
import { expect, test, GamePage } from "../fixtures";
import { readNativeSave } from "../helpers/native-save";

const seed = "agency-generalist-week";
const control = process.env.AGENCY_CONTROL_BUILD === "1";
test.beforeEach(({ page }) => { page.setDefaultTimeout(15_000); });

async function receipt(testInfo: TestInfo, name: string, data: string | Buffer, contentType: string) {
  await testInfo.attach(name, { body: data, contentType });
  const destination = process.env.AGENCY_EVIDENCE_DIR;
  if (!destination) return;
  await mkdir(destination, { recursive: true });
  await writeFile(path.join(destination, name), data);
}

async function startAtDesk(gamePage: GamePage) {
  const { page } = gamePage;
  // The returning-scout option becomes available after dismissing onboarding.
  // Build the world through the same wizard and opening selector as a player.
  await gamePage.goto();
  await page.getByRole("button", { name: "Start Youth Scout Career", exact: true }).click();
  await page.locator("#scout-first-name").fill("Parker");
  await page.locator("#scout-last-name").fill("Lowe");
  await page.getByRole("radio", { name: /^Plan the week yourself/ }).locator("..").click();
  await page.getByRole("button", { name: /Projection Specialist/ }).click();
  await page.getByRole("button", { name: "Customize scout first" }).click();
  const seedField = page.getByLabel("World Seed", { exact: true });
  for (let index = 0; index < 5 && !(await seedField.isVisible()); index++)
    await page.getByRole("button", { name: "Continue", exact: true }).click();
  await seedField.fill(seed);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Begin Career", exact: true }).click();
  await gamePage.waitForScreen("dashboard", 45_000);
}

async function bookSchool(gamePage: GamePage) {
  const { page } = gamePage;
  await gamePage.navigateTo("calendar");
  const card = page.locator("article").filter({ has: page.getByRole("heading", { name: "School Match", exact: true }) }).first();
  await card.getByRole("button", { name: /^Choose Day for School Match$/ }).click();
  await page.getByRole("button", { name: /^Place School Match on / }).and(page.locator(":enabled")).first().click();
  await expect(page.locator('[data-tutorial-id="calendar-grid"]').getByRole("status")).toContainText(/school match scheduled/i);
}

async function openBook(gamePage: GamePage) {
  await gamePage.navigateTo("dashboard");
  if (control) {
    await gamePage.navigateTo("youthScouting");
    await gamePage.page.getByRole("navigation", { name: "Prospect workspaces" }).getByRole("button", { name: "Scouted archive" }).click();
  } else {
    await gamePage.page.getByRole("button", { name: "Open prospect book", exact: true }).click();
  }
  await gamePage.waitForScreen("scoutedArchive");
  await expect(gamePage.page.getByRole("heading", { name: "Scouted archive", exact: true })).toBeVisible();
}

async function snapshot(page: Page) {
  return page.evaluate(() => {
    const state: GameState = (window as any).__GAME_STORE__.getState().gameState;
    const locals = Object.values(state.unsignedYouth).filter(y => y.discoveredBy.includes(state.scout.id));
    const observed = Object.values(state.observations).filter(o => o.scoutId === state.scout.id);
    const reports = Object.values(state.reports).filter(r => r.scoutId === state.scout.id);
    return {
      week: state.currentWeek, season: state.currentSeason,
      identified: locals.map(y => y.player.id).sort(),
      observed: [...new Set(observed.map(o => o.playerId))].sort(),
      reports: reports.map(r => r.id).sort(),
      placementReports: Object.keys(state.placementReports).sort(),
      ratings: Object.fromEntries(Object.entries(state.privateProspectRatings ?? {}).map(([id, history]) => [id, history.length])),
      cash: state.finances?.balance, transactionCount: state.finances?.transactions.length,
      teamSheets: Object.values(state.fieldVisitRosters ?? {}).map(v => ({
        source: v.id, day: v.day, ground: v.groundName, names: v.playerIds,
      })),
    };
  });
}

async function reviewRecentObservations(page: Page, week: number) {
  const candidates = await page.evaluate((observedWeek) => {
    const state: GameState = (window as any).__GAME_STORE__.getState().gameState;
    const records = Object.values(state.observations).filter(o => o.week === observedWeek && o.scoutId === state.scout.id);
    const recent = new Map(records.map(o => [o.playerId, o.id]));
    return Object.values(state.unsignedYouth).filter(y => recent.has(y.player.id))
      .map(y => ({ id: y.player.id, name: y.player.firstName + " " + y.player.lastName, source: recent.get(y.player.id)! }))
      .sort((a, b) => (state.privateProspectRatings?.[a.id]?.length ?? 0) - (state.privateProspectRatings?.[b.id]?.length ?? 0))
      .slice(0, 2);
  }, week);
  for (const player of candidates) {
    await page.getByRole("button", { name: "Private rating for " + player.name, exact: true }).click();
    const form = page.getByRole("form", { name: "Private rating for " + player.name, exact: true });
    await form.getByRole("combobox", { name: "Rating source", exact: true }).selectOption("observation:" + player.source);
    await form.getByRole("combobox", { name: "Rating decision", exact: true }).selectOption("rate");
    await form.getByRole("combobox", { name: "Current level", exact: true }).selectOption("2");
    await form.getByRole("combobox", { name: "Potential", exact: true }).selectOption("3");
    const roles = form.getByRole("combobox", { name: "Projected role", exact: true });
    const role = await roles.locator("option").evaluateAll(values => values.map(value => (value as HTMLOptionElement).value).find(Boolean));
    await roles.selectOption(role!);
    await form.getByRole("combobox", { name: "Confidence", exact: true }).selectOption("low");
    await form.getByLabel("Reason for my read").fill("Week " + week + " field coverage. My grade is provisional until we see another opposition.");
    await form.getByRole("button", { name: "Save private rating" }).click();
    await expect(form.getByRole("status")).toContainText("Private rating saved");
  }
  return candidates.length;
}

test("consecutive agency weeks keep school bookings, independent income and known prospects available at the desk", async ({ gamePage, page }, testInfo) => {
  test.setTimeout(480_000);
  await startAtDesk(gamePage);
  const before = await snapshot(page);
  const weeks = [];
  const edition = control ? "control" : "candidate";
  for (let index = 0; index < 4; index++) {
    await bookSchool(gamePage);
    await gamePage.advanceCanonicalWeek();
    const week = await snapshot(page);
    expect(week.week).toBe(before.week + index + 1);
    if (index === 0) {
      await gamePage.navigateTo("dashboard");
      for (const [label, viewport] of [["desktop", { width: 1280, height: 800 }], ["compact", { width: 390, height: 844 }]] as const) {
        await page.setViewportSize(viewport);
        if (!control) await page.getByRole("button", { name: "Open prospect book", exact: true }).scrollIntoViewIfNeeded();
        await receipt(testInfo, edition + "-weekly-desk-" + label + ".png", await page.screenshot(), "image/png");
      }
      await page.setViewportSize({ width: 1280, height: 800 });
    }
    await openBook(gamePage);
    const table = page.getByRole("table", { name: "Scouted prospects" });
    await expect(table.getByRole("checkbox").first()).toBeVisible();
    const names = await table.getByRole("checkbox").evaluateAll(inputs => inputs.map(input => input.getAttribute("aria-label")?.replace(/^Compare /, "")));
    const gradesEntered = control ? 0 : await reviewRecentObservations(page, week.week - 1);
    weeks.push({ ...await snapshot(page), ledgerNames: names, gradesEntered });
  }
  const last = weeks.at(-1)!;
  expect(last.observed.length).toBeGreaterThan(0);
  expect(last.ledgerNames.length).toBeGreaterThan(1);
  if (!control) {
    expect(weeks.reduce((total, week) => total + week.gradesEntered, 0)).toBeGreaterThan(1);
    expect(last.reports).toEqual(before.reports);
    expect(last.placementReports).toEqual(before.placementReports);
  }
  await expect.poll(async () => (await readNativeSave(page, 0, ["currentWeek"]))?.state.currentWeek, { timeout: 30_000 }).toBe(last.week);
  await receipt(testInfo, edition + "-four-week-ui.json", JSON.stringify({ seed, before, weeks }, null, 2), "application/json");
  await receipt(testInfo, edition + "-prospect-book.png", await page.screenshot(), "image/png");
});

test("a scout rates two people privately, revises a grade, compares them and chooses what enters a report after reload", async ({ gamePage, page }, testInfo) => {
  test.skip(control, "Private prospect ratings are new in the candidate.");
  test.setTimeout(180_000);
  await startAtDesk(gamePage);
  await bookSchool(gamePage);
  await gamePage.advanceCanonicalWeek();
  await gamePage.navigateTo("dashboard");
  await receipt(testInfo, "working-desk-desktop.png", await page.screenshot(), "image/png");
  await openBook(gamePage);
  const before = await snapshot(page);
  const subject = await page.evaluate(() => {
    const state: GameState = (window as any).__GAME_STORE__.getState().gameState;
    const ids = new Set(Object.values(state.observations).filter(o => o.scoutId === state.scout.id).map(o => o.playerId));
    const known = Object.values(state.unsignedYouth).find(youth => ids.has(youth.player.id));
    if (!known) throw new Error("Booked school game should supply a source for an assessment");
    return { name: known.player.firstName + " " + known.player.lastName, id: known.player.id };
  });
  const openGrade = (name: string) => page.getByRole("button", { name: "Private rating for " + name, exact: true });
  const formFor = (name: string) => page.getByRole("form", { name: "Private rating for " + name, exact: true });
  const gradeHistory = async (id: string) => {
    const row = await readNativeSave(page, 0, ["privateProspectRatings"]);
    return (row?.state.privateProspectRatings as GameState["privateProspectRatings"])?.[id] ?? [];
  };
  const firstRead = "I want to see the next touch with a marker closer.";
  const secondRead = "The first touch merits a second viewing against stronger pressure.";
  await openGrade(subject.name).click();
  const form = formFor(subject.name);
  const track = page.getByRole("button", { name: "Track prospect", exact: true });
  await track.click();
  await expect(track).toHaveAttribute("aria-pressed", "true");
  const sourceChoice = form.getByRole("combobox", { name: "Rating source", exact: true });
  const sourceValue = await sourceChoice.locator('option[value^="observation:"]').first().getAttribute("value");
  expect(sourceValue).toBeTruthy();
  await sourceChoice.selectOption(sourceValue!);
  await form.getByRole("combobox", { name: "Rating decision", exact: true }).selectOption("rate");
  await form.getByRole("combobox", { name: "Current level", exact: true }).selectOption("2.5");
  await form.getByRole("combobox", { name: "Potential", exact: true }).selectOption("3.5");
  const role = form.getByRole("combobox", { name: "Projected role", exact: true });
  const firstRole = await role.locator("option").evaluateAll(options => options.map(option => (option as HTMLOptionElement).value).find(Boolean));
  expect(firstRole).toBeTruthy();
  await role.selectOption(firstRole!);
  await form.getByRole("combobox", { name: "Confidence", exact: true }).selectOption("low");
  await form.getByLabel("Reason for my read").fill(firstRead);
  await form.getByRole("button", { name: "Save private rating" }).click();
  await expect.poll(() => gradeHistory(subject.id), { timeout: 20_000 }).toMatchObject([{ decision: "rate", revision: 1, current: 2.5, potential: 3.5, reason: firstRead, source: { kind: "observation" } }]);
  if (!(await form.isVisible())) await openGrade(subject.name).click();
  await form.getByRole("combobox", { name: "Potential", exact: true }).selectOption("4");
  await form.getByLabel("Reason for my read").fill(secondRead);
  await form.getByRole("button", { name: "Save private rating" }).click();
  await expect.poll(() => gradeHistory(subject.id), { timeout: 20_000 }).toMatchObject([{ revision: 1, reason: firstRead }, { revision: 2, potential: 4, reason: secondRead }]);
  const compare = page.getByRole("table", { name: "Scouted prospects" }).getByRole("checkbox");
  const different = (await compare.evaluateAll(items => items.map(item => item.getAttribute("aria-label")!.replace(/^Compare /, ""))))
    .find(name => name !== subject.name);
  expect(different).toBeTruthy();
  await openGrade(different!).click();
  const other = formFor(different!);
  await other.getByRole("combobox", { name: "Rating decision", exact: true }).selectOption("hold");
  await other.getByLabel("Reason for my read").fill("Too little evidence for a rating.");
  await other.getByRole("button", { name: "Save private rating" }).click();
  const pass = page.getByRole("button", { name: "Pass for now", exact: true });
  await pass.click();
  await expect(pass).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("checkbox", { name: "Compare " + subject.name, exact: true }).check();
  await page.getByRole("checkbox", { name: "Compare " + different, exact: true }).check();
  await page.getByRole("navigation", { name: "Prospect workspaces" }).getByRole("button", { name: "Compare (2)" }).click();
  await expect(page.getByRole("heading", { name: "Player comparison" })).toBeVisible();
  for (const name of [subject.name, different!]) await expect(page.getByRole("button", { name: "Remove " + name + " from comparison" })).toBeVisible();
  const after = await snapshot(page);
  expect(after.reports).toEqual(before.reports);
  expect(after.placementReports).toEqual(before.placementReports);
  expect(after.cash).toBe(before.cash);
  await page.reload();
  await page.getByRole("button", { name: "Continue Career", exact: true }).click();
  await openBook(gamePage);
  await page.setViewportSize({ width: 390, height: 844 });
  await openGrade(subject.name).click();
  await expect(form.getByLabel("Reason for my read")).toHaveValue(secondRead);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  const note = form.getByLabel("Reason for my read");
  expect(await note.evaluate(element => element.getBoundingClientRect().width <= window.innerWidth - 16)).toBe(true);
  await form.getByLabel("Reason for my read").scrollIntoViewIfNeeded();
  await receipt(testInfo, "private-rating-compact.png", await page.screenshot(), "image/png");
  await page.setViewportSize({ width: 1280, height: 800 });
  await form.getByLabel("Reason for my read").scrollIntoViewIfNeeded();
  await receipt(testInfo, "private-rating-desktop.png", await page.screenshot(), "image/png");
  await page.getByRole("button", { name: "Prepare report", exact: true }).click();
  await gamePage.waitForScreen("reportWriter");
  await page.locator("summary").filter({ hasText: "Your private rating" }).click();
  await page.getByRole("button", { name: "Use private rating in draft", exact: true }).click();
  await expect(page.getByText("Rating added to draft", { exact: true })).toBeVisible();
  const final = await snapshot(page);
  expect(final.reports).toEqual(before.reports);
  expect(final.placementReports).toEqual(before.placementReports);
  await receipt(testInfo, "rating-to-report.json", JSON.stringify({ subject, different, history: await gradeHistory(subject.id), before, final }, null, 2), "application/json");
});

test("an unmarked live visit and a quick week preserve every eligible name from the same booked school match", async ({ browser, gamePage, page }, testInfo) => {
  test.skip(control, "The shared team-sheet record is new in the candidate.");
  test.setTimeout(180_000);
  await startAtDesk(gamePage);
  await bookSchool(gamePage);
  await expect.poll(async () => {
    const row = await readNativeSave(page, 0, ["schedule"]);
    const schedule = row?.state.schedule as GameState["schedule"] | undefined;
    return schedule?.activities.some(activity => activity?.type === "schoolMatch");
  }, { timeout: 20_000 }).toBe(true);
  const second = await browser.newContext({ storageState: await page.context().storageState({ indexedDB: true }) });
  try {
    const live = await second.newPage();
    live.setDefaultTimeout(15_000);
    await live.goto(page.url());
    await live.getByRole("button", { name: "Continue Career", exact: true }).click();
    const liveGame = new GamePage(live);
    await liveGame.navigateTo("calendar");
    await gamePage.advanceCanonicalWeek();
    await live.bringToFront();
    await liveGame.advanceCanonicalWeek({
      launchLiveSession: true,
      async watchSession(watch) {
        await watch.locator('[data-tutorial-id="observation-begin-session"]').click();
        const finish = watch.getByRole("button", { name: "Finish this visit", exact: true });
        await expect(finish).toBeVisible({ timeout: 25_000 });
        await finish.click();
        await expect(watch.getByText(/You left the visit without a personal observation/)).toBeVisible();
        const fieldSheet = watch.locator("summary").filter({ hasText: /^Field sheet/ });
        await fieldSheet.click();
        await receipt(testInfo, "unmarked-event-field-sheet.png", await watch.screenshot(), "image/png");
      },
    });
    const summary = await snapshot(page);
    const personally = await snapshot(live);
    expect(summary.teamSheets).toHaveLength(1);
    expect(summary.teamSheets[0].names.length).toBeGreaterThan(1);
    expect(personally.teamSheets).toEqual(summary.teamSheets);
    expect(personally.cash).toBe(summary.cash);
    expect(personally.reports).toEqual(summary.reports);
    expect(personally.placementReports).toEqual(summary.placementReports);
    expect(personally.observed).toHaveLength(0);
    expect(summary.observed.length).toBeGreaterThan(0);
    for (const [driver, branchPage] of [[gamePage, page], [liveGame, live]] as const) {
      await openBook(driver);
      const allNames = branchPage.getByRole("table", { name: "Scouted prospects" }).getByRole("checkbox");
      await expect.poll(() => allNames.count()).toBeGreaterThanOrEqual(summary.teamSheets[0].names.length);
    }
    const firstRosterId = personally.teamSheets[0].names[0];
    const rosterName = await live.evaluate(id => {
      const state: GameState = (window as any).__GAME_STORE__.getState().gameState;
      const person = Object.values(state.unsignedYouth).find(youth => youth.player.id === id)?.player;
      return person && person.firstName + " " + person.lastName;
    }, firstRosterId);
    expect(rosterName).toBeTruthy();
    await live.getByRole("button", { name: "Private rating for " + rosterName, exact: true }).click();
    const privateForm = live.getByRole("form", { name: "Private rating for " + rosterName, exact: true });
    const teamSheet = await privateForm.getByRole("combobox", { name: "Rating source", exact: true }).locator('option[value^="teamSheet:"]').first().getAttribute("value");
    expect(teamSheet).toBeTruthy();
    await privateForm.getByRole("combobox", { name: "Rating source", exact: true }).selectOption(teamSheet!);
    await expect(privateForm.getByRole("combobox", { name: "Rating decision", exact: true })).toHaveValue("hold");
    await expect(privateForm.getByRole("combobox", { name: "Rating decision", exact: true }).locator('option[value="rate"]')).toHaveJSProperty("disabled", true);
    await expect(privateForm.getByRole("combobox", { name: "Current level", exact: true })).toHaveCount(0);
    await expect(live.getByRole("button", { name: "Prepare report", exact: true })).toBeDisabled();
    await receipt(testInfo, "same-booking-quick-and-live.json", JSON.stringify({ seed, summary, personally }, null, 2), "application/json");
  } finally {
    await second.close();
  }
});
