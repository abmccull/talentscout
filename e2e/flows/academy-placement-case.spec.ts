import { test, expect } from "../fixtures";
import { seedStructuredEvidenceForPlayer } from "../helpers/structured-evidence";
import type { useGameStore } from "../../src/stores/gameStore";
import { readNativeSave } from "../helpers/native-save";
import type { AlumniRecord } from "../../src/engine/core/types";

test.describe("Academy placement case", () => {
  test.setTimeout(180_000);

  test("brief, structured report, delayed decision, and long-term reviews form one causal case", async ({ gamePage }) => {
    await gamePage.goto();
    await gamePage.injectState({
      currentWeek: 2,
      currentSeason: 1,
      scout: {
        firstName: "Case",
        lastName: "Builder",
        primarySpecialization: "youth",
        reputation: 55,
      },
    });

    const setup = await gamePage.page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      const state = store.getState().gameState;
      const youth = Object.values(state.unsignedYouth)[0] as any;
      const sourceBrief = Object.values(state.youthRecruitmentBriefs)[0] as any;
      if (!youth || !sourceBrief) throw new Error("Academy case fixture is unavailable");
      const player = youth.player;
      const contexts = ["schoolMatch", "academyTrialDay", "parentCoachMeeting"];
      const observations = Object.fromEntries(contexts.map((context, index) => {
        const id = `academy_case_obs_${index}`;
        return [id, {
          id,
          playerId: player.id,
          scoutId: state.scout.id,
          sourceSessionId: `academy_case_session_${index}`,
          week: state.currentWeek,
          season: state.currentSeason,
          context,
          attributeReadings: ["pace", "decisionMaking", "teamwork"].map((attribute) => ({
            attribute,
            perceivedValue: player.attributes[attribute],
            confidence: 0.82,
            observationCount: index + 1,
            rangeLow: Math.max(1, player.attributes[attribute] - 1),
            rangeHigh: Math.min(20, player.attributes[attribute] + 1),
          })),
          notes: [`Independent ${context} evidence.`],
          flaggedMoments: [],
        }];
      }));
      const normalizeCountry = (value: unknown) => String(value ?? "")
        .toLocaleLowerCase()
        .replace(/[^a-z]/g, "");
      const youthCountry = normalizeCountry(youth.country);
      const targetClub = (Object.values(state.clubs) as any[])
        .filter((club) =>
          club.youthAcademyRating >= 5
          && club.playerIds.length + (club.academyPlayerIds?.length ?? 0) < 40
        )
        .sort((left, right) => {
          const leftDomestic = normalizeCountry(state.leagues[left.leagueId]?.country)
            === youthCountry;
          const rightDomestic = normalizeCountry(state.leagues[right.leagueId]?.country)
            === youthCountry;
          return Number(rightDomestic) - Number(leftDomestic)
            || right.youthAcademyRating - left.youthAcademyRating
            || left.id.localeCompare(right.id);
        })[0];
      if (!targetClub) {
        throw new Error("No credible domestic academy destination is available for the case fixture");
      }
      const brief = {
        ...sourceBrief,
        clubId: targetClub.id,
        requiredPositions: [player.position],
        preferredRole: undefined,
        maxAge: Math.max(sourceBrief.maxAge, player.age),
        weeklyWageBudget: 2_000,
        riskTolerance: "medium",
        competitionPressure: 78,
        initialCompetitionPressure: 78,
        status: "open",
      };
      store.getState().loadGame({
        ...state,
        currentWeek: 2,
        schedule: {
          week: 2,
          season: state.currentSeason,
          activities: Array(7).fill(null),
          completed: false,
        },
        unsignedYouth: {
          ...state.unsignedYouth,
          [youth.id]: {
            ...youth,
            discoveredBy: [...new Set([...youth.discoveredBy, state.scout.id])],
          },
        },
        observations: { ...state.observations, ...observations },
        youthRecruitmentBriefs: { [brief.id]: brief },
      });
      store.getState().selectPlayer(player.id);
      store.getState().setScreen("playerProfile");
      return { playerId: player.id, briefId: brief.id, clubId: brief.clubId, clubName: targetClub.name as string };
    });
    await seedStructuredEvidenceForPlayer(gamePage.page, setup.playerId);

    await gamePage.waitForScreen("playerProfile");
    await expect(gamePage.page.getByRole("heading", { name: "Recruitment fit" })).toBeVisible();
    await expect(gamePage.page.getByRole("heading", { name: "What to test next" })).toBeVisible();
    await gamePage.page.getByRole("button", { name: /^(File Report|Write the report)$/i }).click();
    await gamePage.waitForScreen("reportWriter");

    await gamePage.page.getByRole("tab", { name: /^Brief\b/ }).click();
    await expect(gamePage.page.getByRole("heading", { name: "Answer a real club need" })).toBeVisible();
    const identityBriefing = gamePage.page.getByTestId("recruitment-identity-briefing");
    await expect(identityBriefing).toBeVisible();
    await expect(identityBriefing).toContainText(/same case can land differently/i);
    await gamePage.page.getByRole("tab", { name: /^Build the case\b/ }).click();
    await expect(gamePage.page.getByTestId("report-judgment-potential")).toBeVisible();
    const presentationRoom = gamePage.page.getByTestId("report-presentation-room");
    await expect(presentationRoom).toBeVisible();
    await presentationRoom.getByRole("radio", { name: /^Pathway-led\b/ }).click();
    await expect(
      presentationRoom.getByRole("radio", { name: /^Pathway-led\b/ }),
    ).toBeChecked();
    await gamePage.page.getByRole("radio", { name: /^Offer academy place\b/ }).click();
    await gamePage.submitCurrentReportViaUI("strongRecommend");
    await gamePage.waitForScreen("reportHistory");

    const report = await gamePage.page.evaluate(() => {
      const state = (window as any).__GAME_STORE__.getState().gameState;
      return Object.values(state.reports).at(-1) as any;
    });
    expect(report).toMatchObject({
      briefId: setup.briefId,
      intendedClubId: setup.clubId,
      revision: 1,
      recommendedAction: "offerAcademyPlace",
      presentationApproach: "fitLed",
    });
    expect(Object.keys(report.categoryVerdicts)).toEqual(
      expect.arrayContaining(["potential", "roleFit", "characterRisk"]),
    );

    const originalPitch = await gamePage.page.evaluate((playerId) => {
      const store = (window as any).__GAME_STORE__;
      store.getState().scheduleActivity({
        type: "writePlacementReport",
        slots: 1,
        targetId: playerId,
        description: "Pitch the authored academy report",
      }, 0);
      store.getState().setScreen("calendar");
      return store.getState().gameState.schedule.activities[0];
    }, setup.playerId);
    await gamePage.page.getByRole("button", { name: "Choose recipient club", exact: true }).click();
    const audience = gamePage.page.getByRole("dialog", { name: "Choose the academy and shape the pitch" });
    await expect(audience.getByRole("button", { name: /^Pitch / })).toHaveCount(1);
    await audience.getByLabel("Pitch posture").selectOption("pathwayLed");
    await audience.getByRole("button", { name: `Pitch ${setup.clubName}`, exact: true }).click();
    await expect(audience).toBeHidden();
    const savedPitch = await gamePage.page.evaluate(() => (window as any).__GAME_STORE__.getState().gameState.schedule.activities[0]);
    expect(savedPitch).toMatchObject({
      ...originalPitch, destinationClubId: setup.clubId, placementPitchPosture: "pathwayLed",
    });
    await gamePage.waitForScreen("calendar");
    await gamePage.advanceCanonicalWeek();
    const pending = await gamePage.page.evaluate(() => {
      const state = (window as any).__GAME_STORE__.getState().gameState;
      const placement = Object.values(state.placementReports).at(-1) as any;
      return {
        response: placement?.clubResponse,
        deliveryStatus: placement?.deliveryId
          ? state.reportDeliveries[placement.deliveryId]?.status
          : undefined,
        reputation: state.scout.reputation,
      };
    });
    expect(pending).toMatchObject({ response: "pending", deliveryStatus: "awaitingDecision" });

    await gamePage.navigateTo("calendar");
    await gamePage.advanceCanonicalWeek();
    await gamePage.setScreen("youthScouting");
    const advice = gamePage.page.getByRole("button", { name: `Recommend ${setup.clubName}`, exact: true });
    await expect(advice).toBeEnabled();
    await advice.click();
    await expect(advice).toBeDisabled();
    await gamePage.setScreen("calendar");
    await gamePage.advanceCanonicalWeek();
    const resolved = await gamePage.page.evaluate(({ briefId }) => {
      const state = (window as any).__GAME_STORE__.getState().gameState;
      const placement = Object.values(state.placementReports).at(-1) as any;
      const decision = placement?.decisionId ? state.clubDecisions[placement.decisionId] : undefined;
      const reviews = Object.values(state.recommendationReviews) as any[];
      const placementMessage = state.inbox.find(
        (message: any) => message.id === `placement-accepted-${placement?.id}`,
      );
      return {
        response: placement?.clubResponse,
        reasons: decision?.reasons ?? [],
        decisionTotal: decision?.scoreBreakdown?.total,
        presentationScore: decision?.scoreBreakdown?.presentation,
        briefStatus: state.youthRecruitmentBriefs[briefId]?.status,
        fulfilledBriefIds: Object.values(state.youthRecruitmentBriefs).filter((entry: any) => entry.status === "fulfilled").map((entry: any) => entry.id),
        briefFailures: state.youthRecruitmentBriefs[briefId]?.fulfillmentFailures ?? [],
        reviewCheckpoints: reviews.map((review) => review.checkpoint).sort(),
        placementMessageBody: placementMessage?.body,
        reputation: state.scout.reputation,
      };
    }, { briefId: setup.briefId });

    expect(resolved.response).toBe("accepted");
    expect(resolved.reasons.length).toBeGreaterThanOrEqual(3);
    expect(resolved.decisionTotal).toBeGreaterThanOrEqual(66);
    expect(resolved.presentationScore).toBeGreaterThanOrEqual(0);
    expect(resolved.presentationScore).toBeLessThanOrEqual(100);
    expect(resolved.reasons.some((reason: string) => reason.includes("Pathway-led presentation"))).toBe(true);
    expect(resolved.reasons.some((reason: string) => /fit \d+\/100/.test(reason))).toBe(true);
    expect(resolved.briefStatus, resolved.briefFailures.join(", ")).toBe("fulfilled");
    expect(resolved.fulfilledBriefIds).toEqual([setup.briefId]);
    expect(resolved.reviewCheckpoints).toEqual(["oneSeason", "twoSeasons"]);
    const earnedReputation = resolved.reputation - pending.reputation;
    expect(earnedReputation).toBeGreaterThanOrEqual(5);
    expect(resolved.placementMessageBody).toContain(
      `increased by ${earnedReputation.toFixed(1)} reputation`,
    );

    // Introduce a family enquiry on the registration just earned. Scheduling,
    // visiting and establishing the new club facts all run through the live UI.
    const requestId = await gamePage.page.evaluate(playerId => {
      const store = (window as unknown as Window & { __GAME_STORE__: typeof useGameStore }).__GAME_STORE__;
      const state = store.getState().gameState!;
      const record = state.alumniRecords.find(entry => entry.playerId === playerId)!;
      const id = "placement-check:" + record.id;
      const check = { id, reason: "managerChanged" as const, detail: "The manager has changed since signing.",
        opened: { week: state.currentWeek, season: state.currentSeason } };
      store.setState({ gameState: { ...state, alumniRecords: state.alumniRecords.map(alumnus => alumnus === record
        ? { ...record, aftercare: { ...record.aftercare, check } } : alumnus) } });
      return id;
    }, setup.playerId);
    await gamePage.setScreen("dashboard");
    const care = gamePage.page.getByRole("region", { name: "Placement follow-up" });
    await expect(care).toContainText("The manager has changed");
    await care.getByRole("button", { name: /Check the pathway/ }).click();
    await expect(care).toContainText("Booked for this week");
    const booked = await gamePage.page.evaluate(() => {
      const api = (window as unknown as Window & { __GAME_STORE__: typeof useGameStore }).__GAME_STORE__;
      return api.getState().gameState!.schedule.activities.filter(slot => slot?.instanceId?.startsWith("aftercare:"));
    });
    expect(booked).toEqual([expect.objectContaining({ slots: 1, instanceId: "aftercare:" + requestId })]);
    await gamePage.setScreen("calendar");
    await gamePage.advanceCanonicalWeek();
    await expect.poll(async () => {
      const save = await readNativeSave(gamePage.page, 0, ["alumniRecords"]);
      const records: AlumniRecord[] = save?.state.alumniRecords ?? [];
      return records.find(alumnus => alumnus.playerId === setup.playerId)?.aftercare?.check;
    }, { timeout: 20_000 }).toMatchObject({
      id: requestId, author: "You", outcome: "checked", findings: expect.stringContaining("The club lists"),
    });
    gamePage.expectNoConsoleErrors();
  });
});
