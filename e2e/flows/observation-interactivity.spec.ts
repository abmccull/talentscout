import AxeBuilder from "@axe-core/playwright";
import { findWitnessedSubject } from "../helpers/eyeTestWatch";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "../fixtures";

test.describe("witnessed field account", () => {
  test.use({hasTouch:true});
  test.beforeEach(async ({gamePage,page}) => {
    await page.setViewportSize({width:390,height:844});
    await gamePage.goto();
    await gamePage.injectMidGameState("youth");
    await gamePage.startObservationSession("schoolMatch");
    await page.getByTestId("fieldwork-begin").click();
  });

  test("a keyboard scout can record uncertainty without upgrading the witnessed account", async ({page,gamePage})=>{
    const reader=await findWitnessedSubject(page);
    const before=await reader.getByTestId("fieldwork-clip-action").innerText();
    const detailsSummary = reader.locator("summary").filter({ hasText: /Detailed Note/i });
    await detailsSummary.click();
    await reader.getByLabel(/What to test next watch/i).fill("Watch against a narrower defence.");
    const retest = reader.getByTestId("verdict-retest");
    await retest.focus();
    await page.keyboard.press("Enter");
    const mark = reader.getByTestId("fieldwork-mark");
    await mark.focus();
    await page.keyboard.press("Enter");
    const [stored]=await page.evaluate(()=>(window as any).__GAME_STORE__.getState().activeSession.eyeTestMarks);
    expect(stored).toMatchObject({reaction:"interesting",nextTest:"Watch against a narrower defence."});
    expect(stored.description).toContain(before);
    const axe=await new AxeBuilder({page}).include('[data-testid="fieldwork-reader"]').analyze();
    expect(axe.violations.filter(v=>v.impact==="serious" || v.impact==="critical")).toEqual([]);
    gamePage.expectNoConsoleErrors();
  });

  test("an unknown shirt can be filed without discovering or rewarding a new player",async({page})=>{
    const authority=()=>page.evaluate(()=>{
      const g=(window as any).__GAME_STORE__.getState().gameState;
      return {observations:Object.keys(g.observations),insight:g.scout.insightState?.points ?? 0,discoveries:g.discoveryRecords};
    });
    const before=await authority();
    const reader=await findWitnessedSubject(page,/^(Home|Away) \d+$/);
    const strength = reader.getByTestId("verdict-strength");
    await strength.tap();
    const mark=reader.getByTestId("fieldwork-mark");
    expect((await mark.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await mark.tap();
    const finish = reader.getByTestId("fieldwork-finish");
    if (await finish.waitFor({ state: "visible", timeout: 1_500 }).then(() => true).catch(() => false)) {
      await finish.tap();
    }
    const debriefConfirm = page.getByTestId("fieldwork-debrief-confirm");
    if (await debriefConfirm.waitFor({ state: "visible", timeout: 1_500 }).then(() => true).catch(() => false)) {
      await debriefConfirm.tap();
    }
    const marks=await page.evaluate(()=>Object.values((window as any).__GAME_STORE__.getState().gameState.reflectionJournal).flatMap((e:any)=>e.eyeTestMarks ?? []));
    expect(marks).toContainEqual(expect.objectContaining({contextual:true}));
    expect(await authority()).toEqual(before);
  });

  test("reader and controls fit tablet widths with no horizontal scrolling",async({page})=>{
    for(const width of [768,1023]){
      await page.setViewportSize({width,height:900});
      const reader=page.getByTestId("fieldwork-reader");
      expect(await reader.evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(width);
      await expect(reader.getByTestId("fieldwork-finish")).toBeEnabled();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
    }
  });
});

test.describe("observation choice and insight integrity", () => {
  test.use({ hasTouch: true });

  test.beforeEach(async ({ gamePage }) => {
    await gamePage.page.setViewportSize({ width: 390, height: 844 });
    await gamePage.goto();
    await gamePage.injectMidGameState("youth");
  });

  test("investigation consequence is store-backed, immutable, and restored after load", async ({ gamePage }) => {
    const page = gamePage.page;
    await gamePage.startObservationSession("followUpSession");
    await page.getByRole("button", { name: /^Begin Observation$/ }).click();

    const before = await page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      const session = store.getState().activeSession;
      const phase = session.phases[session.currentPhaseIndex];
      const node = phase.dialogueNodes[0];
      const option = node.options.find((candidate: any) =>
        candidate.requiresRelationship === undefined
          || candidate.requiresRelationship <= (session.sourceRelationshipScore ?? 0),
      );
      if (!option) throw new Error("No unlocked dialogue option");
      return {
        nodeId: node.id,
        optionId: option.id,
        alternateId: node.options.find((candidate: any) => candidate.id !== option.id)?.id,
        contactId: session.sourceContactId,
        insight: session.insightPointsEarned,
        relationship: session.sourceContactId
          ? store.getState().gameState.contacts[session.sourceContactId].relationship
          : undefined,
      };
    });

    const selectedButton = page.getByTestId(`dialogue-option-${before.optionId}`);
    await selectedButton.click();
    await expect(selectedButton).toHaveAttribute("aria-pressed", "true");
    await expect(selectedButton).toBeDisabled();

    const selected = await page.evaluate(({ nodeId, optionId, alternateId }) => {
      const store = (window as any).__GAME_STORE__;
      store.getState().selectDialogueOption(nodeId, optionId);
      if (alternateId) store.getState().selectDialogueOption(nodeId, alternateId);
      const session = store.getState().activeSession;
      const phase = session.phases[session.currentPhaseIndex];
      const resolution = phase.dialogueChoiceResolutions[nodeId];
      const contact = resolution.sourceContactId
        ? store.getState().gameState.contacts[resolution.sourceContactId]
        : undefined;
      return {
        insight: session.insightPointsEarned,
        optionId: phase.selectedDialogueOptionIds[nodeId],
        relationship: contact?.relationship,
        relationshipDeltaApplied: resolution.relationshipDeltaApplied,
      };
    }, before);
    expect(selected.optionId).toBe(before.optionId);
    expect(selected.insight).toBeGreaterThanOrEqual(before.insight);
    if (before.relationship !== undefined) {
      expect(selected.relationship).toBe(before.relationship + selected.relationshipDeltaApplied);
    }

    await page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      const serialized = JSON.parse(JSON.stringify(store.getState().gameState));
      store.getState().loadGame(serialized);
    });
    await expect(page.getByTestId(`dialogue-option-${before.optionId}`)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByTestId(`dialogue-option-${before.optionId}`)).toBeDisabled();
    const afterReload = await page.evaluate(({ nodeId, alternateId }) => {
      const store = (window as any).__GAME_STORE__;
      if (alternateId) store.getState().selectDialogueOption(nodeId, alternateId);
      const session = store.getState().activeSession;
      const phase = session.phases[session.currentPhaseIndex];
      return {
        insight: session.insightPointsEarned,
        optionId: phase.selectedDialogueOptionIds[nodeId],
      };
    }, before);
    expect(afterReload).toEqual({ insight: selected.insight, optionId: before.optionId });
    gamePage.expectNoConsoleErrors();
  });

  test("analysis selection remains locked across remount and serialized reload", async ({ gamePage }) => {
    const page = gamePage.page;
    await gamePage.startObservationSession("databaseQuery");
    await page.getByRole("button", { name: /^Begin Observation$/ }).click();

    const points = await page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      const session = store.getState().activeSession;
      const phase = session.phases[session.currentPhaseIndex];
      return phase.dataPoints.map((point: any) => point.id);
    });
    await page.getByTestId(`analysis-data-point-${points[0]}`).click();
    const selectedInsight = await page.evaluate(() =>
      (window as any).__GAME_STORE__.getState().activeSession.insightPointsEarned,
    );

    await page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      store.setState({ currentScreen: "dashboard" });
    });
    await page.waitForTimeout(50);
    await page.evaluate(() =>
      (window as any).__GAME_STORE__.getState().setScreen("observation"),
    );
    await expect(page.getByTestId(`analysis-data-point-${points[0]}`)).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await page.evaluate(({ first, second }) => {
      const store = (window as any).__GAME_STORE__;
      store.getState().selectDataPoint(first);
      if (second) store.getState().selectDataPoint(second);
      const serialized = JSON.parse(JSON.stringify(store.getState().gameState));
      store.getState().loadGame(serialized);
      if (second) store.getState().selectDataPoint(second);
    }, { first: points[0], second: points[1] });
    await expect(page.getByTestId(`analysis-data-point-${points[0]}`)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator('[data-testid^="analysis-data-point-"]:not([disabled])')).toHaveCount(0);
    expect(await page.evaluate(() =>
      (window as any).__GAME_STORE__.getState().activeSession.insightPointsEarned,
    )).toBe(selectedInsight);
    gamePage.expectNoConsoleErrors();
  });

  test("insight dialog explains blocked actions and preserves keyboard context", async ({ gamePage }) => {
    const page = gamePage.page;
    await gamePage.startObservationSession("databaseQuery");
    await page.getByRole("button", { name: /^Begin Observation$/ }).click();
    await page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      const gameState = store.getState().gameState;
      store.setState({
        gameState: {
          ...gameState,
          scout: {
            ...gameState.scout,
            insightState: {
              points: 4,
              capacity: 60,
              cooldownWeeksRemaining: 0,
              lifetimeUsed: 0,
              lifetimeEarned: 4,
              lastUsedWeek: 0,
              history: [],
            },
          },
        },
      });
    });

    const trigger = page
      .getByTestId("mobile-observation-controls")
      .getByRole("button", { name: "Use Insight action" });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Insight Actions" });
    await expect(dialog).toBeVisible();
    await expect(page.getByRole("button", { name: "Close insight panel" })).toBeFocused();
    const hiddenNature = page.getByTestId("insight-action-hiddenNature");
    await expect(hiddenNature).toBeDisabled();
    await expect(hiddenNature).toContainText("Not enough Insight Points. Need 25, have 4.");
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.getByRole("button", { name: /^Close$/ })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Close insight panel" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();

    await page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      const gameState = store.getState().gameState;
      store.setState({
        gameState: {
          ...gameState,
          scout: {
            ...gameState.scout,
            insightState: {
              ...gameState.scout.insightState,
              points: 50,
              cooldownWeeksRemaining: 2,
            },
          },
        },
      });
    });
    await trigger.click();
    await expect(page.getByTestId("insight-action-hiddenNature")).toContainText(
      "Insight is on cooldown for 2 more weeks.",
    );
    await expect(page.getByTestId("insight-action-hiddenNature")).toBeDisabled();
    await expect(dialog).toBeVisible();
    gamePage.expectNoConsoleErrors();
  });
});

test.describe("normal-motion mobile workspace anchoring", () => {
  test.use({ hasTouch: true, contextOptions: { reducedMotion: "no-preference" } });

  test.beforeEach(async ({ gamePage }) => {
    const page = gamePage.page;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await gamePage.goto();
    // Synthetic mid-career boundary only; preferences, navigation, scrolling
    // and observation progression below use the actual rendered controls.
    await gamePage.injectMidGameState("youth");
    await page.getByRole("button", { name: "Open navigation menu", exact: true }).click();
    await gamePage.navigateTo("settings");
    await page.getByRole("tab", { name: "Accessibility", exact: true }).click();
    const reduceMotion = page.getByRole("switch", { name: "Toggle reduced motion", exact: true });
    // Persist false through the real setting action, even when false is the default.
    if (await reduceMotion.getAttribute("aria-checked") === "false") await reduceMotion.click();
    await expect(reduceMotion).toHaveAttribute("aria-checked", "true");
    await reduceMotion.click();
    await expect(reduceMotion).toHaveAttribute("aria-checked", "false");
    await expect(page.locator("html")).not.toHaveClass(/\breduced-motion\b/);
    expect(await page.evaluate(() => ({
      osReducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      gameReducedMotion: JSON.parse(localStorage.getItem("talentscout_settings") ?? "{}").reducedMotion,
    }))).toEqual({ osReducedMotion: false, gameReducedMotion: false });
  });

  async function settleScreen(screen: Locator) {
    await expect(screen).toBeVisible();
    await expect.poll(() => screen.evaluate((element) =>
      element.getAnimations().every((animation) => animation.playState === "finished"),
    )).toBe(true);
    const style = await screen.evaluate((element) => ({
      transform: getComputedStyle(element).transform,
      animationName: getComputedStyle(element).animationName,
      durationSeconds: parseFloat(getComputedStyle(element).animationDuration),
    }));
    // Do not let an inherited reduced-motion configuration hide this regression.
    expect(style.animationName).not.toBe("none");
    expect(style.durationSeconds).toBeGreaterThan(0.001);
    return style;
  }

  async function bounds(control: Locator) {
    return control.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
    });
  }

  function expectViewportAnchor(box: Awaited<ReturnType<typeof bounds>>, edge: "top" | "bottom") {
    expect.soft(box.x).toBeGreaterThanOrEqual(0);
    expect.soft(box.right).toBeLessThanOrEqual(391);
    expect.soft(box.y).toBeGreaterThanOrEqual(0);
    expect.soft(box.bottom).toBeLessThanOrEqual(845);
    expect.soft(Math.abs(edge === "top" ? box.y : box.bottom - 844)).toBeLessThanOrEqual(1);
  }

  async function scrollContent(screen: Locator) {
    // Keep the same node for both measurements even with nested notebook / film panes.
    return screen.evaluate((root) => {
      const candidates = [
        ...root.querySelectorAll<HTMLElement>(".overflow-y-auto"),
        document.getElementById("game-main"),
        document.scrollingElement,
      ].filter((node): node is HTMLElement => node instanceof HTMLElement && !!node.clientHeight);
      const room = (node: HTMLElement) => node.scrollHeight - node.clientHeight;
      const target = candidates.sort((a, b) => room(b) - room(a))[0];
      if (!target || room(target) < 100) throw new Error("The seeded workspace needs a scrollable content pane");
      target.scrollTop = 0;
      const beforeTop = target.scrollTop;
      target.scrollTop = 600;
      if (target.scrollTop - beforeTop < 100) throw new Error("The content pane did not scroll");
      return { beforeTop, afterTop: target.scrollTop };
    });
  }

  test("mobile reader keeps Next passage reachable beside the animated pitch", async ({ gamePage }, testInfo) => {
    const page = gamePage.page;
    await gamePage.startObservationSession("schoolMatch");
    await page.getByTestId("fieldwork-begin").tap();
    const reader = page.getByTestId("fieldwork-reader");
    const next = reader.getByTestId("fieldwork-next");
    const finish = reader.getByTestId("fieldwork-finish");
    const centerIsReachable = (control: Locator) => control.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
    });

    await expect(reader.getByTestId("isometric-tactical-pitch")).toBeVisible();
    await next.scrollIntoViewIfNeeded();
    await expect(next).toHaveCount(1);
    await expect(next).toBeInViewport({ ratio: 1 });
    expect(await centerIsReachable(next)).toBe(true);
    const expanded = await bounds(next);
    await testInfo.attach("touchline-before-advance", { body: await page.screenshot(), contentType: "image/png" });
    expectViewportAnchor(await bounds(page.getByRole("banner")), "top");

    await finish.scrollIntoViewIfNeeded();
    await expect(finish).toBeInViewport({ ratio: 1 });
    expect(await centerIsReachable(finish)).toBe(true);
    expect((await bounds(next)).bottom).toBeLessThan((await bounds(finish)).y);

    const before = (await gamePage.getActiveSession())!.currentPhaseIndex;
    await next.scrollIntoViewIfNeeded();
    await next.tap();
    await expect.poll(async () => (await gamePage.getActiveSession())!.currentPhaseIndex).toBe(before + 1);
    await testInfo.attach("expanded-pitch-control-geometry", {
      body: JSON.stringify({ expanded, before, after: (await gamePage.getActiveSession())!.currentPhaseIndex }, null, 2),
      contentType: "application/json",
    });
    gamePage.expectNoConsoleErrors();
  });
  test("normal motion keeps mobile workspace header and navigation anchored while content scrolls", async ({ gamePage }, testInfo) => {
    const page = gamePage.page;
    await gamePage.navigateTo("calendar");
    const screen = page.locator('[data-game-screen="calendar"]');
    const style = await settleScreen(screen);
    const header = page.getByRole("banner");
    const navigation = page.getByRole("navigation", { name: "Youth Scout workspace", exact: true });
    const before = { header: await bounds(header), navigation: await bounds(navigation) };
    const scrolling = await scrollContent(screen);
    const after = { header: await bounds(header), navigation: await bounds(navigation) };
    await testInfo.attach("workspace-after-scroll", { body: await page.screenshot(), contentType: "image/png" });
    await testInfo.attach("normal-motion-workspace-geometry", {
      body: JSON.stringify({ syntheticMidCareerBoundary: true, style, scrolling, before, after }, null, 2),
      contentType: "application/json",
    });
    for (const frame of [before, after]) {
      expectViewportAnchor(frame.header, "top");
      expectViewportAnchor(frame.navigation, "bottom");
    }
    expect.soft(style.transform).toBe("none");
    await navigation.getByRole("button", { name: "Desk", exact: true }).tap();
    await gamePage.waitForScreen("dashboard");
    await expect(page.locator('[data-tutorial-id="dashboard-overview"]')).toBeVisible();
    gamePage.expectNoConsoleErrors();
  });
});
