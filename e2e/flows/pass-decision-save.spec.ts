import { saveFilmMark, finishFilmWatch, fileFilmReflection } from "../helpers/eyeTestWatch";
import { readNativeSave } from "../helpers/native-save";
import type { Page } from "@playwright/test";
import type { GameState } from "../../src/engine/core/types";
import { expect, test } from "../fixtures";

/** Read only: no save flush, injected evidence, or store action can satisfy this test. */
async function readDecisionCheckpoint(page: Page, source: "live" | "autosave") {
  const fields = ["openingCase", "currentWeek", "currentSeason", "reports", "scoutingCases", "recommendationReviews",
    "scout", "discoveryRecords", "finances", "schedule", "placementReports"] satisfies (keyof GameState)[];
  const state = source === "autosave" ? (await readNativeSave(page, 0, fields))?.state
    : await page.evaluate(keys => {
      const live = (window as any).__GAME_STORE__?.getState()?.gameState;
      return live && Object.fromEntries(keys.map(key => [key, live[key]]));
    }, fields);
  return state ? JSON.parse(JSON.stringify({
    playerId: state.openingCase?.playerId,
    openingStage: state.openingCase?.stage,
    week: state.currentWeek,
    season: state.currentSeason,
    reports: state.reports,
    cases: state.scoutingCases,
    reviews: state.recommendationReviews,
    reputation: state.scout.reputation,
    skillXp: state.scout.skillXp,
    skills: state.scout.skills,
    reportsSubmitted: state.scout.reportsSubmitted,
    discoveries: state.discoveryRecords,
    finances: state.finances,
    schedule: state.schedule,
    placementReports: state.placementReports,
  })) : null;
}

async function openAssessmentStep(page: Page, step: string) {
  const button = page.getByRole("button", { name: new RegExp(`^${step}\\b`) });
  await expect(button).toBeEnabled();
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
}

test("a real observed Pass for now survives autosave and reload without recruitment or rewards", async ({ page, gamePage }, testInfo) => {
  test.setTimeout(180_000);
  await page.goto("/play", { waitUntil: "domcontentloaded" });
  const skip = page.getByRole("button", { name: /Skip intro|Skip/i });
  if (await skip.waitFor({ state: "visible", timeout: 1_500 }).then(() => true).catch(() => false)) {
    await skip.click();
  }
  await page.getByRole("button", { name: "Custom Setup", exact: true }).click();
  await page.getByRole("textbox", { name: "Scout Name" }).fill("Casey Pass");
  const advanced = page.locator("summary").filter({ hasText: /Advanced & Veteran Options/i });
  await advanced.click();
  const noGuide = page.getByRole("radio", { name: /^Start without the guide/ });
  if (await noGuide.waitFor({ state: "visible", timeout: 1_500 }).then(() => true).catch(() => false)) {
    await noGuide.locator("..").click();
  }
  await page.getByRole("button", { name: /Follow the New Lead|Start My Career/i }).click();
  await gamePage.waitForScreen("observation", 60_000);

  // Earn the evidence through the live touchline UI, without modifying the session.
  const beginBtn = page.getByTestId("fieldwork-begin");
  if (await beginBtn.waitFor({ state: "visible", timeout: 5_000 }).then(() => true).catch(() => false)) {
    await beginBtn.click();
  }
  await saveFilmMark(page);
  await finishFilmWatch(page, "challenge");
  await fileFilmReflection(page);
  await gamePage.waitForScreen("openingDiscovery");
  await page.getByRole("button", { name: /Keep the name private/ }).click();
  await gamePage.waitForScreen("reportWriter");

  const before = await readDecisionCheckpoint(page, "live");
  expect(Object.keys(before.reports)).toHaveLength(0);
  await openAssessmentStep(page, "Evidence");
  await page.getByRole("group", { name: "Saved evidence" }).getByRole("radio").first().locator("..").click();
  await openAssessmentStep(page, "Suggests");
  await page.getByRole("group", { name: "What it suggests" }).getByRole("radio").first().locator("..").click();
  await openAssessmentStep(page, "Untested");
  await page.getByRole("group", { name: "What remains untested" }).getByRole("radio").first().locator("..").click();
  await openAssessmentStep(page, "Next action");
  await page.getByRole("group", { name: "Next test", exact: true }).getByRole("radio").first().locator("..").click();
  await page.getByRole("group", { name: "Recommended action" }).getByRole("radio", { name: /^Pass for now/ }).locator("..").click();
  await openAssessmentStep(page, "Confidence");
  await page.getByRole("group", { name: "Confidence", exact: true }).getByRole("radio", { name: /^Tentative/ }).locator("..").click();
  await expect(page.getByText(/^5\s*\/\s*5\s*(Ready|decisions)$/i)).toBeVisible();
  const file = page.getByRole("button", { name: "File initial assessment", exact: true });
  await expect(file).toBeEnabled();
  await file.click();
  await gamePage.waitForScreen("reportHistory");
  await expect(page.locator('[data-tutorial-id="report-marketplace-prompt"]')).toHaveCount(0);

  const filed = await readDecisionCheckpoint(page, "live");
  const reports = Object.values(filed.reports) as GameState["reports"][string][];
  expect(reports).toHaveLength(1);
  const report = reports[0];
  expect(report).toMatchObject({ recommendedAction: "pass", conviction: "note", reputationDelta: 0,
    evidenceAssessment: { kind: "initial", recommendation: "pass" }, decisionReceipt: { action: "pass", confidence: "tentative" } });
  expect(report.evidenceObservationIds?.length).toBeGreaterThan(0);
  expect(report.decisionReceipt?.evidenceCardIds.length).toBeGreaterThan(0);
  expect(filed.cases[report.caseId!]).toMatchObject({ status: "closed", reportIds: [report.id] });
  expect(Object.values(filed.reviews)).toHaveLength(2);
  for (const field of ["reputation", "skillXp", "skills", "reportsSubmitted", "discoveries", "finances", "schedule", "placementReports"] as const) {
    expect(filed[field], `Filing a private pass changed ${field}`).toEqual(before[field]);
  }
  expect(filed.openingStage).toBe("complete");
  expect(await page.evaluate(() => (window as any).__GAME_STORE__.getState().pendingListingReportId)).toBeNull();

  // Verify the physical commit before the pagehide handler runs.
  const persistedCheckpoint = filed;
  await expect.poll(async () => readDecisionCheckpoint(page, "autosave"), { timeout: 20_000 }).toEqual(persistedCheckpoint);
  await page.screenshot({ path: testInfo.outputPath("pass-filed-report-history.png"), fullPage: true });
  await page.reload({ waitUntil: "domcontentloaded" });
  const continueCareer = page.getByRole("button", { name: "Continue Career", exact: true });
  await expect(continueCareer).toBeEnabled();
  await continueCareer.click();
  await gamePage.waitForScreen("dashboard", 60_000);
  await expect.poll(async () => readDecisionCheckpoint(page, "live"), { timeout: 15_000 }).toEqual(persistedCheckpoint);
  await expect.poll(async () => readDecisionCheckpoint(page, "autosave"), { timeout: 15_000 }).toEqual(persistedCheckpoint);
  await gamePage.navigateTo("youthScouting");
  await expect(page.getByText("No next look planned; spend attention elsewhere.").first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("pass-retained-after-reload.png"), fullPage: true });
  await testInfo.attach("pass-receipt.json", { body: JSON.stringify(report.decisionReceipt, null, 2), contentType: "application/json" });
  gamePage.expectNoConsoleErrors();
});
