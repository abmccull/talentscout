import { expect, test } from "../fixtures";
import type { GameState, Observation, ScoutReport } from "../../src/engine/core/types";

test("youth career can fulfill a client brief, collect once and receive another assignment", async ({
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
        finances: { ...state.finances!, distressLevel: "healthy", clientFieldwork: [], blacklistedClubs: [] },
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
  await panel.getByRole("button", { name: "Take commission" }).click();
  await panel.getByRole("button", { name: /Send filed assessment/ }).click();
  await expect(panel.getByRole("status")).toContainText("Fee received: £150");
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
