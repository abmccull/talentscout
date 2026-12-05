import type { useGameStore } from "../../src/stores/gameStore";
import type { PlacementReport } from "../../src/engine/core/types";
import { dismissCareerMomentOverlays, expect, test } from "../fixtures";

type TestWindow = Window & { __GAME_STORE__: typeof useGameStore };

test("freelancer compares offers for a prospect and gives revisable advice; an employer vacancy has a separate shortlist", async ({ gamePage }) => {
  const page = gamePage.page;
  await gamePage.goto();
  await gamePage.injectMidGameState("youth");
  const setup = await page.evaluate(() => {
    const api = (window as unknown as TestWindow).__GAME_STORE__;
    const state = api.getState().gameState!;
    const youth = Object.values(state.unsignedYouth).find(y => y.player.age <= 18 && !y.placed && !y.retired)!;
    const [local, academy] = Object.values(state.clubs);
    const sourceBrief = Object.values(state.youthRecruitmentBriefs)[0];
    const brief = { ...sourceBrief, id: "browser-vacancy", clubId: local.id, type: "academyPlacement" as const,
      requiredPositions: [youth.player.position], maxAge: 19, ageRange: [14, 19], reason: "vacancy",
      status: "open" as const, createdWeek: state.currentWeek, createdSeason: state.currentSeason,
      expiresWeek: state.currentWeek, expiresSeason: state.currentSeason + 1 };
    const makeOffer = (clubId: string, route: "academy" | "seniorBench"): PlacementReport => ({
      id: "browser-" + clubId, scoutId: state.scout.id, unsignedYouthId: youth.id, targetClubId: clubId,
      proposalMandate: { path: "independent" }, conviction: "strongRecommend", qualityScore: 83,
      week: state.currentWeek, season: state.currentSeason, clubResponse: "pending",
      offer: { status: "open", priority: "minutes", openedWeek: state.currentWeek, openedSeason: state.currentSeason,
        expiresWeek: state.currentWeek + 3, expiresSeason: state.currentSeason, terms: { route,
          position: youth.player.position, competingPlayers: route === "seniorBench" ? 1 : 6, coachingRating: 12,
          domestic: true, support: "Academy support", reviewAfterSeasons: 1, expectedMinutes: route === "seniorBench" ? 360 : 0,
          targetSeason: state.currentSeason, wage: 200 } },
    });
    const offers = [makeOffer(local.id, "seniorBench"), makeOffer(academy.id, "academy")];
    const registered = local.playerIds.filter(id => {
      const p = state.players[id];
      return p && (p.age > 20 || (p.position !== youth.player.position && !p.secondaryPositions?.includes(youth.player.position)));
    });
    api.setState({ gameState: { ...state, scout: { ...state.scout, careerPath: "independent", currentClubId: undefined },
      clubs: { ...state.clubs, [local.id]: { ...local, playerIds: registered, academyPlayerIds: [] } },
      unsignedYouth: { ...state.unsignedYouth, [youth.id]: { ...youth, discoveredBy: [state.scout.id] } },
      placementReports: Object.fromEntries(offers.map(o => [o.id, o])), youthRecruitmentBriefs: { [brief.id]: brief } } });
    return { youthId: youth.id, playerId: youth.player.id, name: youth.player.firstName + " " + youth.player.lastName,
      localId: local.id, localName: local.name, academyName: academy.name, briefId: brief.id };
  });
  await gamePage.setScreen("youthScouting");
  await dismissCareerMomentOverlays(page);
  const offers = page.getByRole("region", { name: setup.name + " placement offers" });
  await expect(offers.getByRole("heading", { name: setup.academyName })).toBeVisible();
  await expect(offers).toContainText("360 projected");
  await expect(offers).toContainText("0 projected");
  const vacancy = page.getByRole("region", { name: "Employer academy vacancy" });
  await expect(vacancy).toHaveCount(0);
  await offers.getByRole("button", { name: "Advise waiting" }).click();
  await expect(offers).toContainText("You advised the family to wait.");
  await offers.getByRole("button", { name: "Recommend " + setup.localName, exact: true }).click();
  await expect(offers).toContainText("You recommended " + setup.localName);
  await gamePage.setScreen("calendar");
  await gamePage.setScreen("youthScouting");
  await expect(offers.getByRole("button", { name: "Recommend " + setup.localName, exact: true })).toBeDisabled();

  await page.evaluate(clubId => {
    const api = (window as unknown as TestWindow).__GAME_STORE__;
    const state = api.getState().gameState!;
    api.setState({ gameState: { ...state, scout: { ...state.scout, careerPath: "club", currentClubId: clubId } } });
  }, setup.localId);
  await expect(offers).toHaveCount(0);
  await expect(vacancy.getByRole("button", { name: "Prepare recommendation" })).toBeDisabled();
  await vacancy.getByRole("button", { name: "Leave the place open" }).click();
  await expect(vacancy).toContainText("Place left open");
  await vacancy.getByRole("combobox").selectOption(setup.playerId);
  await vacancy.getByRole("button", { name: "Watch again" }).click();
  await gamePage.waitForScreen("calendar");
  const choice = await page.evaluate(briefId =>
    (window as unknown as TestWindow).__GAME_STORE__.getState().gameState!.youthRecruitmentBriefs[briefId].employerChoice, setup.briefId);
  expect(choice).toMatchObject({ kind: "observe", playerId: setup.playerId });
  gamePage.expectNoConsoleErrors();
});
