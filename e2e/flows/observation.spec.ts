import { test, expect } from "../fixtures";
import type { useGameStore } from "../../src/stores/gameStore";

const IS_YOUTH_EARLY_ACCESS = process.env.NEXT_PUBLIC_YOUTH_EARLY_ACCESS !== "false";

test("a first-team scout can follow the right back and mark the second runner's arrival", async ({ gamePage, page }, testInfo) => {
  test.skip(IS_YOUTH_EARLY_ACCESS, "Official fixture attendance belongs to the full edition");
  // First eligible sighting in the preregistered English study. The career resolves the fixture itself.
  type StudyWindow = Window & { __GAME_STORE__: typeof useGameStore };
  const fixtureId = "fixture-league-premier-s1-w02-0016";
  const rightBackId = "03d74b8f-8341-48a6-ba58-16eeb2a87a89";
  await gamePage.goto();
  await page.evaluate(async () => {
    await (window as unknown as StudyWindow).__GAME_STORE__.getState().startNewGame({
      scoutFirstName: "Sam", scoutLastName: "Field", scoutAge: 32,
      specialization: "firstTeam", difficulty: "normal", worldSeed: "fieldwork-far-post-v1/england/01",
      selectedCountries: ["england"], startingCountry: "england", openingMode: "desk",
      skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
    });
  });
  await page.evaluate(async () => {
    const store = (window as unknown as StudyWindow).__GAME_STORE__;
    store.getState().startWeekSimulation();
    await store.getState().fastForwardWeek();
  });
  await page.getByRole("dialog", { name: "Week Summary" }).getByRole("button",
    { name: /Close week summary|Continue to milestone|Continue to promotion/ }).click();
  await gamePage.dismissBlockingDialogs();
  await page.evaluate(id => {
    const api = (window as unknown as StudyWindow).__GAME_STORE__.getState();
    if (api.gameState?.currentWeek !== 2 || !api.scheduleMatch(id)) throw new Error("The reference fixture could not be booked in week two");
    api.startMatch(id);
  }, fixtureId);
  const reader = page.getByRole("region", { name: "Match visit", exact: true });
  const focus = reader.getByLabel("Watch next spell");
  await expect(focus.locator('option[value="' + rightBackId + '"]')).toHaveText(/ · RB$/);
  await focus.selectOption(rightBackId);
  const action = reader.getByRole("listitem").filter({ hasText: "The second runner controls the delivery at the far post" });
  for (let spell = 0; spell < 15 && !await action.isVisible(); spell++) {
    await reader.getByRole("button", { name: "Next Phase", exact: true }).click();
  }
  await expect(action).toContainText("51′");
  await expect(action).toContainText("The right back follows the first runner inside");
  await action.getByRole("button", { name: /^Mark .+ at 51 minutes$/ }).click();
  await expect(reader.getByRole("status")).toHaveText("1 observation marked");
  await page.screenshot({ path: testInfo.outputPath("right-back-at-the-far-post.png") });
  await reader.getByRole("button", { name: /Finish visit now|End Match/ }).click();
  const archive = await page.evaluate(id => (window as unknown as StudyWindow).__GAME_STORE__.getState()
    .gameState!.fixtures[id].fieldworkAccount, fixtureId);
  expect(archive?.marks).toHaveLength(1);
  expect(archive?.spells.flatMap(spell => spell.accounts).find(fact => archive.marks.includes(fact.id)))
    .toMatchObject({ playerId: rightBackId, problemId: "rb-back-post-second-runner", minute: 51 });
  gamePage.expectNoConsoleErrors();
});

test.describe("Planned full-game fixture and match observation flow", () => {
  test.skip(
    IS_YOUTH_EARLY_ACCESS,
    "Fixture-browser and match-control observation are planned full-game systems; Youth EA uses the contextual Planner observation loop.",
  );
  test.beforeEach(async ({ gamePage }) => {
    await gamePage.goto();
    await gamePage.injectMidGameState("firstTeam");
  });

  test("fixture browser shows available fixtures", async ({ gamePage }) => {
    await gamePage.navigateTo("fixtureBrowser");
    await gamePage.page.waitForTimeout(500);

    const screen = await gamePage.getCurrentScreen();
    expect(screen).toBe("fixtureBrowser");

    // Should have content rendered
    const content = await gamePage.page.innerText("body");
    expect(content.length).toBeGreaterThan(100);

    gamePage.expectNoConsoleErrors();
  });

  test("schedules a first-team match, watches it and returns to the calendar", async ({ gamePage }) => {
    const page = gamePage.page;
    await page.locator('[data-tutorial-id="nav-fixtureBrowser"]').click();
    await page.getByRole("spinbutton", { name: /Minimum fixture week/ }).fill("20");
    await page.getByRole("spinbutton", { name: /Maximum fixture week/ }).fill("20");
    await page.getByRole("button", { name: "Schedule", exact: true }).first().click();
    await expect(page.getByText("Scheduled", { exact: true }).first()).toBeVisible();
    await page.locator('[data-tutorial-id="nav-calendar"]').click();
    await page.getByRole("button", { name: "Advance Week", exact: true }).click();
    await page.getByRole("button", { name: "Advance", exact: true }).click();
    const match = page.locator('[data-game-screen="match"]');
    await expect(match).toBeVisible();
    const next = match.getByRole("button", { name: "Next Phase", exact: true });
    const finish = match.getByRole("button", { name: "End Match", exact: true });
    for (let phase = 0; phase < 18 && !await finish.isVisible(); phase++) await next.click();
    await finish.click();
    const summary = page.locator('[data-game-screen="matchSummary"]');
    await expect(summary).toBeVisible();
    await summary.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.locator('[data-game-screen="calendar"]')).toBeVisible();
    gamePage.expectNoConsoleErrors();
  });

  test("marks a witnessed official account and reads it back after finishing early", async ({ gamePage }) => {
    const page=gamePage.page;
    const fixtureId=await page.evaluate(() => {
      const api=(window as any).__GAME_STORE__.getState();
      const state=api.gameState;
      const f=(Object.values(state.fixtures) as any[]).find(f=>!f.played && f.week===state.currentWeek
        && state.clubs[f.homeClubId] && state.clubs[f.awayClubId] && f.simulationDetail!=="abstract");
      if(!f || !api.scheduleMatch(f.id)) throw Error("No bookable full-career fixture");
      api.startMatch(f.id);
      return f.id;
    });
    const screen=page.getByRole("region",{name:"Match visit",exact:true});
    await expect(screen.getByLabel("Watch next spell")).toBeVisible();
    const mark=screen.getByRole("button",{name:/^Mark .+ at [0-9]+ minutes$/}).first();
    for(let i=0;i<18 && !await mark.isVisible();i++) await screen.getByRole("button",{name:"Next Phase",exact:true}).click();
    await mark.click();
    await expect(screen.getByRole("status")).toHaveText("1 observation marked");
    await screen.getByText("Add your reading",{exact:true}).click();
    await screen.getByLabel("What did you make of it?").fill("I need another look at the support runner.");
    await screen.getByRole("button",{name:"Save reading",exact:true}).click();
    await screen.getByRole("button",{name:/Finish visit now|End Match/}).click();
    const summary=page.locator('[data-game-screen="matchSummary"]');
    await expect(summary.getByText(/Your reading · I need another look/)).toBeVisible();
    const result=await page.evaluate((fixtureId:string)=>{
      const game=(window as any).__GAME_STORE__.getState().gameState;
      return {played:game.fixtures[fixtureId].played,marks:game.fixtures[fixtureId].fieldworkAccount.marks.length,
        observations:Object.values(game.observations).filter((o:any)=>o.matchId===fixtureId && o.fieldworkMarkIds?.length).length};
    },fixtureId);
    expect(result).toEqual({played:true,marks:1,observations:1});
    gamePage.expectNoConsoleErrors();
  });

  test("observation session can be started via store", async ({ gamePage }) => {
    // Check for players in the database
    const hasPlayers = await gamePage.page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      const state = store?.getState()?.gameState;
      return state && Object.keys(state.players).length > 0;
    });

    if (hasPlayers) {
      // Start an observation session
      await gamePage.page.evaluate(() => {
        const store = (window as any).__GAME_STORE__;
        const state = store.getState().gameState;
        const players = Object.values(state.players).slice(0, 3) as any[];
        const pool = players.map((p: any) => ({
          playerId: p.id,
          name: `${p.firstName} ${p.lastName}`,
          position: p.position ?? "Forward",
        }));

        store.getState().startObservationSession(
          "matchAttendance",
          pool,
          pool[0].playerId,
        );
      });

      await gamePage.page.waitForTimeout(500);

      const screen = await gamePage.getCurrentScreen();
      expect(screen).toBe("observation");

      // Verify observation screen renders
      const content = await gamePage.page.innerText("body");
      expect(content.length).toBeGreaterThan(50);

      gamePage.expectNoConsoleErrors();
    }
  });

  test("observation screen has focus controls", async ({ gamePage }) => {
    // Start session via store
    const started = await gamePage.page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      const state = store.getState().gameState;
      if (!state || Object.keys(state.players).length === 0) return false;

      const players = Object.values(state.players).slice(0, 3) as any[];
      const pool = players.map((p: any) => ({
        playerId: p.id,
        name: `${p.firstName} ${p.lastName}`,
        position: p.position ?? "Forward",
      }));

      store.getState().startObservationSession("matchAttendance", pool, pool[0].playerId);
      return true;
    });

    if (started) {
      await gamePage.page.waitForTimeout(500);

      // Check for focus-related UI elements
      const hasSessionUI = await gamePage.page.evaluate(() => {
        const store = (window as any).__GAME_STORE__;
        return store.getState().activeSession !== null;
      });

      expect(hasSessionUI).toBe(true);
    }
  });
});
