import { markNamedFieldAccount } from "../helpers/fieldwork";
import { readNativeSave } from "../helpers/native-save";
import AxeBuilder from "@axe-core/playwright";
import { dismissCareerMomentOverlays, expect, test, type GamePage } from "../fixtures";
import { firstLoopTelemetry } from "../helpers/firstLoopTelemetry";
import type { GameState } from "../../src/engine/core/types";

test.describe("guided opening discovery hook", () => {
  test.setTimeout(120_000);

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.removeItem("talentscout_tutorial");
      localStorage.removeItem("talentscout_player_experience");
    });
  });

  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    test(`a newcomer carries one witnessed action into the career without an interpretation form at ${viewport.width}px`, async ({ page, gamePage }, testInfo) => {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/play");
      const skip = page.getByRole("button", { name: /Skip intro|Skip/i });
      if (await skip.isVisible({ timeout: 1_500 }).catch(() => false)) {
        await skip.click();
      }
      await page.getByRole("button", { name: "Custom Setup", exact: true }).click();
      await page.getByRole("textbox", { name: "Scout Name" }).fill("Casey Vale");
      await page.getByRole("button", { name: /Follow the New Lead|Start My Career/i }).click();
      await gamePage.waitForScreen("observation", 60_000);
      const beginBtn = page.getByTestId("fieldwork-begin");
      if (await beginBtn.waitFor({ state: "visible", timeout: 5_000 }).then(() => true).catch(() => false)) {
        await beginBtn.click();
      }

      const reader = page.getByTestId("fieldwork-reader");
      await expect(reader.getByTestId("isometric-tactical-pitch")).toBeVisible();
      const { account } = await markNamedFieldAccount(page);
      const groundName = await reader.getByTestId("fieldwork-ground").getByRole("heading", { level: 1 }).innerText();
      await expect(reader.getByRole("status")).toContainText(/saved|marked/i);
      await expect(page.getByTestId("touchline-film-canvas")).toHaveCount(0);
      const accessibility = await new AxeBuilder({ page }).include('[data-testid="fieldwork-reader"]').analyze();
      expect(
        accessibility.violations
          .filter((v) => v.impact === "serious" || v.impact === "critical")
          .map(({ id }) => id),
      ).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath("quick-observation.png") });
      const finishBtn = reader.getByTestId("fieldwork-finish");
      if (await finishBtn.waitFor({ state: "visible", timeout: 3_000 }).then(() => true).catch(() => false)) {
        await finishBtn.click();
      }
      const debriefConfirm = page.getByTestId("fieldwork-debrief-confirm");
      if (await debriefConfirm.waitFor({ state: "visible", timeout: 3_000 }).then(() => true).catch(() => false)) {
        await debriefConfirm.click();
      }
      await gamePage.waitForScreen("openingDiscovery");
      const decision = page.getByTestId("opening-discovery");
      await expect(decision.locator("header")).toContainText(groundName, { ignoreCase: true });
      await expect(decision.getByText(account, { exact: false })).toBeVisible();
      await expect(decision.locator('img[src$="/match-atmosphere.png"]')).toHaveCount(0);
      await expect.poll(async () => {
        const save = await readNativeSave(page, 0, ["reflectionJournal"]);
        const journal: GameState["reflectionJournal"] = save?.state.reflectionJournal ?? {};
        return Object.values(journal).flatMap(entry => entry.eyeTestMarks ?? []);
      }, { timeout: 20_000 }).toEqual([expect.objectContaining({
        factId: expect.any(String),
        description: expect.stringContaining(account),
        witnessedGround: expect.objectContaining({ groundName: expect.stringMatching(new RegExp(groundName, "i")) }),
      })]);
      gamePage.expectNoConsoleErrors();
    });
  }

  test("quick start reaches an uncertain discovery and persistent consequence through real UI", async ({ page, gamePage }, testInfo) => {
    const telemetry = firstLoopTelemetry(page, "guided-opening");
    const missingResources: string[] = [];
    page.on("response", (response) => {
      if (response.status() === 404) missingResources.push(response.url());
    });
    // Capture launch assets as well as requests made later in the assignment.
    await page.goto("/play", { waitUntil: "domcontentloaded" });
    await expect.poll(() => page.evaluate(() => JSON.parse(
      localStorage.getItem("talentscout_audio") ?? "null",
    ))).toMatchObject({
      mixVersion: 2,
      master: 0.75,
      music: 0.35,
      sfx: 0.8,
      ambience: 0.35,
    });
    const skip = page.getByRole("button", { name: /Skip intro|Skip/i });
    if (await skip.isVisible({ timeout: 1_500 }).catch(() => false)) {
      await skip.click();
    }
    await expect(page.getByText(/Spot greatness before anyone else\./i)).toBeVisible();
    await expect(page.getByRole("button", { name: /Start Career/i })).toBeVisible();
    await telemetry.mark("cold-menu");
    // An empty menu offers a new career; save actions appear only for real saves.
    const emptyContinue = page.getByRole("button", { name: "Continue Career", exact: true, includeHidden: true });
    const emptyLoad = page.getByRole("button", { name: "Load Career", exact: true, includeHidden: true });
    await expect(emptyContinue).toBeHidden();
    await expect(emptyLoad).toBeHidden();
    await expect(page.getByRole("button", { name: "What's Coming" })).toBeVisible();
    await expect(page.getByText(/core loop is proven|scouting specialization|will return after/i)).toHaveCount(0);
    const desktopMenuAxe = await new AxeBuilder({ page }).analyze();
    expect(
      desktopMenuAxe.violations.filter(
        (violation) => violation.impact === "serious" || violation.impact === "critical",
      ),
    ).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath("main-menu-desktop.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("button", { name: /Start Career/i })).toBeVisible();
    await expect(emptyContinue).toBeHidden();
    await expect(emptyLoad).toBeHidden();
    const mobileMenuAxe = await new AxeBuilder({ page }).analyze();
    expect(
      mobileMenuAxe.violations.filter(
        (violation) => violation.impact === "serious" || violation.impact === "critical",
      ),
    ).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath("main-menu-mobile.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByRole("button", { name: "Custom Setup", exact: true }).click();
    await page.getByRole("textbox", { name: "Scout Name" }).fill("Ava Morgan");
    await expect(page.getByRole("heading", { name: "Sign Your Scout Card" })).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("opening-start-desktop.png"),
      fullPage: true,
    });

    const pitchPreset = page.getByRole("button", { name: /Pitchside Instinct/i });
    await pitchPreset.click();
    await expect(pitchPreset).toHaveAttribute("aria-pressed", "true");

    const beginAssignment = page.getByRole("button", { name: /Follow the New Lead|Start My Career/i });
    await beginAssignment.scrollIntoViewIfNeeded();
    await expect(beginAssignment).toBeEnabled();
    await beginAssignment.click();

    await gamePage.waitForScreen("observation", 60_000);
    await telemetry.mark("first-watch");
    const reader = page.getByTestId("fieldwork-reader");
    const beginBtn = reader.getByTestId("fieldwork-begin");
    if (await beginBtn.waitFor({ state: "visible", timeout: 5_000 }).then(() => true).catch(() => false)) {
      await beginBtn.click();
    }
    await expect(reader.getByTestId("isometric-tactical-pitch")).toBeVisible();

    // The Watch room omits workspace navigation at both viewport sizes.
    await expect(page.locator('[data-tutorial-id="nav-calendar"]')).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Open navigation menu" })).toHaveCount(0);

    await page.evaluate(() => {
      (window as any).__GAME_STORE__.setState({ currentScreen: "calendar" });
    });
    await gamePage.waitForScreen("calendar");
    await expect(page.locator('[data-tutorial-id="nav-dashboard"]')).toBeDisabled();
    await expect(page.getByText(/Finish the highlighted step|Guided assignment in progress/i)).toBeVisible();
    const returnToStep = page.getByRole("button", { name: "Return to guided step" });
    await expect(returnToStep).toBeVisible();
    await returnToStep.click();
    await gamePage.waitForScreen("observation");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('[data-tutorial-id="mobile-nav-calendar"]')).toHaveCount(0);
    const mobileAxe = await new AxeBuilder({ page }).analyze();
    expect(mobileAxe.violations.filter(v => v.impact === "serious" || v.impact === "critical")).toEqual([]);
    await page.setViewportSize({ width: 1280, height: 720 });
    const { account: witnessed } = await markNamedFieldAccount(page, "Follow the return run in a second watch.");
    const witnessedGround = await reader.getByTestId("fieldwork-ground").getByRole("heading", { level: 1 }).innerText();
    const hasRecordedArea = await reader.getByRole("button", { name: /Zone diagram|Show pitch area/i }).isVisible().catch(() => false);
    await expect(reader.getByRole("complementary", { name: "Your scouting notebook" })).toContainText(/1 Call/i);
    await page.screenshot({ path: testInfo.outputPath("marked-field-account-desktop.png") });
    const finishBtn = reader.getByTestId("fieldwork-finish");
    if (await finishBtn.waitFor({ state: "visible", timeout: 3_000 }).then(() => true).catch(() => false)) {
      await finishBtn.click();
    }
    const debriefConfirm = page.getByTestId("fieldwork-debrief-confirm");
    if (await debriefConfirm.waitFor({ state: "visible", timeout: 3_000 }).then(() => true).catch(() => false)) {
      await debriefConfirm.click();
    }

    await gamePage.waitForScreen("openingDiscovery");
    const openingDecision = page.getByTestId("opening-discovery");
    await expect(openingDecision).toBeVisible();
    await expect(page.getByText(/Your next move/i)).toBeVisible();
    await expect(page.getByRole("heading", { name: /Who hears the name next\?/i })).toBeVisible();
    await expect(openingDecision.getByText(/\bthe game\b|your reputation decision|each choice changes access|early access can become/i)).toHaveCount(0);
    const openingDecisionAxe = await new AxeBuilder({ page }).analyze();
    expect(
      openingDecisionAxe.violations.filter(
        (violation) => violation.impact === "serious" || violation.impact === "critical",
      ),
    ).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath("opening-decision-desktop.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByText(/Your next move/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /Keep the name private/ })).toBeVisible();
    const openingDecisionMobileAxe = await new AxeBuilder({ page }).analyze();
    expect(
      openingDecisionMobileAxe.violations.filter(
        (violation) => violation.impact === "serious" || violation.impact === "critical",
      ),
    ).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath("opening-decision-mobile.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 720 });
    const choices = page.locator('[data-tutorial-id="opening-discovery-choices"]').getByRole("button");
    await expect(choices).toHaveCount(3);
    await page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      const serialized = JSON.parse(JSON.stringify(store.getState().gameState));
      store.getState().loadGame(serialized);
    });
    await gamePage.waitForScreen("openingDiscovery");
    await expect(page.getByTestId("opening-discovery")).toBeVisible();

    await page.getByRole("button", { name: /Keep the name private/ }).click();
    await gamePage.waitForScreen("reportWriter");
    await telemetry.mark("first-report");
    await expect(page.getByRole("heading", { name: /Write Scouting Report|File Your First Report/i })).toBeVisible();
    await expect(page.getByRole("group", { name: "Saved evidence" })).toContainText(witnessed);
    await expect(page.getByRole("group", { name: "Saved evidence" })).toBeVisible();
    await expect(page.getByText("Answer a real club need")).toHaveCount(0);
    await expect(page.getByLabel(/Ask (Margaret|Tommy) for help/i)).toHaveCount(0);

    const persisted = await page.evaluate(() => {
      const state = (window as any).__GAME_STORE__.getState().gameState;
      const openingCase = state.openingCase;
      const decision = state.consequenceState.decisions[openingCase.decisionId];
      return {
        stage: openingCase.stage,
        choice: openingCase.selectedChoiceId,
        discovered: state.discoveryRecords.filter(
          (record: any) => record.playerId === openingCase.playerId,
        ).length,
        selectedOptionId: decision?.selectedOptionId,
        scheduledStages: Object.values(state.consequenceState.consequences)
          .filter((item: any) => item.decisionId === openingCase.decisionId)
          .length,
      };
    });
    expect(persisted).toMatchObject({
      stage: "report",
      choice: "protect",
      discovered: 1,
      selectedOptionId: "protect",
    });
    expect(persisted.scheduledStages).toBeGreaterThanOrEqual(2);

    const axe = await new AxeBuilder({ page }).analyze();
    expect(
      axe.violations.filter(
        (violation) => violation.impact === "serious" || violation.impact === "critical",
      ),
    ).toEqual([]);
    await gamePage.submitCurrentReportViaUI("note");
    await gamePage.waitForScreen("calendar");
    await telemetry.mark("first-filing");
    const checklist = page.getByRole("region", { name: "First week checklist" });
    const progress = page.locator("summary").filter({ hasText: /First week/i });
    await progress.click();
    const listed = await checklist.getByRole("listitem").count();
    const completed = await checklist.getByText("Complete", { exact: true }).count();
    await expect(progress).toContainText(`${completed}/${listed}`);
    await page.keyboard.press("Escape");
    await expect(page.locator('[data-tutorial-id="report-marketplace-prompt"]')).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /Planner/i })).toBeVisible();

    const latestReport = await page.evaluate(() => {
      const state = (window as any).__GAME_STORE__.getState().gameState;
      const reports = Object.values(state?.reports ?? {}) as any[];
      return reports.at(-1) ?? null;
    });
    expect(latestReport).not.toBeNull();
    expect(latestReport.evidenceAssessment?.kind).toBe("initial");
    expect(latestReport.evidenceAssessment?.evidenceIds.length).toBeGreaterThan(0);
    expect(latestReport.evidenceAssessment?.unknowns.length).toBeGreaterThan(0);
    expect(latestReport.summary).toContain("At ");
    expect(latestReport.summary).not.toMatch(/\bthe game\b/i);
    expect(latestReport.briefId ?? null).toBeNull();
    expect(missingResources, "The opening flow requested missing production assets").toEqual([]);
    const plannerMentor = page.getByLabel("Mentor: Let the world answer back", { exact: true });
    const advance = page.getByRole("button", { name: "Advance Week", exact: true });
    const warning = page.getByRole("dialog", { name: "Unplanned Days", exact: true });
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(plannerMentor).toBeVisible();
      await advance.click();
      await expect(warning).toBeVisible();
      await expect(plannerMentor).toBeHidden();
      const cancel = warning.getByRole("button", { name: "Go Back", exact: true });
      await expect(cancel).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(warning.getByRole("button", { name: "Advance", exact: true })).toBeFocused();
      if (width === 390) await cancel.click();
      else await page.keyboard.press("Escape");
      await expect(warning).toBeHidden();
      await expect(advance).toBeFocused();
      await expect(plannerMentor).toBeVisible();
    }
    await telemetry.finish();
    await gamePage.setScreen("reportHistory");
    const archive = page.locator("details").filter({ has: page.locator("summary").getByText("Archive and reference", { exact: true }) });
    await archive.getByText("Archive and reference", { exact: true }).click();
    await archive.getByRole("button", { name: "Details", exact: true }).click();
    const notes = archive.getByRole("region", { name: "Field notes" });
    await expect(notes).toContainText(witnessed);
    await expect(notes).toContainText(witnessedGround, { ignoreCase: true });
    if (hasRecordedArea) {
      await notes.getByText("Show recorded pitch area", { exact: true }).click();
      await expect(notes.getByRole("figure", { name: "Recorded pitch area" })).toBeVisible();
    }
    gamePage.expectNoConsoleErrors();
  });
});

async function readUnguidedCheckpoint(page: GamePage['page']) {
  const row = await readNativeSave(page, 0, ["guidedSessionRequested", "currentWeek", "currentSeason", "schedule", "reports", "activeObservationSession"]);
  const state = row?.state;
  return { requested: state?.guidedSessionRequested, week: state?.currentWeek, season: state?.currentSeason,
    schedule: state?.schedule, reports: state?.reports, session: state?.activeObservationSession };
}

async function expectUnguidedNavigation(page: GamePage['page']) {
  await expect.poll(() => page.evaluate(() => ({
    requested: (window as any).__GAME_STORE__.getState().gameState.guidedSessionRequested,
    locked: [...document.querySelectorAll('button[title]')].some((button) =>
      button.getAttribute('title') === 'Finish the highlighted tutorial step first'),
  }))).toEqual({ requested: false, locked: false });
}

async function startResponsiveAssessmentCareer(gamePage: GamePage, name: string) {
  const { page } = gamePage;
  await page.goto('/play', { waitUntil: 'domcontentloaded' });
  const skip = page.getByRole('button', { name: /Skip intro|Skip/i });
  if (await skip.isVisible({ timeout: 1_500 }).catch(() => false)) {
    await skip.click();
  }
  await page.getByRole('button', { name: 'Custom Setup', exact: true }).click();
  await page.getByRole('textbox', { name: 'Scout Name' }).fill(`${name} Visual`);
  const advanced = page.locator('summary').filter({ hasText: /Advanced & Veteran Options/i });
  await advanced.click();
  const noGuide = page.getByRole('radio', { name: /^Start without the guide/ });
  if (await noGuide.isVisible({ timeout: 500 }).catch(() => false)) {
    await noGuide.locator('..').click();
  }
  await page.getByRole('button', { name: /Follow the New Lead|Start My Career/i }).click();
  await gamePage.waitForScreen('observation');
}

async function expectNoAutomaticGuidance(page: GamePage['page']) {
  // First-visit navigation can schedule guidance at 300/800ms. Inspect after
  // both timers have had a chance to fire, before a hint's 15s auto-dismiss.
  await page.waitForTimeout(1_000);
  await expect.poll(() => page.evaluate(() => {
    const game = (window as any).__GAME_STORE__.getState().gameState;
    const tutorial = (window as any).__TUTORIAL_STORE__.getState();
    return {
      requested: game.guidedSessionRequested,
      tutorialActive: tutorial.tutorialActive,
      guidedSessionActive: tutorial.guidedSessionActive,
      activeScreenGuide: tutorial.activeScreenGuide,
      activeHint: tutorial.activeHint,
      pendingScreenGuide: tutorial.pendingScreenGuide,
    };
  })).toEqual({
    requested: false,
    tutorialActive: false,
    guidedSessionActive: false,
    activeScreenGuide: null,
    activeHint: null,
    pendingScreenGuide: null,
  });
  // These surfaces do not share MentorOverlay's aria-label convention.
  await expect(page.getByRole('status', { name: /^Hint from / })).toHaveCount(0);
  await expect(page.locator('[role="complementary"][aria-labelledby="screen-guide-title"]')).toHaveCount(0);
  await expect(page.locator('#screen-guide-title')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Dismiss hint', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Close screen guide', exact: true })).toHaveCount(0);
  await expect(page.getByLabel(/^Mentor:/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Show mentor help', exact: true })).toHaveCount(0);
}

async function expectManualHelpAvailable(page: GamePage['page'], screen: 'dashboard' | 'calendar', firstTitle: string) {
  const ask = page.getByRole('button', { name: /^Ask (Tommy|Margaret) for help$/ });
  await expect(ask).toBeVisible();
  await expect(ask).toBeEnabled();
  await ask.click();
  const panel = page.locator('[role="complementary"][aria-labelledby="screen-guide-title"]');
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('heading', { name: firstTitle, exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const tutorial = (window as any).__TUTORIAL_STORE__.getState();
    return {
      activeScreenGuide: tutorial.activeScreenGuide,
      tutorialActive: tutorial.tutorialActive,
      guidedSessionActive: tutorial.guidedSessionActive,
      activeHint: tutorial.activeHint,
      pendingScreenGuide: tutorial.pendingScreenGuide,
    };
  })).toEqual({ activeScreenGuide: screen, tutorialActive: false, guidedSessionActive: false, activeHint: null, pendingScreenGuide: null });
  await panel.getByRole('button', { name: 'Close screen guide', exact: true }).click();
  await expectNoAutomaticGuidance(page);
  await expect(ask).toBeEnabled();
}

async function openAssessmentStep(page: GamePage['page'], step: string) {
  const heading = page.getByRole('button', { name: new RegExp(`^${step}\\b`) });
  await expect(heading).toBeEnabled();
  await heading.click();
  await expect(heading).toHaveAttribute('aria-expanded', 'true');
}

async function expectAssessmentProgress(page: GamePage['page'], completed: number) {
  await expect(page.getByText(new RegExp(`^${completed}\\s*/\\s*5\\s*(Ready|decisions)$`, 'i'))).toBeVisible();
  const native = await page.evaluate(() => {
    const names = ['Saved evidence', 'What it suggests', 'What remains untested', 'Next test', 'Recommended action', 'Confidence'];
    const groups = Array.from(document.querySelectorAll('fieldset')).filter((field) =>
      names.includes(field.querySelector('legend')?.textContent?.trim() ?? ''),
    );
    const checked = names.map((name) => groups.some((field) =>
      field.querySelector('legend')?.textContent?.trim() === name
      && field.querySelector<HTMLInputElement>('input[type="radio"]:checked') !== null,
    ));
    const count = [checked[0], checked[1], checked[2], checked[3] && checked[4], checked[5]].filter(Boolean).length;
    return { groups: groups.length, completed: count, remaining: 5 - count };
  });
  expect(native).toEqual({ groups: 6, completed, remaining: 5 - completed });
  const filingStatus = page.locator('#initial-assessment-filing-status');
  await expect(filingStatus).toBeVisible();
  await expect(filingStatus).not.toHaveText('');
  const submit = page.getByRole('button', { name: 'File initial assessment', exact: true });
  await expect(submit).toHaveAttribute('aria-describedby', 'initial-assessment-filing-status');
  if (completed === 5) {
    await expect(filingStatus).toHaveText('Ready to file and open the case.');
    await expect(submit).toBeEnabled();
  } else {
    await expect(filingStatus).not.toHaveText('Ready to file and open the case.');
    await expect(submit).toBeDisabled();
  }
}

test('assessment selection survives desktop and phone layouts through a real first week', async ({ page, gamePage }, testInfo) => {
  const telemetry = firstLoopTelemetry(page, "unguided-week-and-restart");
  test.setTimeout(180_000);
  const missingAssets: string[] = [];
  page.on('response', (response) => { if (response.status() === 404) missingAssets.push(response.url()); });
  await startResponsiveAssessmentCareer(gamePage, 'Casey');
  await expectUnguidedNavigation(page);
  const beginBtn = page.getByTestId('fieldwork-begin');
  if (await beginBtn.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true).catch(() => false)) {
    await beginBtn.click();
  }
  await markNamedFieldAccount(page, "Watch the same movement against a high line.");
  const savedReflection = await page.evaluate(() => JSON.parse(JSON.stringify(
    (window as any).__GAME_STORE__.getState().activeSession,
  )));
  // Read the real autosave before unload; never flush or inject the checkpoint.
  await expect.poll(() => readUnguidedCheckpoint(page), { timeout: 15_000 })
    .toMatchObject({ requested: false, session: savedReflection });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const skip = page.getByRole('button', { name: /Skip intro|Skip/i });
  if (await skip.waitFor({ state: 'visible', timeout: 2_000 }).then(() => true).catch(() => false)) {
    await skip.click();
  }
  // The actual IndexedDB checkpoint must now expose both save actions.
  const savedContinue = page.getByRole('button', { name: 'Continue Career', exact: true });
  const savedLoad = page.getByRole('button', { name: /Load (Career|Saves)/i });
  await expect(savedContinue).toBeVisible();
  await expect(savedContinue).toBeEnabled();
  await expect(savedLoad).toBeVisible();
  await expect(savedLoad).toBeEnabled();
  await savedContinue.click();
  await gamePage.waitForScreen('observation');
  await expect(page.getByTestId("fieldwork-reader")).toBeVisible();
  await expectUnguidedNavigation(page);
  const finishBtn = page.getByTestId('fieldwork-finish');
  if (await finishBtn.waitFor({ state: 'visible', timeout: 3_000 }).then(() => true).catch(() => false)) {
    await finishBtn.click();
  }
  const debriefConfirm = page.getByTestId('fieldwork-debrief-confirm');
  if (await debriefConfirm.waitFor({ state: 'visible', timeout: 3_000 }).then(() => true).catch(() => false)) {
    await debriefConfirm.click();
  }
  await gamePage.waitForScreen('openingDiscovery');
  await page.getByRole('button', { name: /Call a club now/ }).click();
  await gamePage.waitForScreen('reportWriter');
  await expectUnguidedNavigation(page);
  // Observation uses a full-screen shell. Verify visible workspace navigation
  // after returning to the report, where the player's save controls exist.
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeEnabled();
  await page.setViewportSize({ width: 390, height: 844 });
  await expectAssessmentProgress(page, 0);
  await openAssessmentStep(page, 'Evidence');
  await page.getByRole('group', { name: 'Saved evidence' }).getByRole('radio').first().locator('..').click();
  await openAssessmentStep(page, 'Suggests');
  await page.getByRole('group', { name: 'What it suggests' }).getByRole('radio').first().locator('..').click();
  await openAssessmentStep(page, 'Untested');
  const unknowns = page.getByRole('group', { name: 'What remains untested' });
  await expect(unknowns.getByText('Suggested', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Show suggestions', exact: true }).click();
  const recommendedUnknown = unknowns.locator('label').filter({ has: page.getByText('Suggested', { exact: true }) });
  await expect(recommendedUnknown).toContainText('Suggested');
  await recommendedUnknown.scrollIntoViewIfNeeded();
  const wrapping = await recommendedUnknown.evaluate((label) => {
    const row = label.querySelector(':scope > span') as HTMLElement;
    const content = row.firstElementChild as HTMLElement;
    const badge = Array.from(content.querySelectorAll('span')).find((child) => child.textContent?.trim() === 'Suggested') as HTMLElement;
    const title = badge?.previousElementSibling as HTMLElement;
    const marker = row.lastElementChild as HTMLElement;
    if (!badge || !title || !marker) throw new Error('Choice title, suggestion badge and selection marker must exist');
    const cardRect = label.getBoundingClientRect();
    const contentRect = content.getBoundingClientRect();
    const badgeRect = badge.getBoundingClientRect();
    const titleRect = title.getBoundingClientRect();
    const markerRect = marker.getBoundingClientRect();
    const overlap = (a: DOMRect, b: DOMRect) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
      * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    return {
      cardWidth: cardRect.width,
      contentWidth: contentRect.width,
      contentLength: content.innerText.length,
      contentOverflows: content.scrollWidth > content.clientWidth + 1,
      badgeInContent: content.contains(badge) && badgeRect.left >= contentRect.left - 1 && badgeRect.right <= contentRect.right + 1,
      badgeTitleOverlap: overlap(badgeRect, titleRect),
      contentMarkerOverlap: overlap(contentRect, markerRect),
    };
  });
  expect(wrapping.contentLength).toBeGreaterThan(80);
  expect(wrapping.contentWidth).toBeGreaterThanOrEqual(Math.min(120, wrapping.cardWidth * 0.55));
  expect(wrapping.contentOverflows).toBe(false);
  expect(wrapping.badgeInContent).toBe(true);
  expect(wrapping.badgeTitleOverlap).toBe(0);
  expect(wrapping.contentMarkerOverlap).toBe(0);
  await testInfo.attach('recommended-choice-layout.json', { body: JSON.stringify(wrapping, null, 2), contentType: 'application/json' });
  await page.screenshot({ path: testInfo.outputPath('report-mobile-recommended-long-choice.png'), fullPage: true });
  // The Tuesday planning exercise needs a one-day return visit. A suggested
  // unknown about stronger opposition correctly books two tournament days.
  await unknowns.getByRole('radio', { name: /^Repeatability under sustained pressure/ }).locator('..').click();
  await expectAssessmentProgress(page, 3);
  await page.screenshot({ path: testInfo.outputPath('report-mobile-progress-3-of-5.png'), fullPage: true });
  await openAssessmentStep(page, 'Next action');
  await page.getByRole('group', { name: 'Next test' }).getByRole('radio', { name: /^Arrange another live look/ }).locator('..').click();
  await page.getByRole('group', { name: 'Recommended action' }).getByRole('radio', { name: /^Keep private/ }).locator('..').click();
  // All sizes use the same accordion. Reopen a step before asserting its native input.
  await openAssessmentStep(page, 'Next action');
  await expect(page.getByRole('group', { name: 'Recommended action' }).getByRole('radio', { name: /^Keep private/ })).toBeChecked();
  await openAssessmentStep(page, 'Confidence');
  await page.getByRole('group', { name: 'Confidence', exact: true }).getByRole('radio', { name: /^Tentative/ }).locator('..').click();
  await expect(page.getByRole('group', { name: 'Confidence', exact: true }).getByRole('radio', { name: /^Tentative/ })).toBeChecked();
  await expectAssessmentProgress(page, 5);

  // Native checked state survives phone -> desktop -> phone, including edits.
  await page.setViewportSize({ width: 1280, height: 720 });
  await openAssessmentStep(page, 'Next action');
  await expect(page.getByRole('group', { name: 'Recommended action' }).getByRole('radio', { name: /^Keep private/ })).toBeChecked();
  await openAssessmentStep(page, 'Confidence');
  await expect(page.getByRole('group', { name: 'Confidence', exact: true }).getByRole('radio', { name: /^Tentative/ })).toBeChecked();
  await openAssessmentStep(page, 'Next action');
  await page.getByRole('group', { name: 'Recommended action' }).getByRole('radio', { name: /^Test in harder context/ }).locator('..').click();
  await openAssessmentStep(page, 'Next action');
  await expect(page.getByRole('group', { name: 'Recommended action' }).getByRole('radio', { name: /^Test in harder context/ })).toBeChecked();
  await openAssessmentStep(page, 'Confidence');
  await page.getByRole('group', { name: 'Confidence', exact: true }).getByRole('radio', { name: /^Working/ }).locator('..').click();
  await expect(page.getByRole('group', { name: 'Confidence', exact: true }).getByRole('radio', { name: /^Working/ })).toBeChecked();
  await page.setViewportSize({ width: 390, height: 844 });
  await openAssessmentStep(page, 'Confidence');
  await expect(page.getByRole('group', { name: 'Confidence', exact: true }).getByRole('radio', { name: /^Working/ })).toBeChecked();
  await openAssessmentStep(page, 'Next action');
  await expect(page.getByRole('group', { name: 'Recommended action' }).getByRole('radio', { name: /^Test in harder context/ })).toBeChecked();
  await page.getByRole('group', { name: 'Recommended action' }).getByRole('radio', { name: /^Keep private/ }).locator('..').click();
  await openAssessmentStep(page, 'Confidence');
  await page.getByRole('group', { name: 'Confidence', exact: true }).getByRole('radio', { name: /^Tentative/ }).locator('..').click();
  await expect(page.getByRole('group', { name: 'Confidence', exact: true }).getByRole('radio', { name: /^Tentative/ })).toBeChecked();
  await page.setViewportSize({ width: 1280, height: 720 });
  await openAssessmentStep(page, 'Next action');
  await expect(page.getByRole('group', { name: 'Recommended action' }).getByRole('radio', { name: /^Keep private/ })).toBeChecked();
  await openAssessmentStep(page, 'Confidence');
  await expect(page.getByRole('group', { name: 'Confidence', exact: true }).getByRole('radio', { name: /^Tentative/ })).toBeChecked();
  await page.setViewportSize({ width: 390, height: 844 });
  await expectAssessmentProgress(page, 5);
  const submit = page.getByRole('button', { name: 'File initial assessment', exact: true });
  await expect(submit).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('report-mobile-progress-5-of-5.png'), fullPage: true });
  // Reopening a completed step must not reset decisions or readiness.
  await openAssessmentStep(page, 'Untested');
  await expectAssessmentProgress(page, 5);
  await openAssessmentStep(page, 'Confidence');
  await submit.click();
  await gamePage.waitForScreen('calendar');
  await expectNoAutomaticGuidance(page);
  // A real Week 1 report books its follow-up but must leave other work reachable.
  // Later-week injected calendars do not exercise this opening planner gate.
  const openingPlan = await page.evaluate(() => {
    const state = (window as any).__GAME_STORE__.getState().gameState;
    return JSON.parse(JSON.stringify({
      week: state.currentWeek,
      season: state.currentSeason,
      playerId: state.openingCase.playerId,
      reports: state.reports,
      schedule: state.schedule,
    }));
  });
  expect(openingPlan).toMatchObject({ week: 1, season: 1 });
  expect(Object.keys(openingPlan.reports)).toHaveLength(1);
  expect(Object.values(openingPlan.reports)[0]).toMatchObject({
    recommendedAction: 'monitor',
    evidenceAssessment: { nextTest: { activityType: 'followUpSession', questionId: 'pressure' } },
  });
  expect(openingPlan.schedule.activities).toHaveLength(7);
  expect(openingPlan.schedule.activities[0]).toMatchObject({
    type: 'followUpSession', slots: 1, targetId: openingPlan.playerId,
  });
  expect(openingPlan.schedule.activities[0].instanceId).toEqual(expect.any(String));
  expect(openingPlan.schedule.activities.slice(1)).toEqual(Array(6).fill(null));
  const itinerary = page.locator('[data-tutorial-id="calendar-grid"]');
  await expect(itinerary.getByRole('button', { name: /open day — choose work$/i })).toHaveCount(6);

  // The phone must open a usable sheet from an actual open day.
  await page.setViewportSize({ width: 390, height: 844 });
  await itinerary.getByRole('button', { name: /^tue open day — choose work$/i }).click();
  const opportunities = page.getByRole('dialog', {
    name: 'Choose an opportunity', exact: true,
  });
  await expect(opportunities).toBeVisible();
  await expect(opportunities.getByRole('button', { name: 'Choose Day for School Match', exact: true })).toBeEnabled();
  const firstWorkItem = opportunities.getByRole('tabpanel').getByRole('article').first();
  const chooseFirstDay = firstWorkItem.getByRole('button', { name: /^Choose Day(?: and Target)? for /i });
  const decisionFacts = [
    chooseFirstDay.locator('h3'),
    chooseFirstDay.getByText(/^(?:Uses \d+ of \d+ open days?|Needs \d+ days?; none open)$/),
    chooseFirstDay.getByText(/^(?:\+\d+ fatigue|\d+ fatigue recovered)$/),
    chooseFirstDay.getByText(/^(?:\d+ start windows|Open .* only|No open window this week)$/),
  ];
  const sheetViewport = await opportunities.evaluate(sheet => {
    const scrollBody = [...sheet.children].find((child): child is HTMLElement =>
      child instanceof HTMLElement && getComputedStyle(child).overflowY === 'auto');
    if (!scrollBody) return null;
    const sheetRect = sheet.getBoundingClientRect();
    const bodyTop = scrollBody.getBoundingClientRect().top + scrollBody.clientTop;
    return {
      scrollTop: scrollBody.scrollTop,
      top: Math.max(0, sheetRect.top, bodyTop),
      bottom: Math.min(window.innerHeight, sheetRect.bottom, bodyTop + scrollBody.clientHeight),
    };
  });
  const firstActionBounds = await chooseFirstDay.boundingBox();
  const firstFactBounds = await Promise.all(decisionFacts.map(async fact => ({
    text: await fact.innerText(), bounds: await fact.boundingBox(),
  })));
  await testInfo.attach('week1-opportunity-first-view.json', {
    body: JSON.stringify({ sheetViewport, firstActionBounds, firstFactBounds }, null, 2),
    contentType: 'application/json',
  });
  expect.soft(sheetViewport?.scrollTop, 'The first work item is evaluated before scrolling').toBe(0);
  expect.soft(firstActionBounds?.height ?? 0).toBeGreaterThanOrEqual(44);
  for (const { text, bounds } of firstFactBounds) {
    expect.soft(Boolean(sheetViewport && bounds && bounds.y >= sheetViewport.top &&
      bounds.y + bounds.height <= sheetViewport.bottom), text + ' must fit in the initial opportunity sheet').toBe(true);
  }
  await expect.soft(chooseFirstDay).toBeInViewport({ ratio: 1 });
  const opportunityBoard = page.getByRole('region', { name: 'Available opportunities', exact: true });
  await expect(opportunityBoard).toHaveCount(1);
  const boardHeadingCount = await opportunityBoard.evaluate(board => {
    const headingId = board.getAttribute('aria-labelledby');
    return [...document.querySelectorAll('[id]')].filter(element => element.id === headingId).length;
  });
  const opportunityLinks = await opportunities.evaluate(sheet => {
    const tabs = [...sheet.querySelectorAll<HTMLElement>('[role="tab"]')];
    const panels = [...sheet.querySelectorAll<HTMLElement>('[role="tabpanel"]')];
    const activePanel = panels.find(panel => !panel.hidden);
    const activeTab = tabs.find(tab => tab.getAttribute('aria-selected') === 'true');
    const sheetIds = new Set([...tabs, ...panels].map(element => element.id));
    const ids = [...document.querySelectorAll('[id]')].map(element => element.id);
    return {
      duplicateIds: [...sheetIds].filter(id => ids.filter(candidate => candidate === id).length > 1),
      controlsResolve: Boolean(tabs.length && tabs.length === panels.length && tabs.every(tab => {
        const panel = panels.find(candidate => candidate.id === tab.getAttribute('aria-controls'));
        return panel && panel.getAttribute('aria-labelledby') === tab.id && panel.hidden === (tab !== activeTab);
      })),
      selectedLabelResolves: Boolean(activePanel && activeTab &&
        document.getElementById(activePanel.getAttribute('aria-labelledby') ?? '') === activeTab),
    };
  });
  await testInfo.attach('week1-opportunity-relationships.json', {
    body: JSON.stringify({ boardHeadingCount, ...opportunityLinks }, null, 2), contentType: 'application/json',
  });
  expect.soft(boardHeadingCount, 'The opportunity region must have exactly one labelling heading').toBe(1);
  expect.soft(opportunityLinks).toEqual({ duplicateIds: [], controlsResolve: true, selectedLabelResolves: true });
  await page.screenshot({ path: testInfo.outputPath('week1-available-work-phone.png') });
  await opportunities.getByRole('button', { name: 'Close opportunity sheet', exact: true }).click();
  await expect(opportunities).toBeHidden();

  // The desktop open-day control must reveal the same real activity choices.
  await page.setViewportSize({ width: 1280, height: 720 });
  await itinerary.getByRole('button', { name: /^tue open day — choose work$/i }).click();
  const schoolMatch = page.getByRole('button', { name: 'Choose Day for School Match', exact: true });
  await expect(schoolMatch).toBeVisible();
  await schoolMatch.click();
  await itinerary.getByRole('button', { name: /^Place School Match on tue$/i }).click();
  await expect(itinerary.getByRole('status')).toContainText(/School Match scheduled for tue/i);

  const bookedPlan = await page.evaluate(() => {
    const state = (window as any).__GAME_STORE__.getState().gameState;
    return JSON.parse(JSON.stringify({
      week: state.currentWeek, season: state.currentSeason,
      reports: state.reports, schedule: state.schedule,
    }));
  });
  expect(bookedPlan).toMatchObject({ week: 1, season: 1, reports: openingPlan.reports });
  expect(bookedPlan.schedule.activities[0]).toEqual(openingPlan.schedule.activities[0]);
  const match = bookedPlan.schedule.activities[1];
  expect(match).toMatchObject({ type: 'schoolMatch', slots: 2 });
  expect(match.instanceId).toEqual(expect.any(String));
  expect(match.instanceId.length).toBeGreaterThan(0);
  expect(match.instanceId).not.toBe(openingPlan.schedule.activities[0].instanceId);
  const nextDay = bookedPlan.schedule.activities[2];
  const { observationGround: firstGround, groundRoster: firstRoster, ...firstBooking } = match;
  const { observationGround: secondGround, groundRoster: secondRoster, ...secondBooking } = nextDay;
  expect(secondBooking).toEqual(firstBooking);
  expect(firstGround).toMatchObject({ season: 1, week: 1, day: 1, country: 'england' });
  expect(secondGround).toMatchObject({
    season: 1, week: 1, day: 2, country: firstGround.country, subRegionId: firstGround.subRegionId,
    groundId: firstGround.groundId, pitchId: firstGround.pitchId, setting: firstGround.setting,
  });
  for (const roster of [firstRoster, secondRoster]) {
    expect(roster.length).toBeGreaterThan(0);
    expect(new Set(roster).size).toBe(roster.length);
  }
  expect(bookedPlan.schedule.activities.slice(3)).toEqual(Array(4).fill(null));
  await expect(itinerary.getByRole('button', { name: /open day — choose work$/i })).toHaveCount(4);
  // Read the real autosave: a toast or in-memory mutation alone is insufficient.
  await expect.poll(() => readUnguidedCheckpoint(page), { timeout: 15_000 })
    .toMatchObject(bookedPlan);
  await expectNoAutomaticGuidance(page);
  await itinerary.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('week1-booked-work-desktop.png') });
  await testInfo.attach('week1-planner-booked-work.json', {
    body: JSON.stringify(bookedPlan, null, 2), contentType: 'application/json',
  });
  await gamePage.advanceCanonicalWeek();
  await expect.poll(() => page.evaluate(() => (window as any).__GAME_STORE__.getState().gameState.currentWeek)).toBe(2);
  await expectUnguidedNavigation(page);
  await expectNoAutomaticGuidance(page);
  await expect.poll(() => readUnguidedCheckpoint(page), { timeout: 15_000 })
    .toMatchObject({ requested: false, week: 2 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const skipReload = page.getByRole('button', { name: /Skip intro|Skip/i });
  if (await skipReload.waitFor({ state: 'visible', timeout: 1_500 }).then(() => true).catch(() => false)) {
    await skipReload.click();
  }
  await page.getByRole('button', { name: 'Continue Career', exact: true }).click();
  await gamePage.waitForScreen('dashboard');
  await expectUnguidedNavigation(page);
  // Career consequences are legitimate persisted content even without a guide.
  // Acknowledge only their real Continue control, without clearing store state.
  await dismissCareerMomentOverlays(page, 5);
  await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeEnabled();
  const desk = page.locator('[data-tutorial-id="dashboard-overview"]');
  await expect(desk).toBeVisible();
  const firstWeekMentor = page.getByRole('dialog', { name: 'Mentor: Good First Week', exact: true });
  // Explicit no-guide careers must never receive the week-two check-in.
  await expect(firstWeekMentor).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectNoAutomaticGuidance(page);
  await desk.scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  // Automatic help must be absent, while an explicit Ask remains available.
  await expectManualHelpAvailable(page, 'dashboard', 'Your Reputation');
  const activeCase = page.getByRole('region', { name: /^Active case$/i });
  const openPlanner = activeCase.getByRole('button', { name: 'Open planner', exact: true });
  const mandate = page.getByRole('region', { name: 'Scouting calendar decision', exact: true });
  const weekBook = page.getByRole('region', { name: 'Agency week', exact: true });
  await expect(mandate.getByRole('button', { name: /Open scouting calendar|Open ›/i })).toBeEnabled();
  await expect(weekBook.getByRole('button', { name: 'Open prospect book' })).toBeEnabled();
  await expect.soft(openPlanner).toBeInViewport({ ratio: 1 });
  const desktopPlanner = await openPlanner.boundingBox();
  await page.screenshot({ path: testInfo.outputPath('week2-desk-desktop-viewport.png') });
  await page.screenshot({ path: testInfo.outputPath('week2-desk-desktop-fullpage.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await desk.scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const mobilePlanner = await openPlanner.boundingBox();
  const mobileNav = await page.getByRole('navigation', { name: 'Youth Scout workspace' }).boundingBox();
  await testInfo.attach('week2-desk-action-bounds.json', {
    body: JSON.stringify({ desktopPlanner, mobilePlanner, mobileNav }, null, 2), contentType: 'application/json',
  });
  await expect.soft(openPlanner).toBeInViewport({ ratio: 1 });
  expect.soft(Boolean(mobilePlanner && mobileNav && mobilePlanner.y + mobilePlanner.height <= mobileNav.y),
    'The active case action must sit above the fixed phone navigation').toBe(true);
  await page.screenshot({ path: testInfo.outputPath('week2-desk-mobile-viewport.png') });
  await page.screenshot({ path: testInfo.outputPath('week2-desk-mobile-fullpage.png'), fullPage: true });
  // Filing reached Planner directly; now exercise its first real nav click.
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('talentscout_seen_nav') ?? '[]'))).not.toContain('calendar');
  await page.locator('[data-tutorial-id="mobile-nav-calendar"]:visible').click();
  await gamePage.waitForScreen('calendar');
  await expect(page.getByRole('heading', { name: /Planner/i })).toBeVisible();
  await expectNoAutomaticGuidance(page);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('talentscout_seen_nav') ?? '[]'))).toContain('calendar');
  await expectManualHelpAvailable(page, 'calendar', 'Weekly Grid');
  await expectUnguidedNavigation(page);
  await page.screenshot({ path: testInfo.outputPath('week2-planner-no-automatic-help-mobile.png'), fullPage: true });
  // Return through the real nav so the final Desk evidence stays comparable.
  await page.locator('[data-tutorial-id="mobile-nav-dashboard"]:visible').click();
  await gamePage.waitForScreen('dashboard');
  await expectNoAutomaticGuidance(page);
  await testInfo.attach('week2-desk-state.json', {
    body: JSON.stringify(await page.evaluate(() => {
      const state = (window as any).__GAME_STORE__.getState().gameState;
      const tutorial = (window as any).__TUTORIAL_STORE__.getState();
      return { week: state.currentWeek, season: state.currentSeason, openingCase: state.openingCase, reportCount: Object.keys(state.reports).length, guidedSessionRequested: state.guidedSessionRequested, tutorialActive: tutorial.tutorialActive, guidedSessionActive: tutorial.guidedSessionActive, activeScreenGuide: tutorial.activeScreenGuide, activeHint: tutorial.activeHint, pendingScreenGuide: tutorial.pendingScreenGuide };
    }), null, 2), contentType: 'application/json',
  });
  expect(missingAssets).toEqual([]);
  await telemetry.mark("week-two-after-persisted-restarts");
  await telemetry.finish();
  await openPlanner.click();
  await gamePage.waitForScreen('calendar');
  gamePage.expectNoConsoleErrors();
});

test("primary Start Career play-first flow persists cleanly after switching Scout Card preset and reloading", async ({ page, gamePage }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    localStorage.removeItem("talentscout_tutorial");
    localStorage.removeItem("talentscout_player_experience");
  });

  await page.goto("/play");
  const skip = page.getByRole("button", { name: /Skip intro|Skip/i });
  if (await skip.waitFor({ state: "visible", timeout: 2_000 }).then(() => true).catch(() => false)) {
    await skip.click();
  }

  // Click the primary Start Career play-first button (not Custom Setup)
  await page.getByRole("button", { name: /Start Career/i }).click();
  await expect(page.getByRole("button", { name: /Head to the Touchline/i })).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: /Head to the Touchline/i }).click();

  await gamePage.waitForScreen("observation", 60_000);
  const beginBtn = page.getByTestId("fieldwork-begin");
  if (await beginBtn.waitFor({ state: "visible", timeout: 3_000 }).then(() => true).catch(() => false)) {
    await beginBtn.click();
  }

  // Mark one named play and finish the opening match
  await markNamedFieldAccount(page);
  const finishBtn = page.getByTestId("fieldwork-finish");
  if (await finishBtn.waitFor({ state: "visible", timeout: 3_000 }).then(() => true).catch(() => false)) {
    await finishBtn.click();
  }
  const debriefConfirm = page.getByTestId("fieldwork-debrief-confirm");
  if (await debriefConfirm.waitFor({ state: "visible", timeout: 5_000 }).then(() => true).catch(() => false)) {
    await debriefConfirm.click();
  }

  await gamePage.waitForScreen("openingDiscovery", 20_000);
  await page.getByRole("button", { name: /Keep the name private/i }).click();

  // Sign Your Scout Card appears — rename scout AND switch Instinct preset (which previously broke runManifest!)
  await expect(page.getByRole("heading", { name: /Sign Your Scout Card/i })).toBeVisible({ timeout: 15_000 });
  await page.getByRole("textbox", { name: "Scout Name" }).fill("Jordan Blake");
  await page.getByRole("button", { name: /Pitchside Instinct/i }).click();
  await page.getByRole("button", { name: /Start My Career/i }).click();

  await gamePage.waitForScreen("reportWriter", 30_000);
  // Ensure autosave succeeds with ZERO Autosave failed error banners
  await expect(page.getByText(/Autosave failed/i)).toHaveCount(0);
  await expect.poll(async () => {
    const save = await readNativeSave(page, 0, ["scout", "runManifest"]);
    return save?.state?.scout ? `${save.state.scout.firstName} ${save.state.scout.lastName}` : null;
  }, { timeout: 20_000 }).toBe("Jordan Blake");
  await expect(page.getByText(/Autosave failed/i)).toHaveCount(0);

  // Reload the page cleanly and verify Continue Career resumes without error
  await page.reload();
  const skipAfterReload = page.getByRole("button", { name: /Skip intro|Skip/i });
  if (await skipAfterReload.waitFor({ state: "visible", timeout: 2_000 }).then(() => true).catch(() => false)) {
    await skipAfterReload.click();
  }
  const continueBtn = page.getByRole("button", { name: /Continue Career/i });
  await expect(continueBtn).toBeVisible({ timeout: 15_000 });
  await continueBtn.click();
  await expect(page.getByText(/Autosave failed/i)).toHaveCount(0);
  gamePage.expectNoConsoleErrors();
});

