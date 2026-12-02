import { dismissCareerMomentOverlays, expect, test } from "../fixtures";
import type { GameState, Observation, ScoutReport } from "../../src/engine/core/types";
import type { useGameStore } from "../../src/stores/gameStore";
import { fileFilmReflection, finishFilmWatch, saveFilmMark } from "../helpers/eyeTestWatch";

type TestWindow = Window & { __GAME_STORE__: typeof useGameStore };

test("a firsthand watch earns a paid Planner brief and the following week's prepared report opens for the same player", async ({ gamePage, page }, testInfo) => {
  test.setTimeout(100_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await gamePage.goto();
  await gamePage.injectState({ currentSeason: 1, currentWeek: 8, scout: { careerPath: "independent", primarySpecialization: "youth" } });
  const target = await page.evaluate(() => {
    const store = (window as unknown as TestWindow).__GAME_STORE__;
    const state = store.getState().gameState!;
    const youth = Object.values(state.unsignedYouth).find(y => !y.placed && !y.retired)!;
    const clubBrief = Object.values(state.youthRecruitmentBriefs)[0];
    // Shape a real client's open vacancy. Both firsthand evidence and the report
    // work item must subsequently be earned in play.
    const brief = { ...clubBrief, status: "open" as const, maxAge: youth.player.age,
      requiredPositions: [youth.player.position], createdWeek: 1, createdSeason: 1, expiresWeek: 18, expiresSeason: 1 };
    store.setState({ gameState: { ...state, youthRecruitmentBriefs: { [brief.id]: brief },
      finances: { ...state.finances!, distressLevel: "healthy", clientFieldwork: [], blacklistedClubs: [] },
      observations: {}, reports: {}, reportWorkItems: {} } });
    return { playerId: youth.player.id, name: youth.player.firstName + " " + youth.player.lastName,
      position: youth.player.position, club: state.clubs[brief.clubId].name, offer: "brief:" + brief.id };
  });
  await gamePage.setScreen("calendar");
  await dismissCareerMomentOverlays(page);
  await expect(page.getByRole("button", { name: /View £.*brief/ })).toHaveCount(0);
  await page.evaluate(prospect => {
    const api = (window as unknown as TestWindow).__GAME_STORE__.getState();
    api.startObservationSession("schoolMatch", [prospect], prospect.playerId,
      { activityInstanceId: "school-planner-brief", returnScreen: "calendar" });
  }, target);
  await page.getByRole("button", { name: "Begin Observation", exact: true }).click();
  await saveFilmMark(page, { playerName: target.name, interpretation: "noConclusion",
    note: "This passage leaves the movement under pressure unresolved.", nextTest: "See the next touch against a closer marker." });
  await finishFilmWatch(page);
  await fileFilmReflection(page);
  await gamePage.waitForScreen("calendar");
  await dismissCareerMomentOverlays(page);
  await page.getByRole("button", { name: "View £150 brief · " + target.club, exact: true }).click();
  await gamePage.waitForScreen("career");
  const clients = page.getByRole("region", { name: "Client fieldwork" });
  await expect(clients.getByRole("combobox", { name: "Client brief" })).toHaveValue(target.offer);
  await expect(clients.getByRole("combobox", { name: "Prospect from your book" })).toHaveValue(target.playerId);
  await expect(clients).toContainText("£150 on delivery");
  await clients.getByRole("button", { name: "Take commission" }).click();
  await gamePage.navigateTo("calendar");
  await page.getByRole("button", { name: "Plan my open days", exact: true }).click();
  const prepDay = await page.evaluate(() => (window as unknown as TestWindow).__GAME_STORE__.getState()
    .gameState!.schedule.activities.find(slot => slot?.type === "writeReport"));
  expect(prepDay).toMatchObject({ type: "writeReport", targetId: target.playerId });
  await gamePage.advanceCanonicalWeek();
  await gamePage.setScreen("calendar");
  await dismissCareerMomentOverlays(page);
  const prepared = page.getByRole("button", { name: "Open prepared report · " + target.name, exact: true });
  await expect(prepared).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("earned-report-planner.png") });
  await prepared.click();
  await gamePage.waitForScreen("reportWriter");
  await expect(page.getByRole("heading", { name: "Write Scouting Report" })).toBeVisible();
  const writer = await page.evaluate(() => {
    const api = (window as unknown as TestWindow).__GAME_STORE__.getState();
    return { player: api.selectedPlayerId, jobs: api.gameState!.finances!.clientFieldwork?.filter(job => job.status === "active").map(job => job.playerId),
      reports: Object.keys(api.gameState!.reports).length };
  });
  expect(writer).toEqual({ player: target.playerId, jobs: [target.playerId], reports: 0 });
  gamePage.expectNoConsoleErrors();
});

test("a pre-question career can fulfill its accepted client brief with a filed report, collect once and receive another assignment", async ({
  gamePage,
  page,
}) => {
  await gamePage.goto();
  await gamePage.injectMidGameState("youth");
  await page.evaluate(() => {
    const store = (window as any).__GAME_STORE__;
    const state: GameState = store.getState().gameState;
    const youth = Object.values(state.unsignedYouth).find((y) => !y.retired && !y.placed)!;
    const brief = Object.values(state.youthRecruitmentBriefs)[0];
    const date = { week: 2, season: 1 };
    const observation: Observation = {
      id: "fieldwork-witness",
      playerId: youth.player.id,
      scoutId: state.scout.id,
      ...date,
      context: "schoolMatch",
      notes: [],
      flaggedMoments: [],
      attributeReadings: [
        { attribute: "passing", perceivedValue: 11, confidence: 0.55, observationCount: 1 },
      ],
    } as Observation;
    const report: ScoutReport = {
      id: "fieldwork-report",
      scoutId: state.scout.id,
      playerId: youth.player.id,
      submittedWeek: 2,
      submittedSeason: 1,
      recommendedAction: "pass",
      summary: "His passing was sound. The watched passages left his movement uncertain.",
      conviction: "note",
      qualityScore: 67,
      estimatedValue: 1000,
      weaknesses: [],
      strengths: [],
      attributeAssessments: [],
      decisionReceipt: {
        id: "dated-call",
        ...date,
        action: "pass",
        conviction: "note",
        summary: "Insufficient evidence to recruit.",
        evidenceObservationIds: [observation.id],
        evidenceCardIds: [],
      },
    };
    store.setState({
      gameState: {
        ...state,
        currentSeason: 1,
        currentWeek: 2,
        scout: { ...state.scout, careerPath: "independent" },
        observations: { [observation.id]: observation },
        reports: { [report.id]: report },
        finances: { ...state.finances!, distressLevel: "healthy", blacklistedClubs: [],
          clientFieldwork: [{
            id: "brief:" + brief.id, briefId: brief.id, kind: "brief", status: "active", clubId: brief.clubId,
            playerId: youth.player.id, fee: 150, opened: date, due: { season: 1, week: 5 },
          }] },
        youthRecruitmentBriefs: {
          [brief.id]: {
            ...brief,
            status: "open",
            requiredPositions: [youth.player.position],
            maxAge: youth.player.age,
            createdSeason: 1,
            createdWeek: 1,
            expiresSeason: 1,
            expiresWeek: 5,
          },
        },
      },
    });
  });
  await gamePage.navigateTo("career");
  await page.getByRole("tab", { name: "Finances" }).click();
  const panel = page.getByRole("region", { name: "Client fieldwork" });
  await panel.getByRole("button", { name: /Send filed assessment/ }).click();
  await expect(panel.getByRole("status")).toContainText("Received £150");
  await expect(panel.getByRole("option", { name: /Repeat commission/ })).toHaveCount(1);
  const transactions = await page.evaluate(
    () =>
      (window as any).__GAME_STORE__
        .getState()
        .gameState.finances.transactions.filter((txn: { referenceId?: string }) =>
          txn.referenceId?.startsWith("fieldwork:"),
        ).length,
  );
  expect(transactions).toBe(1);
});
