import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures";
import type { GamePage } from "../fixtures";
import { SELECTORS } from "../helpers/selectors";
import { getDefaultSkillAllocations } from "../helpers/state-injection";
import { seedStructuredEvidenceForPlayer } from "../helpers/structured-evidence";

async function expectNoBlockingViolations(page: Page, state: string) {
  // Screen changes use a 150 ms opacity transition. Scan the settled UI so
  // Axe measures the authored palette rather than a transient fade frame.
  await page.waitForTimeout(200);
  const result = await new AxeBuilder({ page }).analyze();
  const blocking = result.violations
    .filter((violation) => violation.impact === "critical" || violation.impact === "serious")
    .map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      targets: violation.nodes.map((node) => node.target.join(" ")),
    }));

  expect(blocking, `${state} has serious or critical accessibility violations`).toEqual([]);
}

async function prepareAcademyCase(gamePage: GamePage) {
  await gamePage.goto();
  await gamePage.injectState({
    currentWeek: 3,
    currentSeason: 1,
    scout: { primarySpecialization: "youth", reputation: 50 },
  });
  const setup = await gamePage.page.evaluate(() => {
    const store = (window as any).__GAME_STORE__;
    const state = store.getState().gameState;
    const youth = Object.values(state.unsignedYouth)[0] as any;
    const sourceBrief = Object.values(state.youthRecruitmentBriefs)[0] as any;
    if (!youth || !sourceBrief) throw new Error("Academy accessibility fixture unavailable");
    const player = youth.player;
    const observation = {
      id: `axe_academy_obs_${player.id}`,
      playerId: player.id,
      scoutId: state.scout.id,
      sourceSessionId: "axe_academy_session",
      week: state.currentWeek,
      season: state.currentSeason,
      context: "schoolMatch",
      attributeReadings: ["pace", "decisionMaking", "teamwork"].map((attribute) => ({
        attribute,
        perceivedValue: player.attributes[attribute],
        confidence: 0.78,
        observationCount: 2,
        rangeLow: Math.max(1, player.attributes[attribute] - 1),
        rangeHigh: Math.min(20, player.attributes[attribute] + 1),
      })),
      notes: ["Accessible academy case evidence."],
      flaggedMoments: [],
    };
    const brief = {
      ...sourceBrief,
      requiredPositions: [player.position],
      preferredRole: undefined,
      maxAge: Math.max(sourceBrief.maxAge, player.age),
      weeklyWageBudget: 2_000,
      competitionPressure: 72,
      initialCompetitionPressure: 72,
      status: "open",
    };
    store.getState().loadGame({
      ...state,
      unsignedYouth: {
        ...state.unsignedYouth,
        [youth.id]: {
          ...youth,
          discoveredBy: [...new Set([...youth.discoveredBy, state.scout.id])],
        },
      },
      observations: { ...state.observations, [observation.id]: observation },
      youthRecruitmentBriefs: { [brief.id]: brief },
    });
    store.getState().selectPlayer(player.id);
    store.getState().setScreen("playerProfile");
    return { playerId: player.id };
  });
  await seedStructuredEvidenceForPlayer(gamePage.page, setup.playerId);
  return setup;
}

test.describe("Youth Early Access accessibility", () => {
  test.setTimeout(120_000);

  test("quick-save shortcuts write manual slots and ask before replacing a full slot", async ({ gamePage, page }) => {
    await gamePage.goto();
    await gamePage.injectState({ currentWeek: 7, scout: { firstName: "Key", lastName: "Scout" } });
    const localSaves = () => page.evaluate(async () => {
      const store = (window as any).__GAME_STORE__;
      await store.getState().refreshSaveSlots();
      return store.getState().saveSlots.map((row: {
        slot: number; savedAt: number; source: string; week: number; scoutName: string;
      }) => ({
        slot: row.slot, savedAt: row.savedAt, source: row.source, week: row.week, scoutName: row.scoutName,
      })).sort((a: { slot: number }, b: { slot: number }) => a.slot - b.slot);
    });
    await expect.poll(async () => (await localSaves())[0]?.slot).toBe(0);
    const [autosaveBefore] = await localSaves();
    for (let slot = 1; slot <= 5; slot++) {
      await page.keyboard.press(slot % 2 ? "Control+s" : "Meta+s");
      await expect(page.getByRole("status").filter({ hasText: `Saved to slot ${slot}` })).toBeVisible({ timeout: 20_000 });
      expect(await gamePage.getCurrentScreen()).toBe("dashboard");
    }
    const fullSlots = await localSaves();
    expect(fullSlots[0]).toEqual(autosaveBefore);
    expect(fullSlots.slice(1).map((row: { slot: number }) => row.slot)).toEqual([1, 2, 3, 4, 5]);
    for (const row of fullSlots.slice(1)) {
      expect(row).toMatchObject({ source: "local", week: 7, scoutName: "Key Scout" });
    }
    await page.keyboard.press("Control+s");
    const manager = page.getByRole("dialog", { name: "Save and Load Game" });
    await expect(manager).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(manager).toBeHidden();
    expect(await localSaves()).toEqual(fullSlots);
    gamePage.expectNoConsoleErrors();
  });

  test("a dirty report draft keeps edits and restores keyboard focus until discard is confirmed", async ({ gamePage, page }) => {
    await prepareAcademyCase(gamePage);
    await page.getByRole("button", { name: "Write the report", exact: true }).click();
    await page.getByRole("tab", { name: /^Build the case\b/ }).click();
    const audience = page.getByRole("combobox", { name: "Intended audience" });
    await audience.selectOption("client");
    await audience.focus();
    expect(await audience.evaluate((select) => select.matches(":open"))).toBe(false);
    await page.keyboard.press("Escape");

    const dialog = page.getByRole("dialog", { name: "Discard this report draft?" });
    const keep = dialog.getByRole("button", { name: "Keep writing" });
    const discard = dialog.getByRole("button", { name: "Discard draft" });
    await expect(keep).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(discard).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(keep).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(audience).toBeFocused();
    await expect(audience).toHaveValue("client");

    const back = page.getByRole("button", { name: "Back to player profile" });
    await back.click();
    await keep.click();
    await expect(back).toBeFocused();
    await expect(audience).toHaveValue("client");
    await back.press("Enter");
    await discard.click();
    await gamePage.waitForScreen("playerProfile");
    await expect(page.getByRole("heading", { name: "Recruitment fit" })).toBeVisible();
    gamePage.expectNoConsoleErrors();
  });

  test("the settings keyboard shortcut opens preferences and the reduced-motion switch controls the week journey", async ({ gamePage, page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await gamePage.goto();
    await gamePage.injectState({ currentWeek: 12 });
    const settingsButton = page.getByRole("button", { name: "Settings", exact: true });
    await expect(settingsButton).toBeVisible();
    await page.keyboard.press("Control+,");
    await gamePage.waitForScreen("settings");
    await page.getByRole("tab", { name: "Accessibility" }).click();
    const motion = page.getByRole("switch", { name: "Toggle reduced motion" });
    await expect(motion).not.toBeChecked();
    await motion.press("Space");
    await expect(motion).toBeChecked();
    await expect(page.locator("html")).toHaveClass(/\breduced-motion\b/);

    await page.keyboard.press("Escape");
    await gamePage.waitForScreen("dashboard");
    await expect(page.getByRole("heading", { name: "The scouting desk" })).toBeVisible();
    await page.keyboard.press("Meta+,");
    await gamePage.waitForScreen("settings");
    await page.getByRole("tab", { name: "Accessibility" }).click();
    await expect(motion).toBeChecked();
    await page.evaluate(() => {
      const store = (window as any).__GAME_STORE__.getState();
      store.autoSchedule();
      store.startWeekSimulation();
    });
    await expect(page.getByTestId("week-journey-screen")).toHaveAttribute("data-reduced-motion", "true");
    await expect(page.getByTestId("weekly-progress-fill")).toHaveAttribute("data-reduced-motion", "true");
    gamePage.expectNoConsoleErrors();
  });

  test("career progress bars expose their metric names, bounds and current values", async ({ gamePage, page }) => {
    await gamePage.goto();
    await gamePage.injectState({ scout: { reputation: 47, skillXp: { playerJudgment: 4, potentialAssessment: 7 } } });
    const reputation = page.getByRole("progressbar", { name: "Reputation", exact: true });
    await expect(reputation).toHaveAttribute("aria-valuenow", "47");
    await expect(reputation).toHaveAttribute("aria-valuemin", "0");
    await expect(reputation).toHaveAttribute("aria-valuemax", "100");
    await gamePage.navigateTo("career");
    await page.getByRole("tab", { name: "Development" }).click();
    for (const [name, key] of [
      ["Player Judgment", "scout.skills.playerJudgment"],
      ["Potential Assessment", "scout.skills.potentialAssessment"],
      ["Youth specialization mastery", "scout.specializationLevel"],
    ]) {
      const bar = page.getByRole("progressbar", { name, exact: true });
      await expect(bar).toHaveAttribute("aria-valuemin", "0");
      await expect(bar).toHaveAttribute("aria-valuemax", "20");
      await expect(bar).toHaveAttribute("aria-valuenow", String(await gamePage.getGameStateValue(key)));
    }
    for (const [name, skill, xp] of [
      ["Player Judgment", "playerJudgment", 4],
      ["Potential Assessment", "potentialAssessment", 7],
    ] as const) {
      const level = Number(await gamePage.getGameStateValue(`scout.skills.${skill}`));
      expect(await gamePage.getGameStateValue(`scout.skillXp.${skill}`)).toBe(xp);
      const progress = page.getByRole("progressbar", { name: `${name} XP`, exact: true });
      await expect(progress).toHaveAttribute("aria-valuemin", "0");
      await expect(progress).toHaveAttribute("aria-valuemax", String(level * 10));
      await expect(progress).toHaveAttribute("aria-valuenow", String(xp));
    }
    gamePage.expectNoConsoleErrors();
  });

  test("mobile main menu and all four creation steps have no blocking axe violations", async ({ gamePage }) => {
    await gamePage.page.setViewportSize({ width: 390, height: 844 });
    await gamePage.goto();
    await gamePage.page.locator(SELECTORS.newGameButton).first().waitFor({ state: "visible" });

    await expectNoBlockingViolations(gamePage.page, "mobile main menu");

    await gamePage.page.locator(SELECTORS.newGameButton).first().click();
    await expect(
      gamePage.page.getByRole("heading", { name: "Your Identity" }),
    ).toBeVisible();
    await expectNoBlockingViolations(gamePage.page, "mobile identity step");

    await gamePage.page.locator("#scout-first-name").fill("Access");
    await gamePage.page.locator("#scout-last-name").fill("Scout");
    await gamePage.page.getByRole("button", { name: "Continue" }).click();
    await expect(
      gamePage.page.getByRole("heading", { name: "Customize Your Skills" }),
    ).toBeVisible();
    await expectNoBlockingViolations(gamePage.page, "mobile skills step");

    for (const [skill, points] of Object.entries(getDefaultSkillAllocations("youth"))) {
      for (let index = 0; index < points; index++) {
        await gamePage.page.getByRole("button", { name: `Increase ${skill}` }).click();
      }
    }
    await gamePage.page.getByRole("button", { name: "Continue" }).click();
    await expect(
      gamePage.page.getByRole("heading", { name: "Build Your World" }),
    ).toBeVisible();
    await expectNoBlockingViolations(gamePage.page, "mobile world step");

    await gamePage.page.getByRole("button", { name: "Continue" }).click();
    await expect(
      gamePage.page.getByRole("heading", { name: "Review & Begin" }),
    ).toBeVisible();
    await expectNoBlockingViolations(gamePage.page, "mobile review step");
  });

  test("mobile dashboard and calendar have no blocking axe violations", async ({ gamePage }) => {
    await gamePage.page.setViewportSize({ width: 390, height: 844 });
    await gamePage.goto();
    await gamePage.startNewGame({
      firstName: "Access",
      lastName: "Scout",
      specialization: "youth",
    });
    await expect(gamePage.page.getByRole("heading", { name: "The scouting desk" })).toBeVisible();
    await gamePage.page.waitForTimeout(1_000);
    const achievementDismiss = gamePage.page.getByRole("button", {
      name: "Dismiss achievement notification",
    });
    if (await achievementDismiss.isVisible({ timeout: 500 }).catch(() => false)) {
      await achievementDismiss.click();
      await gamePage.page.waitForTimeout(250);
    }

    await expectNoBlockingViolations(gamePage.page, "mobile dashboard");

    await gamePage.page.getByRole("button", { name: "Open navigation menu" }).click();
    await gamePage.navigateTo("calendar");
    await expectNoBlockingViolations(gamePage.page, "mobile calendar");
  });

  test("planner warning dialog has a name, traps focus, closes by keyboard, and restores context", async ({ gamePage }) => {
    await gamePage.goto();
    await gamePage.injectLateGameState("youth");
    await gamePage.injectState({
      schedule: { activities: Array(7).fill(null) },
    });
    await gamePage.setScreen("calendar");

    const advanceWeek = gamePage.page.getByRole("button", { name: "Advance Week" });
    await advanceWeek.click();
    const dialog = gamePage.page.getByRole("dialog", { name: "Unplanned Days" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Go Back" })).toBeFocused();
    await expectNoBlockingViolations(gamePage.page, "planner unplanned-days dialog");

    await gamePage.page.keyboard.press("Shift+Tab");
    await expect(dialog.getByRole("button", { name: "Advance" })).toBeFocused();
    await gamePage.page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Go Back" })).toBeFocused();
    await gamePage.page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(advanceWeek).toBeFocused();
  });

  test("the six core workspaces have no blocking axe violations on desktop or mobile", async ({ gamePage }) => {
    const workspaces = [
      ["dashboard", "The scouting desk"],
      ["calendar", "Planner"],
      ["youthScouting", "Prospects"],
      ["reportHistory", "Reports"],
      ["internationalView", "World"],
      ["career", "Career"],
    ] as const;

    await gamePage.goto();
    await gamePage.injectLateGameState("youth");

    for (const viewport of [
      { name: "desktop", width: 1440, height: 900 },
      { name: "mobile", width: 390, height: 844 },
    ] as const) {
      await gamePage.page.setViewportSize({ width: viewport.width, height: viewport.height });

      for (const [screen, label] of workspaces) {
        await gamePage.setScreen(screen);
        await gamePage.page.waitForTimeout(250);
        await expectNoBlockingViolations(
          gamePage.page,
          `${viewport.name} ${label}`,
        );
      }
    }
  });

  test("academy dossier, professional report writer, and report detail are accessible", async ({ gamePage }) => {
    await prepareAcademyCase(gamePage);

    for (const viewport of [
      { name: "desktop", width: 1440, height: 900 },
      { name: "mobile", width: 390, height: 844 },
    ] as const) {
      await gamePage.page.setViewportSize({ width: viewport.width, height: viewport.height });
      await gamePage.setScreen("playerProfile");
      await expect(gamePage.page.getByRole("heading", { name: "Recruitment fit" })).toBeVisible();
      await expectNoBlockingViolations(gamePage.page, `${viewport.name} academy dossier`);

      await gamePage.page.getByRole("button", { name: "Write the report", exact: true }).click();
      await gamePage.waitForScreen("reportWriter");
      await expect(gamePage.page.getByRole("heading", { name: "Write Scouting Report" })).toBeVisible();
      await expect(gamePage.page.getByRole("heading", { name: "Answer a real club need" })).toBeVisible();
      await expectNoBlockingViolations(gamePage.page, `${viewport.name} professional report writer`);
    }

    await gamePage.page.setViewportSize({ width: 1440, height: 900 });
    await gamePage.submitCurrentReportViaUI("recommend");
    await gamePage.waitForScreen("reportHistory");
    await gamePage.page.getByRole("button", { name: /View full report/ }).first().click();
    await expect(gamePage.page.getByRole("dialog", { name: /Report for/ })).toBeVisible();
    await expectNoBlockingViolations(gamePage.page, "desktop professional report detail dialog");
  });

  test("tier-five political choices are keyboard operable and have no blocking violations", async ({ gamePage }) => {
    await gamePage.goto();
    await gamePage.injectState({
      currentWeek: 12,
      currentSeason: 1,
      scout: {
        // Political leadership choices are part of the shipped Youth Scout
        // career ceiling. First Team Scout is a planned mode and deliberately
        // cannot be loaded in the Early Access save gate.
        primarySpecialization: "youth",
        careerTier: 5,
        careerPath: "club",
        reputation: 62,
        fatigue: 20,
      },
    });
    await gamePage.page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      const state = store.getState().gameState;
      const clubId = Object.keys(state.clubs)[0];
      const manager = state.managerProfiles[clubId];
      store.getState().loadGame({
        ...state,
        scout: {
          ...state.scout,
          careerTier: 5,
          careerPath: "club",
          careerPathChosen: true,
          currentClubId: clubId,
          managerRelationship: {
            managerName: manager.managerName,
            trust: 55,
            influence: 48,
            scoutingPreference: manager.preference,
            meetingsThisSeason: 0,
          },
        },
        boardProfile: {
          personality: "ambitious",
          patience: 65,
          satisfactionLevel: 58,
          budgetMultiplier: 1,
          ultimatumIssued: false,
          recentDirectives: [],
        },
      });
      store.getState().setScreen("career");
    });

    await gamePage.page.getByText("Club politics", { exact: true }).first().click();
    const managerEvidence = gamePage.page.getByRole("radio", { name: /Present the evidence/i });
    const managerListen = gamePage.page.getByRole("radio", { name: /Listen & align/i });
    await managerListen.focus();
    await gamePage.page.keyboard.press("ArrowDown");
    await expect(managerEvidence).toBeChecked();

    const boardVision = gamePage.page.getByRole("radio", { name: /Pitch the vision/i });
    const boardAccountability = gamePage.page.getByRole("radio", { name: /Own the results/i });
    await boardAccountability.focus();
    await gamePage.page.keyboard.press("ArrowUp");
    await expect(boardVision).toBeChecked();

    await gamePage.page.getByRole("button", { name: /Meet Manager/ }).click();
    await expect(gamePage.page.getByTestId("manager-meeting-outcome")).toBeVisible();
    await expect(gamePage.page.getByRole("button", { name: /Meet Manager/ })).toBeDisabled();
    await gamePage.page.getByRole("button", { name: /Meet Board/ }).click();
    await expect(gamePage.page.getByTestId("board-meeting-outcome")).toBeVisible();
    await expect(gamePage.page.getByRole("button", { name: /Meet Board/ })).toBeDisabled();

    await expectNoBlockingViolations(gamePage.page, "desktop tier-five political choices");
    await gamePage.page.setViewportSize({ width: 390, height: 844 });
    await expectNoBlockingViolations(gamePage.page, "mobile tier-five political outcomes");
  });
});
