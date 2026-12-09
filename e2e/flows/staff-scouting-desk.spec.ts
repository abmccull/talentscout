import type { Observation, ScoutReport, StaffScoutingWorkProduct } from "../../src/engine/core/types";
import type { useGameStore } from "../../src/stores/gameStore";
import { dismissCareerMomentOverlays, expect, test } from "../fixtures";

type TestWindow = Window & { __GAME_STORE__: typeof useGameStore };

test("an agency owner privately sorts unsigned staff leads and deliberately signs one for the named client", async ({ gamePage }, info) => {
  await gamePage.goto();
  await gamePage.injectLateGameState("youth");
  const page = gamePage.page;
  const setup = await page.evaluate(() => {
    const api = (window as unknown as TestWindow).__GAME_STORE__;
    const state = api.getState().gameState!;
    const youths = Object.values(state.unsignedYouth).filter(youth => !youth.placed && !youth.retired).slice(0, 2);
    const client = Object.values(state.clubs)[0];
    const leads: StaffScoutingWorkProduct[] = youths.map((youth, index) => ({
      id: "browser-staff-" + index, unsignedYouthId: youth.id, playerId: youth.player.id,
      employeeId: "field-scout", employeeName: "Morgan Owen", clientClubId: client.id,
      createdWeek: state.currentWeek, createdSeason: state.currentSeason, qualityScore: 72,
      suggestedConviction: "investigate", status: "awaitingReview",
      signals: [{ id: "registration", category: "availability", confidence: "working", source: "networkCheck",
        statement: "Unsigned at the local school festival." }], limitation: "One staff visit.",
    }));
    api.setState({ gameState: {
      ...state, scout: { ...state.scout, careerPath: "independent", independentTier: 3 },
      finances: { ...state.finances!, careerPath: "independent", independentTier: 3, staffWorkProducts: leads,
        consultingContracts: [{ id: "browser-staff-consult", clubId: client.id, type: "youthAudit", status: "active",
          deadline: state.currentWeek + 2, deadlineSeason: state.currentSeason, fee: 600,
          deliverables: [{ type: "reports", description: "Scout two eligible local players", delivered: 0, required: 2 }],
          deliveredReportIds: [],
        }] },
    }});
    return { names: youths.map(youth => [youth.player.firstName, youth.player.lastName].join(" ")), client: client.name,
      reports: Object.keys(state.reports).length, startingBalance: state.finances!.balance };
  });
  await gamePage.setScreen("agency");
  await dismissCareerMomentOverlays(page);
  await page.getByRole("tab", { name: "Office & Staff" }).click();
  await page.getByRole("button", { name: "Current staff", exact: true }).click();
  await page.getByRole("button", { name: /Staff scouting desk/ }).click();
  const desk = page.getByTestId("staff-work-review-queue");
  const lead = (index: number) => desk.getByRole("article", { name: "Staff lead for " + setup.names[index], exact: true });
  await expect(lead(0)).toContainText("Unsigned at coverage");
  await lead(0).getByRole("button", { name: "Keep privately" }).click();
  await lead(1).getByRole("button", { name: "Pass for now" }).click();
  await expect(desk).toContainText("No staff leads in this view.");
  await expect.poll(() => gamePage.getGameStateValue("finances.consultingContracts.0.deliveredReportIds")).toEqual([]);
  await desk.getByRole("combobox").selectOption("keptPrivate");
  await info.attach("staff-desk-before-delivery", { body: await desk.screenshot(), contentType: "image/png" });
  await lead(0).getByRole("button", { name: "Sign off for " + setup.client }).click();
  await expect(desk.getByRole("status")).toContainText("delivered");
  await desk.getByRole("combobox").selectOption("signed");
  await expect(lead(0)).toContainText("Delivered to " + setup.client);
  await desk.getByRole("combobox").selectOption("passedPrivate");
  await lead(1).getByRole("button", { name: "Keep privately" }).click();
  const settled = await page.evaluate(() => {
    const state = (window as unknown as TestWindow).__GAME_STORE__.getState().gameState!;
    return { statuses: state.finances!.staffWorkProducts.map(product => product.status),
      credited: state.finances!.consultingContracts[0].deliveredReportIds, reports: Object.keys(state.reports).length,
      balance: state.finances!.balance };
  });
  expect(settled).toEqual({ statuses: ["delivered", "keptPrivate"], credited: ["browser-staff-0"],
    reports: setup.reports, balance: setup.startingBalance });
  gamePage.expectNoConsoleErrors();
});

for (const status of ["active", "suspended"] as const) {
  test(`a solo scout sends a filed report to a named ${status} retainer`, async ({ gamePage }, info) => {
    await gamePage.goto();
    await gamePage.injectLateGameState("youth");
    const page = gamePage.page;
    const setup = await page.evaluate(status => {
      const api = (window as unknown as TestWindow).__GAME_STORE__;
      const state = api.getState().gameState!;
      const youth = Object.values(state.unsignedYouth).find(item => !item.placed && !item.retired && item.player.age >= 15 && item.player.age <= 20)!;
      const client = Object.values(state.clubs)[0];
      const note = { id: "retained-browser-watch", season: state.currentSeason, week: state.currentWeek,
        scoutId: state.scout.id, playerId: youth.player.id } as Observation;
      const report = { id: "retainer-browser-report", playerId: youth.player.id, scoutId: state.scout.id,
        submittedWeek: state.currentWeek, submittedSeason: state.currentSeason, recommendedAction: "monitor",
        qualityScore: 71, evidenceObservationIds: [note.id] } as ScoutReport;
      api.setState({ gameState: { ...state, reports: { [report.id]: report }, observations: { [note.id]: note },
        scout: { ...state.scout, careerPath: "independent", independentTier: 2, currentClubId: undefined },
        finances: { ...state.finances!, careerPath: "independent", clientFieldwork: [], reportListings: [], retainerContracts: [{
          id: "solo-browser-retainer", status, clubId: client.id, tier: 1, monthlyFee: 900,
          reportsDeliveredThisMonth: 0, requiredReportsPerMonth: 1, nextSettlementSeason: state.currentSeason,
          nextSettlementWeek: state.currentWeek + 2, deliveredReportIds: [], brief: { focus: "academy",
            targetPositions: [youth.player.position], ageRange: [15, 20], minimumReportQuality: 54, description: "Watch the academy role." },
        }] } } });
      return { client: client.name, reportId: report.id, balance: state.finances!.balance };
    }, status);
    await gamePage.setScreen("finances");
    await dismissCareerMomentOverlays(page);
    await page.getByRole("button", { name: /^Contracts\b/ }).click();
    if (status === "suspended") {
      await expect(page.getByText(/Meet the quota to restore the contract and receive payment/)).toBeVisible();
    }
    await page.getByLabel("Filed report for " + setup.client).selectOption(setup.reportId);
    await info.attach(`solo-retainer-${status}-delivery`, { body: await page.getByRole("button", { name: "Send report to " + setup.client }).locator("..").screenshot(), contentType: "image/png" });
    await page.getByRole("button", { name: "Send report to " + setup.client }).click();
    await expect(page.getByText("This period’s report quota is complete.")).toBeVisible();
    await expect(page.getByText(/\b1\/1 reports\b/)).toBeVisible();
    await expect.poll(() => gamePage.getGameStateValue("finances.retainerContracts.0.deliveredReportIds")).toEqual([setup.reportId]);
    await expect.poll(() => gamePage.getGameStateValue("finances.retainerContracts.0.status")).toBe(status);
    await expect.poll(() => gamePage.getGameStateValue("finances.balance")).toBe(setup.balance);
    gamePage.expectNoConsoleErrors();
  });
}
