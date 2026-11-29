import { test, expect, type GamePage } from "../fixtures";
import { readNativeSave } from "../helpers/native-save";
import type { ScoutEvidenceClaim } from "../../src/engine/core/types";
import type { GameStoreState } from "../../src/stores/gameStoreTypes";
import type { StoreApi } from "zustand";

// Only the isolated browser export exposes this setup bridge.
type Bridge = StoreApi<GameStoreState>;
type TestWindow = Window & { __GAME_STORE__: Bridge };

async function seedCareer(gamePage: GamePage) {
  gamePage.page.setDefaultTimeout(15_000);
  await gamePage.goto();
  await gamePage.injectState({ currentSeason: 1, currentWeek: 8, scout: { primarySpecialization: "youth" } });
}

test.describe("scouting judgment in the rendered career", () => {
  test.setTimeout(150_000);

  test.use({ hasTouch: true });

  for (const choice of ["Stay and watch", "Take the introduction"] as const) {
    test(choice + " after flagging a contested prospect", async ({ gamePage, page }) => {
      await seedCareer(gamePage);
      await page.setViewportSize({ width: choice === "Stay and watch" ? 1280 : 390, height: 800 });
      // Seed an in-progress, focused watch from actual generated moments. The player
      // still has to flag that moment and choose how to respond using the live UI.
      const target = await page.evaluate(() => {
        const store = (window as unknown as TestWindow).__GAME_STORE__;
        const game = store.getState().gameState!;
        const youth = Object.values(game.unsignedYouth)[0];
        const rival = Object.values(game.rivalScouts)[0];
        const player = youth.player;
        store.setState({ gameState: {
          ...game,
          unsignedYouth: { ...game.unsignedYouth, [youth.id]: { ...youth, visibility: 75, buzzLevel: 60 } },
          rivalScouts: { ...game.rivalScouts, [rival.id]: { ...rival, specialization: "youth", targetPlayerIds: [player.id], scoutingProgress: { [player.id]: 4 } } },
        } });
        const name = player.firstName + " " + player.lastName;
        store.getState().startObservationSession("schoolMatch", [{ playerId: player.id, name, position: player.position }], player.id);
        store.getState().beginSession();
        store.getState().allocateSessionFocus(player.id, "mental");
        const session = store.getState().activeSession!;
        const phaseIndex = session.phases.findIndex((p, i) => i < session.phases.length - 1 && p.moments.some(m => m.playerId === player.id));
        if (phaseIndex < 0) throw Error("Seeded watch contains no eligible passage");
        const phase = session.phases[phaseIndex];
        const moment = phase.moments.find(m => m.playerId === player.id)!;
        const ready = { ...session, currentPhaseIndex: phaseIndex,
          players: session.players.map(p => ({ ...p, isFocused: true, focusedPhases: [phaseIndex] })),
          cueReadings: session.cueReadings?.map(cue => cue.momentId === moment.id
            ? { ...cue, clarity: "strong" as const, summary: "Composed under pressure" } : cue),
        };
        store.setState({ activeSession: ready, gameState: { ...store.getState().gameState!, activeObservationSession: ready } });
        return { name, rival: rival.name, phase: phaseIndex, count: ready.phases.length };
      });
      await expect(page.getByRole("region", { name: "Touchline decision" })).toHaveCount(0);
      const article = page.getByRole("article").filter({ has: page.getByRole("heading", { name: target.name, exact: true }) }).first();
      await article.getByRole("button", { name: /^Flag (?:this|standout) moment$/ }).click();
      await article.getByRole("button", { name: "Promising", exact: true }).click();
      const prompt = page.getByRole("region", { name: "Touchline decision" });
      await expect(prompt).toContainText(target.rival);
      const action = prompt.getByRole("button", { name: choice });
      if (choice === "Stay and watch") { await action.focus(); await page.keyboard.press("Enter"); }
      else { await action.tap(); }
      await expect(prompt).toHaveCount(0);
      const saved = await gamePage.getActiveSession();
      expect(saved?.state).toBe(choice === "Stay and watch" ? "active" : "reflection");
      expect(saved?.totalPhases).toBe(choice === "Stay and watch" ? target.count : target.phase + 1);
    });
  }

  test("books the named welfare promise from Track Record and delivers it through Planner", async ({ gamePage, page }) => {
    await seedCareer(gamePage);
    const family = await page.evaluate(() => {
      const store = (window as unknown as TestWindow).__GAME_STORE__;
      const game = store.getState().gameState!;
      const youth = Object.values(game.unsignedYouth)[0];
      const actorName = youth.player.lastName + " family";
      const id = "welfare-promise";
      const promise = { id, kind: "welfareUpdate", status: "active" as const, terms: "Check privately on schooling after relocation.",
        creditor: { kind: "family" as const, id: youth.player.id }, debtor: { kind: "scout" as const, id: game.scout.id },
        sourceDecisionId: "relocation", createdAt: { season: 1, week: 6 }, dueAt: { season: 1, week: 8 },
        metadata: { actorName, playerId: youth.player.id, familyId: "education-versus-relocation", caseId: "school-relocation" },
      };
      store.setState({ gameState: { ...game, consequenceState: { ...game.consequenceState,
        obligations: { ...game.consequenceState.obligations, [id]: promise },
      } } });
      return actorName;
    });
    await gamePage.navigateTo("career");
    await page.getByRole("tab", { name: "Track Record" }).click();
    await expect(page.getByText("Check in privately and deliver a welfare update for " + family, { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Schedule case work" }).click();
    await expect(page.getByRole("button", { name: "Scheduled this week" })).toBeDisabled();
    await gamePage.navigateTo("calendar");
    await gamePage.advanceCanonicalWeek();
    await expect.poll(async () => (await readNativeSave(page, 0, ["consequenceState"]))?.state.consequenceState.obligations["welfare-promise"]?.status,
      { timeout: 60_000 }).toBe("fulfilled");
  });

  test("checks a named contact against two watches and keeps the verdict after reload", async ({ gamePage, page }) => {
    await seedCareer(gamePage);
    const target = await page.evaluate(() => {
      const store = (window as unknown as TestWindow).__GAME_STORE__;
      const game = store.getState().gameState!;
      const youth = Object.values(game.unsignedYouth)[0];
      const player = youth.player;
      const contact = Object.values(game.contacts)[0];
      const hint = "The family coach expects him to stay composed under pressure.";
      const claim: ScoutEvidenceClaim = {
        id: "coach-pressure-claim", playerId: player.id, sourceId: contact.id, sourceName: contact.name,
        sourceKind: "contact", category: "bigGameTemperament", direction: "positive", confidence: 0.7,
        range: { scale: "qualitative", label: "positive" }, recordedWeek: 2, recordedSeason: 1, statement: hint,
        explanation: "A coach’s account of pressure matches.",
        calibration: { status: "uncalibrated", note: "Waiting for a career outcome." },
        perspective: { actorKind: "contact", actorId: contact.id, lens: "characterContext", riskTolerance: "balanced", reliabilityBand: "established", biases: [] },
      };
      const intel = { playerId: player.id, attribute: "bigGameTemperament" as const, hint, reliability: 0.7, sourceName: contact.name,
        sourceContactId: contact.id, evidenceClaim: claim };
      const entries = [4, 7].map(week => {
        const id = "pressure-watch-" + week;
        return { id, sessionId: id, activityType: "schoolMatch" as const, week, season: 1,
          playerIds: [player.id], notes: ["Stayed composed against a press"], hypotheses: [], createdAt: week,
          evidenceCards: [{ id: "cue-" + week, sessionId: id, playerId: player.id, momentId: id + "-moment",
            version: 1 as const, phaseIndex: 1, minute: 48, questionId: "pressure" as const, lens: "mental" as const,
            clarity: "strong" as const, score: 0.8, confidence: 0.7, confidenceBand: "supported" as const,
            direction: "positive" as const, summary: "Stayed composed against a press", detail: "Recovered and found a teammate.",
            suggestedClassifications: ["pressureResponse" as const], classification: "pressureResponse" as const,
            attributesHinted: ["composure" as const], pressureContext: true, contextKey: id,
            sourceType: "liveObservation" as const, independenceKey: id,
            factors: { domainSkill: 1, judgment: 1, focus: 1, questionAlignment: 1, eventSignal: 1, regionalContext: 0, fatigue: 0, conditions: 0, boundedUncertainty: 0 },
          }],
        };
      });
      store.setState({ gameState: { ...game, watchlist: [player.id], contacts: { ...game.contacts, [contact.id]: { ...contact, trustLevel: 60 } },
        contactIntel: { ...game.contactIntel, [player.id]: [intel] }, reflectionJournal: Object.fromEntries(entries.map(e => [e.id, e])),
        unsignedYouth: { ...game.unsignedYouth, [youth.id]: { ...youth, discoveredBy: [game.scout.id] } },
      } });
      return { name: player.firstName + " " + player.lastName, contact: contact.name, id: player.id };
    });

    async function openEvidence() {
      await gamePage.navigateTo("youthScouting");
      await page.getByRole("navigation", { name: "Prospect workspaces" }).getByRole("button", { name: "Watchlist", exact: true }).click();
      await page.getByRole("button", { name: target.name, exact: true }).click();
      await page.getByRole("tab", { name: /Evidence/ }).click();
    }
    await openEvidence();
    await page.getByRole("button", { name: "Check " + target.contact + "’s account against two watches" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Trust 60 → 63" })).toContainText(target.contact);
    await expect.poll(async () => (await readNativeSave(page, 0, ["contactIntel"]))?.state.contactIntel[target.id]?.[0]?.evidenceClaim?.footageReview?.status,
      { timeout: 60_000 }).toBe("supported");
    await page.reload();
    await page.getByRole("button", { name: "Continue Career", exact: true }).click();
    await openEvidence();
    await expect(page.getByRole("status").filter({ hasText: "Trust 60 → 63" })).toContainText(target.contact);
    await expect(page.getByRole("button", { name: /account against two watches/ })).toHaveCount(0);
  });
});
