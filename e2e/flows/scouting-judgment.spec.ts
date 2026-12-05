import { saveFilmMark } from "../helpers/eyeTestWatch";
import { test, expect, type GamePage } from "../fixtures";
import { readNativeSave } from "../helpers/native-save";
import type { ReflectionJournalEntry, ScoutEvidenceClaim } from "../../src/engine/core/types";
import type { GameStoreState } from "../../src/stores/gameStoreTypes";
import type { StoreApi } from "zustand";

// Only the isolated browser export exposes this setup bridge.
type Bridge = StoreApi<GameStoreState>;
type TestWindow = Window & { __GAME_STORE__: Bridge };

async function seedCareer(gamePage: GamePage, worldSeed?: string) {
  gamePage.page.setDefaultTimeout(15_000);
  await gamePage.goto();
  await gamePage.injectState({ currentSeason: 1, currentWeek: 8, worldSeed, scout: { primarySpecialization: "youth" } });
}

test.describe("scouting judgment in the rendered career", () => {
  test.setTimeout(150_000);

  test.use({ hasTouch: true });

  for (const choice of ["Stay and watch", "Take the introduction"] as const) {
    test(choice + " after flagging a contested prospect", async ({ gamePage, page }, testInfo) => {
      const sample = [
        { seed: "e2e-seed-42", cpuRate: 4 },
        { seed: "touchline-wet-ground", cpuRate: 1 },
        { seed: "touchline-late-kickoff", cpuRate: 6 },
      ][testInfo.repeatEachIndex % 3];
      await seedCareer(gamePage, sample.seed);
      await page.setViewportSize({ width: choice === "Stay and watch" ? 1280 : 390, height: 800 });
      // A real rival is pursuing this known youth when the scout opens the watch.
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
        const session = store.getState().activeSession!;
        return { name, playerId: player.id, sessionId: session.id, rival: rival.name, phase: session.currentPhaseIndex, count: session.phases.length };
      });
      await expect(page.getByRole("region", { name: "Touchline decision" })).toHaveCount(0);
      if (choice === "Stay and watch") {
        const device = await page.context().newCDPSession(page);
        await device.send("Emulation.setCPUThrottlingRate", { rate: sample.cpuRate });
      }
      await saveFilmMark(page, { playerName: target.name });
      const prompt = page.getByRole("region", { name: "Touchline decision" });
      await expect(prompt).toContainText(target.rival);
      const action = prompt.getByRole("button", { name: choice });
      if (choice === "Stay and watch") {

        await action.focus();
        await expect(action).toBeFocused();
        await page.keyboard.press("Enter");
      }
      else { await action.tap(); }
      await expect(prompt).toHaveCount(0);
      if (choice === "Stay and watch") {
        const saved = await gamePage.getActiveSession();
        expect(saved?.state).toBe("active");
        expect(saved?.totalPhases).toBe(target.count);
      } else {
        await expect.poll(() => gamePage.getActiveSession()).toBeNull();
        await expect.poll(async () => {
          const save = await readNativeSave(page, 0, ["reflectionJournal", "accessAgreements"]);
          const entries = Object.values(save?.state.reflectionJournal ?? {}) as ReflectionJournalEntry[];
          const visit = entries.find(entry => entry.sessionId === target.sessionId);
          const access = save?.state.accessAgreements?.["touchline:" + target.sessionId + ":" + target.playerId];
          return { phases: [...new Set(visit?.fieldAccounts?.map(account => account.phaseIndex))], access: access?.scope };
        }, { timeout: 60_000 }).toEqual({ phases: [target.phase], access: "playerEarlyAccess" });
      }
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
