import type { CareerStoryArchiveRecord } from "../../src/engine/consequences/careerStoryArchive";
import type { CareerMoment } from "../../src/engine/career/careerMoments";
import type { ScoutReport } from "../../src/engine/core/types";
import type { useGameStore } from "../../src/stores/gameStore";
import { test, expect } from "../fixtures";

type GameWindow = Window & { __GAME_STORE__: typeof useGameStore };

const targetMoment: CareerMoment = {
  id: "first-public-case",
  source: { kind: "report", id: "original-case-report" },
  occurredAt: { season: 2, week: 4 },
  category: "conviction",
  tone: "mixed",
  magnitude: "major",
  cue: "conviction",
  title: "The case for the quiet midfielder",
  summary: "Your recommendation put a player on the club's radar.",
  presentationSeed: "career-archive-regression",
  reportId: "original-case-report",
  stakeholderIds: [],
  tags: [],
};

test("a moment opens its archived story and the original owned report", async ({ gamePage, page }) => {
  await gamePage.goto();
  await gamePage.injectState({ currentSeason: 3, currentWeek: 27 });
  await gamePage.setScreen("career");
  await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
  const originalReportSummary = "A narrow first touch opened space for the second pass.";
  const newerTitle = "A later lead arrived at the desk";

  const playerName = await page.evaluate(({ target, originalReportSummary, newerTitle }) => {
    const store = (window as unknown as GameWindow).__GAME_STORE__;
    const state = store.getState().gameState!;
    const player = Object.values(state.unsignedYouth)[0].player;
    const report: ScoutReport = {
      id: target.reportId!,
      scoutId: state.scout.id,
      playerId: player.id,
      submittedWeek: 4,
      submittedSeason: 2,
      recommendedAction: "pass",
      summary: originalReportSummary,
      conviction: "note",
      qualityScore: 67,
      estimatedValue: 1000,
      weaknesses: [],
      strengths: [],
      attributeAssessments: [],
    };
    store.setState({
      gameState: {
        ...state,
        reports: { ...state.reports, [report.id]: report },
        careerMoments: {
          version: 1,
          pending: [target, { ...target, id: "pending-second", title: "A second moment is waiting", occurredAt: { season: 3, week: 27 } }],
          history: [{
            moment: { ...target, id: "newer-archived", title: newerTitle, reportId: "missing-report", occurredAt: { season: 3, week: 22 } },
            status: "presented",
            deliveredAt: { season: 3, week: 22 },
          }],
        },
      },
    });
    return player.firstName + " " + player.lastName;
  }, { target: targetMoment, originalReportSummary, newerTitle });

  await page.setViewportSize({ width: 390, height: 844 });
  const overlay = page.getByRole("dialog", { name: targetMoment.title });
  await overlay.getByRole("button", { name: "Open career archive" }).press("Enter");
  await expect(page.getByRole("tab", { name: "Track Record" })).toHaveAttribute("aria-selected", "true");
  const reel = page.getByTestId("consequence-cinema");
  const selected = page.getByRole("region", { name: "Selected career story: " + targetMoment.title });
  await expect(selected).toBeFocused();
  const selectedTitle = selected.getByRole("heading", { level: 3, name: targetMoment.title, exact: true });
  await expect(selectedTitle).toBeInViewport({ ratio: 1 });
  await expect.poll(() => selectedTitle.evaluate((title) => {
    const box = title.getBoundingClientRect();
    const target = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return title.contains(target);
  })).toBe(true);
  await expect(page.getByTestId("career-moment-overlay")).toHaveCount(0);

  await reel.getByRole("button", { name: new RegExp(newerTitle) }).click();
  const newer = page.getByRole("region", { name: "Selected career story: " + newerTitle });
  await expect(newer).toBeVisible();
  await expect(newer.getByRole("button", { name: "Open original report" })).toHaveCount(0);
  await reel.getByRole("button", { name: new RegExp(targetMoment.title) }).click();
  await selected.getByRole("button", { name: "Open original report" }).click();

  const next = page.getByRole("dialog", { name: "A second moment is waiting" });
  const original = page.getByRole("dialog", { name: "Report for " + playerName });
  const closeReport = original.getByRole("button", { name: "Close report" });
  await expect(original).toContainText(originalReportSummary);
  await expect(original.getByText("Week 4 — Season 2", { exact: true })).toBeVisible();
  await expect(closeReport).toBeFocused();
  await expect(next).toHaveCount(0);
  await closeReport.press("Escape");
  await expect(original).toHaveCount(0);
  await next.getByRole("button", { name: "Continue", exact: true }).click();

  const search = page.getByRole("searchbox", { name: "Search filed reports" });
  await search.focus();
  await page.evaluate((id) => {
    (window as unknown as GameWindow).__GAME_STORE__.getState().openFiledReport(id);
  }, targetMoment.reportId!);
  await expect(original).toHaveCount(1);
  await expect(closeReport).toBeFocused();
  await closeReport.press("Shift+Tab");
  await original.evaluate((dialog) => {
    if (!dialog.contains(document.activeElement)) throw new Error("Focus left the report dialog");
  });
  await page.keyboard.press("Escape");
  await expect(original).toHaveCount(0);
  await expect(search).toBeFocused();
  gamePage.expectNoConsoleErrors();
});

test("an older retained moment opens in the bounded archive", async ({ gamePage, page }) => {
  await gamePage.goto();
  await gamePage.injectState({ currentSeason: 3, currentWeek: 27 });
  await page.evaluate((target) => {
    const store = (window as unknown as GameWindow).__GAME_STORE__;
    const state = store.getState().gameState!;
    store.setState({
      gameState: {
        ...state,
        careerMoments: {
          version: 1,
          pending: [target],
          history: Array.from({ length: 24 }, (_, index) => {
            const date = { season: 3, week: index + 1 };
            return {
              moment: { ...target, id: "recent-" + index, title: "More recent case " + (index + 1), occurredAt: date },
              status: "presented",
              deliveredAt: date,
            };
          }),
        },
      },
    });
  }, targetMoment);

  await page.getByRole("button", { name: "Open career archive" }).press("Enter");
  await expect(page.getByRole("tab", { name: "Track Record" })).toHaveAttribute("aria-selected", "true");
  const heading = page.getByRole("heading", { name: "Career story reel" });
  const archivedStory = page.getByRole("region", { name: "Selected career story: " + targetMoment.title });
  await expect(archivedStory).toBeFocused();
  await expect(page.locator("[data-story-selector]")).toHaveCount(24);

  await page.evaluate((momentId) => {
    const store = (window as unknown as GameWindow).__GAME_STORE__;
    const state = store.getState().gameState!;
    const careerMoments = state.careerMoments!;
    store.setState({ gameState: {
      ...state,
      careerMoments: { ...careerMoments, history: careerMoments.history.filter((entry) => entry.moment.id !== momentId) },
    } });
  }, targetMoment.id);
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAccessibleDescription("This moment’s story is unavailable. Browse the other archived stories below.");
  await expect(page.getByRole("region", { name: "Selected career story: More recent case 24" })).toBeVisible();
  gamePage.expectNoConsoleErrors();
});


test("the archived voicemail headline clears the game chrome at doubled text size", async ({ gamePage, page }) => {
  await gamePage.goto();
  await gamePage.injectState({ currentSeason: 3, currentWeek: 27 });
  await page.setViewportSize({ width: 320, height: 568 });
  const moment: CareerMoment = {
    ...targetMoment,
    id: "archived-voicemail",
    title: "Unusually Good Deal on Player Access",
    category: "betrayal",
    cue: "betrayal",
    reportId: undefined,
  };
  await page.evaluate((pending) => {
    document.documentElement.style.fontSize = "32px";
    const store = (window as unknown as GameWindow).__GAME_STORE__;
    const state = store.getState().gameState!;
    store.setState({
      gameState: { ...state, careerMoments: { version: 1, pending: [pending], history: [] } },
    });
  }, moment);

  await page.getByRole("dialog", { name: moment.title }).getByRole("button", { name: "Open career archive" }).press("Enter");
  const story = page.getByRole("region", { name: "Selected career story: " + moment.title });
  const title = story.getByRole("heading", { level: 3, name: moment.title, exact: true });
  await expect(story).toBeFocused();
  await expect.poll(() => title.evaluate((heading) => {
    const stage = heading.closest("#career-story-stage");
    const header = document.querySelector('[aria-label="Open navigation menu"]')?.closest("header");
    const navigation = document.querySelector('nav[aria-label="Youth Scout workspace"]');
    const box = heading.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return {
      readableWidth: !!stage && box.width >= stage.getBoundingClientRect().width * 0.75,
      visible: box.top >= (header?.getBoundingClientRect().bottom ?? 0)
        && box.bottom <= (navigation?.getBoundingClientRect().top ?? window.innerHeight)
        && heading.contains(hit),
      horizontalOverflow: stage ? stage.scrollWidth - stage.clientWidth : null,
    };
  })).toEqual({ readableWidth: true, visible: true, horizontalOverflow: 0 });
  gamePage.expectNoConsoleErrors();
});

test("a scout can browse a compacted season and read what changed", async ({ gamePage, page }) => {
  await gamePage.goto();
  await gamePage.injectState({ currentSeason: 12, currentWeek: 24 });
  await gamePage.setScreen("career");
  const oldDecision: CareerStoryArchiveRecord = {
    id: "archive:original-gamble",
    decisionId: "original-gamble",
    title: "Recommend the uncertain promotion",
    source: { kind: "scout", id: "scout" },
    status: "resolved",
    offeredAt: { season: 2, week: 8 },
    terminalAt: { season: 2, week: 11 },
    selectedOptionLabel: "Back the recommendation",
    knownTradeoffs: ["The decision carries a reputation risk."],
    cast: [],
    outcomeFacts: [{
      id: "outcome:original-gamble",
      kind: "CareerCrossroadsOutcome",
      value: { succeeded: true, reputationDelta: 4 },
      observedAt: { season: 2, week: 11 },
    }],
    stakeholderReactions: [],
    obligations: [],
    significance: 72,
    presentationSeed: "archived-crossroads-check",
    callbackFingerprints: [],
  };
  await page.evaluate((serialized) => {
    const record = JSON.parse(serialized) as CareerStoryArchiveRecord;
    const store = (window as unknown as GameWindow).__GAME_STORE__;
    const state = store.getState().gameState!;
    store.setState({
      gameState: {
        ...state,
        careerStoryArchive: { version: 1, order: [record.id], records: { [record.id]: record } },
      },
    });
  }, JSON.stringify(oldDecision));

  await page.getByRole("tab", { name: "Track Record" }).click();
  const archive = page.getByRole("combobox", { name: "Story archive", exact: true });
  await expect(archive).toHaveValue("");
  await archive.selectOption("2");
  const decision = page.getByRole("combobox", { name: "Archived decision", exact: true });
  await expect(decision).toHaveValue(oldDecision.id);
  const story = page.getByRole("region", { name: "Selected career story: " + oldDecision.title });
  await expect(story).toContainText("The recorded career gamble succeeded.");
  await expect(story).toContainText("Reputation impact: +4");
  await archive.selectOption("");
  await expect(decision).toBeHidden();
  gamePage.expectNoConsoleErrors();
});
