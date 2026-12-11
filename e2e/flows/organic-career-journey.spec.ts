import type { useGameStore } from "../../src/stores/gameStore";
import type { Page } from "@playwright/test";
import { dismissCareerMomentOverlays, expect, GamePage, test } from "../fixtures";

type FieldworkTestWindow = Window & typeof globalThis & {
  __GAME_STORE__: typeof useGameStore;
  __WATCH_BOOKED_SUBJECT__: (playerId: string) => boolean;
};

async function installFieldworkReader(page: Page) {
  // The long-career proof uses the same reader commands as a person staying on their booked shirt.
  // Read the admitted account only. A genuinely quiet outing can finish without a claim.
  await page.evaluate(() => {
    const browser = window as unknown as FieldworkTestWindow;
    browser.__WATCH_BOOKED_SUBJECT__ = playerId => {
      const api = browser.__GAME_STORE__.getState;
      const start = api().activeSession;
      if (!start?.fieldAccount) throw new Error("Expected a booked field visit");
      if (start.state === "setup") api().beginSession();
      const shirt = start.fieldAccount.participants.find(shirt => shirt.playerId === playerId);
      if (shirt) api().chooseFieldFocus(shirt.alias);
      let marked = false;
      for (let step = 0; step < start.phases.length; step++) {
        const session = api().activeSession;
        if (!session?.fieldAccount || session.state !== "active") throw new Error("Visit closed before its account was filed");
        const current = session.fieldAccount.witnessed.find(w => w.phaseIndex === session.currentPhaseIndex);
        for (const fact of current?.facts ?? []) {
          if (fact.subject?.playerId !== playerId) continue;
          if (!api().fileFieldFact(fact.factId)) throw new Error("The notebook rejected a witnessed action");
          const saved = api().activeSession?.eyeTestMarks?.find(m => m.factId === fact.factId);
          if (!saved) throw new Error("Missing fieldwork receipt");
          api().addFieldReading(fact.factId, {
            reaction: "interesting", interpretation: saved.supported[0] ?? "noConclusion",
            note: fact.text, nextTest: "Look for repetition against different opposition.",
          });
          marked = true;
        }
        if (marked || session.currentPhaseIndex + 1 === start.phases.length) break;
        api().advanceSessionPhase();
        if (api().activeSession?.currentPhaseIndex === session.currentPhaseIndex) {
          api().chooseTouchlineAction("stay");
          if (api().activeSession?.currentPhaseIndex === session.currentPhaseIndex) api().advanceSessionPhase();
        }
      }
      if (!api().finishFieldwork(marked ? playerId : null)) throw new Error("The field visit could not be filed");
      return marked;
    };
  });
}

async function authorReportsToThreshold(page: Page, count: number, reputation: number) {
  for (let week = 0; week < 30; week++) {
    const work = await page.evaluate(({ count, reputation }) => {
      const browser = window as unknown as FieldworkTestWindow;
      const api = browser.__GAME_STORE__.getState;
      const opening = api().gameState!;
      const reported = new Set(Object.values(opening.reports).map(report => report.playerId));
      const home = (opening.scout.homeCountry ?? "england").toLowerCase();
      const candidates = Object.values(opening.players).filter(player => {
        const club = opening.clubs[player.clubId];
        return player.age <= 21 && club && opening.leagues[club.leagueId]?.country.toLowerCase() === home
          && !reported.has(player.id);
      });
      for (let day = 0; day < 7; day++) {
        const state = api().gameState!;
        if (state.scout.reportsSubmitted >= count && state.scout.reputation >= reputation) break;
        if (state.schedule.activities[day]) continue;
        const player = candidates.shift();
        if (!player) throw new Error("The domestic academy circuit has no further unreported players");
        const club = state.clubs[player.clubId];
        api().scheduleActivity({ type: "academyVisit", slots: 1, targetId: player.id,
          description: "Visit " + club.name + " to watch " + player.lastName }, day);
        const appointment = api().gameState!.schedule.activities[day];
        if (appointment?.type !== "academyVisit" || appointment.targetId !== player.id) continue;
        const activityInstanceId = appointment.instanceId ? appointment.instanceId + ":d" + day : "academyVisit-d" + day;
        api().startObservationSession("academyVisit", [{
          playerId: player.id, name: player.firstName + " " + player.lastName, position: player.position,
        }], player.id, { activityInstanceId, returnScreen: "dashboard" });
        if (!browser.__WATCH_BOOKED_SUBJECT__(player.id)) continue;
        api().startReport(player.id);
        api().submitReport("recommend", "Academy watch at " + club.name,
          ["First-hand account in the notebook"], ["Requires continued monitoring"]);
        if (!Object.values(api().gameState!.reports).some(report => report.playerId === player.id)) {
          throw new Error("A witnessed report was refused: " + api().gameState!.inbox.at(-1)?.body);
        }
      }
      const state = api().gameState!;
      return { reportCount: state.scout.reportsSubmitted, reputation: state.scout.reputation,
        observationCount: Object.keys(state.observations).length };
    }, { count, reputation });
    console.info(`Academy circuit: ${work.reportCount} reports and ${work.reputation} standing (aim ${count}/${reputation})`);
    if (work.reportCount >= count && work.reputation >= reputation) return work;
    await advanceCanonicalEmptyWeek(page);
  }
  throw new Error("The academy circuit did not produce the required reports within 30 weeks");
}

async function sellReportsToWorkingCapital(page: Page, targetBalance: number) {
  return page.evaluate((target) => {
    const store = (window as any).__GAME_STORE__;
    if (!store?.getState()?.gameState) throw new Error("Game state not ready");

    const openingState = store.getState().gameState;
    const openingBalance = openingState.finances.balance;
    const openingReportRevenue = openingState.finances.reportSalesRevenue;
    const reportIds = Object.keys(openingState.reports).filter((reportId) =>
      !openingState.finances.reportListings.some(
        (listing: any) => listing.reportId === reportId && listing.status === "sold",
      )
    );
    let sales = 0;

    for (const reportId of reportIds) {
      let state = store.getState().gameState;
      if (state.finances.balance >= target) break;

      const buyers = Object.values(state.clubs)
        .map((club: any) => ({
          club,
          scoutingBudget: Math.max(
            750,
            Math.round(club.scoutingBudget ?? Math.min(club.budget * 0.08, 50_000)),
          ),
        }))
        .sort((left: any, right: any) => right.scoutingBudget - left.scoutingBudget);
      const buyer = buyers[0];
      if (!buyer || buyer.scoutingBudget < 750) {
        throw new Error("No club can fund a market-rate report bid");
      }

      // Recommend-level reports normally command roughly GBP800-GBP2,000
      // when sold exclusively. Keep the controlled offer conservative while
      // allowing clubs' ring-fenced scouting budgets to remain authoritative.
      const amount = Math.min(1_400, buyer.scoutingBudget);
      store.getState().listReportForSale(reportId, amount, true, buyer.club.id);
      state = store.getState().gameState;
      const listing = state.finances.reportListings.find(
        (candidate: any) => candidate.reportId === reportId && candidate.status === "active",
      );
      if (!listing) continue;

      // This helper runs more than once in the same career. Bid IDs are a
      // global lookup key in the store, so include the listing identity rather
      // than restarting a local counter and accidentally targeting an older bid.
      const bidId = `organic_market_bid_${listing.id}_${sales + 1}`;
      const bid = {
        id: bidId,
        listingId: listing.id,
        clubId: buyer.club.id,
        amount,
        placedWeek: state.currentWeek,
        placedSeason: state.currentSeason,
        expiryWeek: listing.biddingEndsWeek,
        expirySeason: listing.biddingEndsSeason,
        status: "pending",
        needMatchScore: 75,
        bidReason: "Strong youth evidence matches the club recruitment brief",
      };
      store.setState({
        gameState: {
          ...state,
          finances: {
            ...state.finances,
            reportListings: state.finances.reportListings.map((candidate: any) =>
              candidate.id === listing.id
                ? { ...candidate, bids: [...candidate.bids, bid] }
                : candidate
            ),
          },
        },
      });
      store.getState().acceptMarketplaceBid(bidId);

      const soldState = store.getState().gameState;
      const saleRecorded = soldState.finances.transactions.some(
        (transaction: any) =>
          transaction.referenceId === `marketplace:${listing.id}:buyer:${buyer.club.id}`,
      );
      if (!saleRecorded) {
        throw new Error(`Marketplace sale was not recorded for ${reportId}`);
      }
      sales += 1;
    }

    const finalState = store.getState().gameState;
    if (finalState.finances.balance < target) {
      throw new Error(
        `Report sales raised balance from ${openingBalance} to ${finalState.finances.balance}; target was ${target}`,
      );
    }
    return {
      sales,
      openingBalance,
      balance: finalState.finances.balance,
      reportRevenue:
        finalState.finances.reportSalesRevenue - openingReportRevenue,
      deliveries: Object.keys(finalState.reportDeliveries ?? {}).length,
      firstSaleBonusUsed: finalState.finances.starterBonus.firstReportBonusUsed,
    };
  }, targetBalance);
}

async function advanceCanonicalEmptyWeek(page: Page) {
  const result = await page.evaluate(async () => {
    const store = (window as any).__GAME_STORE__;
    const before = store.getState().gameState;
    store.getState().startWeekSimulation();
    await store.getState().fastForwardWeek();
    const postSimulationStore = store.getState();
    const after = postSimulationStore.gameState;
    return {
      before: { week: before.currentWeek, season: before.currentSeason },
      after: {
        week: after.currentWeek,
        season: after.currentSeason,
        tier: after.scout.careerTier,
      },
      celebration: postSimulationStore.pendingCelebration
        ? {
            tier: postSimulationStore.pendingCelebration.tier,
            title: postSimulationStore.pendingCelebration.title,
          }
        : null,
    };
  });

  // Canonical completion deliberately presents one blocking layer at a time:
  // the week summary first, then any earned milestone. Scope every action to
  // the named dialog so a late React render cannot retarget a positional
  // locator to a covered control.
  const weekSummary = page.getByRole("dialog", { name: "Week Summary" });
  await expect(weekSummary).toBeVisible({ timeout: 5_000 });
  await weekSummary.getByRole("button", {
    name: result.celebration?.title === "Career Promotion!"
      ? "Continue to promotion"
      : result.celebration
        ? "Continue to milestone"
        : "Close week summary",
  }).click();
  await expect(weekSummary).toBeHidden();

  if (result.celebration?.tier === "major" || result.celebration?.tier === "epic") {
    const accessibleName = result.celebration.tier === "epic"
      ? `Epic achievement: ${result.celebration.title}`
      : `Achievement: ${result.celebration.title}`;
    const celebration = page.getByRole("dialog", { name: accessibleName });
    await expect(celebration).toBeVisible({ timeout: 5_000 });
    await celebration.getByRole("button", {
      name: result.celebration.tier === "epic" ? "Incredible!" : "Continue",
    }).click();
    await expect(celebration).toBeHidden();
  }

  // Career moments deliberately outrank navigation and season controls. A
  // long-form journey must acknowledge the persisted queue through the same
  // rendered Continue action a player uses before interacting with the screen
  // underneath it.
  await dismissCareerMomentOverlays(page);

  if (result.after.season > result.before.season) {
    // Season Awards is a deliberately lazy late-career workspace. The store
    // route changes synchronously after the summary, while the production
    // chunk can still be committing on a cold browser. Wait for that real
    // destination instead of treating the route-level loading fallback as a
    // missing season review.
    await page.waitForFunction(
      () => (window as any).__GAME_STORE__?.getState()?.currentScreen === "seasonAwards",
      undefined,
      { timeout: 20_000 },
    );
    await page
      .getByText(/^Loading workspace/)
      .waitFor({ state: "hidden", timeout: 20_000 });
    await expect(
      page.getByRole("heading", {
        name: `Season ${result.before.season} Complete`,
      }),
    ).toBeVisible({ timeout: 20_000 });
    // A queued consequence can mount while the season workspace loads.
    // Acknowledge its actual Continue control before using the review beneath it.
    await dismissCareerMomentOverlays(page);
    await expect(page.getByTestId("career-moment-overlay")).toBeHidden();
    await page.getByRole("button", { name: "Continue to Next Season" }).click();
  }

  return result;
}

async function earnCourseQualification(page: Page, courseId: string) {
  const enrollment = await page.evaluate((id) => {
    const store = (window as any).__GAME_STORE__;
    store.getState().enrollInCourse(id);
    const state = store.getState().gameState;
    return {
      courseId: state.finances.activeEnrollment?.courseId ?? null,
      balance: state.finances.balance,
    };
  }, courseId);
  expect(enrollment.courseId, `course enrollment failed for ${courseId}`).toBe(courseId);
  expect(enrollment.balance).toBeGreaterThanOrEqual(0);

  for (let week = 0; week < 30; week++) {
    const completed = await page.evaluate((id) =>
      (window as any).__GAME_STORE__.getState().gameState.finances.completedCourses.includes(id),
    courseId);
    if (completed) return;
    await page.evaluate((id) => {
      const store = (window as any).__GAME_STORE__;
      const schedule = store.getState().gameState.schedule.activities;
      const studyDay = schedule.findIndex((activity: unknown) => activity === null);
      if (studyDay < 0) {
        throw new Error(`No planner day remained for course study: ${id}`);
      }
      store.getState().scheduleActivity({
        type: "study",
        slots: 1,
        description: `Study toward ${id}`,
      }, studyDay);
    }, courseId);
    await advanceCanonicalEmptyWeek(page);
  }

  throw new Error(`Course did not complete through canonical weeks: ${courseId}`);
}

async function earnAcceptedYouthPlacement(page: Page) {
  const attemptedOutcomes: string[] = [];

  for (let attempt = 0; attempt < 3; attempt++) {
    const prepared = await page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      const state = store.getState().gameState;
      const reportedPlayerIds = new Set(
        Object.values(state.reports).map((report: any) => report.playerId),
      );
      const openNeeds = (Object.values(state.youthRecruitmentBriefs) as any[])
        .filter(brief => {
          const club = state.clubs[brief.clubId];
          return brief.status === "open" && club?.youthAcademyRating >= 5
            && club.playerIds.length + (club.academyPlayerIds?.length ?? 0) < 40
            && (brief.expiresSeason - state.currentSeason) * 52 + brief.expiresWeek - state.currentWeek >= 3;
        })
        .sort((left, right) => right.weeklyWageBudget - left.weeklyWageBudget || left.id.localeCompare(right.id));
      const pool = (Object.values(state.unsignedYouth) as any[])
        .filter(youth => !youth.placed && !youth.retired && !reportedPlayerIds.has(youth.player.id))
        .sort((left, right) => Number(right.discoveredBy.includes(state.scout.id)) - Number(left.discoveredBy.includes(state.scout.id))
          || left.player.lastName.localeCompare(right.player.lastName));
      const cases = openNeeds.flatMap(brief => {
        const domestic = state.leagues[state.clubs[brief.clubId].leagueId]?.country.toLowerCase();
        return pool.filter(youth => youth.country.toLowerCase() === domestic
          && brief.requiredPositions.includes(youth.player.position) && youth.player.age <= brief.maxAge)
          .map(youth => ({ brief, youth }));
      });
      const first = cases[0];
      if (!first) throw new Error("No domestic player of the requested age and position matched an open academy place");
      const { brief, youth } = first;
      const player = youth.player;
      const api = store.getState;
      for (const context of ["academyVisit", "trainingVisit", "schoolMatch", "academyTrialDay"]) {
        const day = api().gameState.schedule.activities.findIndex((a: unknown) => !a);
        if (day < 0) break;
        api().scheduleActivity({ type: context, slots: 1, targetId: player.id,
          description: "Observe " + player.lastName + " for the academy place at " + state.clubs[brief.clubId].name }, day);
        const booking = api().gameState.schedule.activities[day];
        if (booking?.type !== context || booking.targetId !== player.id) continue;
        api().startObservationSession(context, [{
          playerId: player.id, name: player.firstName + " " + player.lastName, position: player.position,
        }], player.id, { activityInstanceId: booking.instanceId ? booking.instanceId + ":d" + day : context + "-d" + day, returnScreen: "dashboard" });
        (window as unknown as FieldworkTestWindow).__WATCH_BOOKED_SUBJECT__(player.id);
      }
      api().startReport(player.id);
      return { youthId: youth.id, playerId: player.id, briefId: brief.id, targetClubId: brief.clubId };
    });
    await dismissCareerMomentOverlays(page);
    await page.getByRole("tab", { name: /^Brief\b/ }).click();
    await page.getByLabel("Recruitment brief").selectOption(prepared.briefId);
    await new GamePage(page).submitCurrentReportViaUI("strongRecommend");
    await page.evaluate(({ playerId, targetClubId, briefId }) => {
      const store = (window as any).__GAME_STORE__;
      const state = store.getState().gameState;
      const report = (Object.values(state.reports) as any[]).find(report => report.playerId === playerId && report.briefId === briefId);
      if (!report?.evidenceAssessment?.evidenceIds.length) throw new Error("Director proposal was missing its firsthand football evidence");
      const day = state.schedule.activities.findIndex((a: unknown) => !a);
      if (day < 0) throw new Error("No planner space remained to present the academy case");
      store.getState().scheduleActivity({
        type: "writePlacementReport", slots: 1, targetId: playerId, destinationClubId: targetClubId,
        placementPitchPosture: "pathwayLed", placementSupportCondition: "playingPathway",
        description: "Present the evidenced case for the open academy position",
      }, day);
      store.getState().setScreen("calendar");
    }, prepared);

    await advanceCanonicalEmptyWeek(page);
    await advanceCanonicalEmptyWeek(page);
    const openClub = await page.evaluate(({ youthId }) => {
      const api = (window as any).__GAME_STORE__.getState();
      const state = api.gameState;
      const offers = Object.values(state.placementReports) as Array<{ unsignedYouthId: string; targetClubId: string; offer?: { status: string } }>;
      const offer = offers.find(candidate => candidate.unsignedYouthId === youthId && candidate.offer?.status === "open");
      if (!offer) return undefined;
      api.setScreen("youthScouting");
      return state.clubs[offer.targetClubId].name as string;
    }, { youthId: prepared.youthId });
    if (openClub) {
      await dismissCareerMomentOverlays(page);
      await page.getByRole("button", { name: `Recommend ${openClub}`, exact: true }).click();
      await advanceCanonicalEmptyWeek(page);
    }
    const outcome = await page.evaluate(({ youthId, playerId }) => {
      const state = (window as any).__GAME_STORE__.getState().gameState;
      const placement = (Object.values(state.placementReports) as any[]).find(
        (candidate) => candidate.unsignedYouthId === youthId,
      );
      const message = state.inbox.find(
        (candidate: any) => candidate.id === `placement-accepted-${placement?.id}`,
      );
      return {
        response: placement?.clubResponse ?? "missing",
        quality: placement?.qualityScore,
        reasons: placement?.offer?.clubReasons ?? (Object.values(state.clubDecisions ?? {}) as any[]).find(decision => decision.placementReportId === placement?.id)?.reasons,
        reputation: state.scout.reputation,
        signingCount: state.playerMovementHistory.filter((m: { playerId: string; type: string }) => m.playerId === playerId && m.type === "youthSigning").length,
        alumniCount: state.alumniRecords.filter((record: { playerId: string }) => record.playerId === playerId).length,
        creditDelta: Number(placement?.signingCredit?.delta ?? 0),
        acceptedMessage: message?.body ?? "",
      };
    }, { youthId: prepared.youthId, playerId: prepared.playerId });

    const receipt = { ...prepared, ...outcome };
    await test.info().attach("academy-proposal-" + (attempt + 1) + ".json", {
      body: JSON.stringify(receipt, null, 2), contentType: "application/json",
    });
    attemptedOutcomes.push(JSON.stringify({ response: outcome.response, quality: outcome.quality, reasons: outcome.reasons }));
    if (outcome.response === "accepted") {
      // Transfers and other client work can change standing while the family considers the offer.
      expect(outcome.signingCount).toBe(1);
      expect(outcome.alumniCount).toBe(1);
      expect(outcome.creditDelta).toBeGreaterThan(0);
      expect(outcome.acceptedMessage).toContain(`increased by ${outcome.creditDelta.toFixed(1)} reputation`);
      return outcome;
    }
  }

  throw new Error(`No organic youth placement was accepted: ${attemptedOutcomes.join(", ")}`);
}

test.describe("Organic career journey", () => {
  test("an open academy position can become a signing through a firsthand case", async ({ gamePage }) => {
    test.setTimeout(150_000);
    await gamePage.goto();
    await gamePage.startNewGame({ firstName: "Local", lastName: "Scout", specialization: "youth", worldSeed: "academy-local-vacancy" });
    await installFieldworkReader(gamePage.page);
    await earnAcceptedYouthPlacement(gamePage.page);
  });

  test("fresh Youth work earns a path choice, leadership, retirement, and inherited legacy", async ({ gamePage }) => {
    // This story advances a full season with canonical world processing and
    // closes every player-facing summary/milestone through the rendered UI.
    // Keep a release-machine budget that covers the complete season journey;
    // the assertions and per-action timeouts remain strict.
    test.setTimeout(600_000);

    await gamePage.goto();
    await gamePage.startNewGame({
      firstName: "Organic",
      lastName: "Browser",
      specialization: "youth",
      worldSeed: "organic-browser-career",
    });

    expect(await gamePage.getGameStateValue("scout.careerTier")).toBe(1);
    expect(await gamePage.getGameStateValue("scout.careerPath")).toBe("independent");
    expect(await gamePage.getGameStateValue("scout.careerPathChosen")).toBe(false);

    await installFieldworkReader(gamePage.page);
    const firstWork = await authorReportsToThreshold(gamePage.page, 20, 20);
    expect(firstWork.reportCount).toBeGreaterThanOrEqual(5);
    expect(firstWork.reputation).toBeGreaterThanOrEqual(20);
    expect(firstWork.observationCount).toBeGreaterThanOrEqual(firstWork.reportCount);

    const tierAdvance = await advanceCanonicalEmptyWeek(gamePage.page);
    expect(tierAdvance.after.tier).toBe(2);
    expect(await gamePage.getGameStateValue("scout.careerPathChosen")).toBe(false);

    // Save the actual decision point, prove the club branch creates real
    // employment, then reload and commit to the independent branch.
    await gamePage.page.evaluate(async () => {
      const store = (window as any).__GAME_STORE__;
      await store.getState().saveToSlot(4, "Organic career choice point");
    });
    await gamePage.setScreen("career");
    await dismissCareerMomentOverlays(gamePage.page);
    const careerPath = gamePage.page.getByRole("region", { name: "Career path" });
    const acceptClubRole = careerPath.getByRole("button", { name: "Accept club role" });
    const clubTerms = careerPath.locator("#career-path-club-terms");
    await expect(acceptClubRole).toHaveAccessibleDescription(/£[\d,]+ per week/);
    await expect(clubTerms).toContainText("club travel allowance");
    const reviewedTerms = await clubTerms.innerText();
    expect(await gamePage.getGameStateValue("scout.careerPathChosen")).toBe(false);
    await acceptClubRole.press("Enter");
    await expect.poll(() => gamePage.getGameStateValue("scout.careerPath")).toBe("club");
    await expect(gamePage.page.getByRole("status").filter({ hasText: "You joined" })).toBeFocused();
    const acceptedClubId = await gamePage.getGameStateValue("scout.currentClubId");
    const acceptedSalary = await gamePage.getGameStateValue("scout.salary");
    const acceptedClubName = await gamePage.getGameStateValue(`clubs.${acceptedClubId}.name`);
    const acceptedTravelBudget = await gamePage.getGameStateValue("scout.employmentContract.travelBudget");
    expect(acceptedClubId).toBeTruthy();
    expect(acceptedClubName).toBeTruthy();
    expect(acceptedSalary).toBeGreaterThan(0);
    expect(reviewedTerms).toContain(String(acceptedClubName));
    expect(reviewedTerms).toContain(`£${Number(acceptedSalary).toLocaleString("en-GB")} per week`);
    expect(reviewedTerms).toContain(`£${Number(acceptedTravelBudget).toLocaleString("en-GB")} club travel allowance`);

    await gamePage.page.evaluate(async () => {
      const store = (window as any).__GAME_STORE__;
      await store.getState().loadFromSlot(4);
    });
    await expect.poll(() => gamePage.getGameStateValue("scout.careerPathChosen")).toBe(false);
    expect(await gamePage.getGameStateValue("scout.reportsSubmitted")).toBe(firstWork.reportCount);
    await gamePage.setScreen("career");
    await dismissCareerMomentOverlays(gamePage.page);
    const independent = gamePage.page.getByRole("button", { name: "Choose Independent Scout", exact: true });
    await expect(independent).toHaveAccessibleDescription(/no club salary/i);
    await independent.press("Enter");
    await expect(gamePage.page.getByRole("status").filter({ hasText: "You chose the independent path" })).toBeFocused();
    await expect.poll(() => gamePage.getGameStateValue("scout.careerPathChosen")).toBe(true);
    expect(await gamePage.getGameStateValue("scout.careerPath")).toBe("independent");

    // Fund Tier 2 independent operating costs from the reports already authored
    // before running the next multi-week academy circuit.
    const earlyOperatingCapital = await sellReportsToWorkingCapital(gamePage.page, 5_500);
    const leadershipWork = await authorReportsToThreshold(gamePage.page, 51, 30);
    expect(leadershipWork.reportCount).toBeGreaterThanOrEqual(51);
    expect(leadershipWork.reputation).toBeGreaterThanOrEqual(30);
    expect(leadershipWork.reputation).toBeLessThan(40);

    // These are controlled offers and financing inputs, accepted through the
    // same player actions as normal generated offers. Tiers are never injected.
    await gamePage.page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      // The canonical lender caps a tier-2 agency below the old unrestricted
      // £20k test facility. A £5k offer is within underwriting and still gives
      // the business enough working capital for its tier-3 threshold.
      store.getState().takeLoanAction("business", 5_000);
    });
    const foundationCapital = await sellReportsToWorkingCapital(gamePage.page, 10_000);
    expect(foundationCapital.openingBalance).toBeLessThan(20_000);
    expect(foundationCapital.balance).toBeLessThan(25_000);
    expect(foundationCapital.reportRevenue).toBe(foundationCapital.sales * 1_400);
    await earnCourseQualification(gamePage.page, "fa_level_1");
    await earnCourseQualification(gamePage.page, "fa_level_2");
    if ((await gamePage.getGameStateValue("scout.reputation") as number) < 40) {
      await earnAcceptedYouthPlacement(gamePage.page);
    }
    const qualifiedWork = await authorReportsToThreshold(gamePage.page, leadershipWork.reportCount, 40);
    await gamePage.page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      const clubId = Object.keys(store.getState().gameState.clubs)[0];
      store.getState().acceptRetainerContract({
        id: "organic_retainer_1",
        clubId,
        tier: 2,
        monthlyFee: 2_000,
        requiredReportsPerMonth: 3,
        reportsDeliveredThisMonth: 0,
        status: "active",
      });
    });
    const tierThreeCapital = await sellReportsToWorkingCapital(gamePage.page, 9_000);
    const tierThreeRequirements = await gamePage.page.evaluate(() => {
      const state = (window as any).__GAME_STORE__.getState().gameState;
      return {
        path: state.scout.careerPath,
        pathChosen: state.scout.careerPathChosen,
        independentTier: state.scout.independentTier,
        reputation: state.scout.reputation,
        reports: state.scout.reportsSubmitted,
        balance: state.finances.balance,
        retainers: state.finances.retainerContracts.filter(
          (contract: any) => contract.status === "active",
        ).length,
        completedCourses: state.finances.completedCourses,
      };
    });
    expect(tierThreeRequirements).toMatchObject({
      path: "independent",
      pathChosen: true,
      independentTier: 2,
      reputation: expect.any(Number),
      reports: qualifiedWork.reportCount,
      balance: expect.any(Number),
      retainers: 1,
    });
    expect(tierThreeRequirements.reputation).toBeGreaterThanOrEqual(40);
    expect(tierThreeRequirements.balance).toBeGreaterThanOrEqual(5_000);
    expect(tierThreeRequirements.completedCourses).toEqual(
      expect.arrayContaining(["fa_level_1", "fa_level_2"]),
    );
    expect((await advanceCanonicalEmptyWeek(gamePage.page)).after.tier).toBe(3);
    await gamePage.page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      for (const contract of store.getState().gameState.finances.retainerContracts) {
        if (contract.status === "active") {
          store.getState().cancelRetainerContract(contract.id);
        }
      }
    });

    // Leadership is earned through both outcomes and professional education.
    // Complete the prerequisite chain through canonical time rather than
    // injecting the Tier 4 gate qualification into financial state. The
    // agency first funds tuition and loan servicing through additional work.
    const qualificationCapital = await sellReportsToWorkingCapital(
      gamePage.page,
      15_000,
    );
    expect(qualificationCapital.balance).toBeGreaterThanOrEqual(12_000);
    await earnCourseQualification(gamePage.page, "fa_level_3");

    // The first free week after qualifying is a chance to place a prospect.
    // Family review and paid work then count alongside reports toward leadership.
    await earnAcceptedYouthPlacement(gamePage.page);
    for (let caseIndex = 0; caseIndex < 2; caseIndex++) {
      if ((await gamePage.getGameStateValue("scout.reputation") as number) >= 56) break;
      await earnAcceptedYouthPlacement(gamePage.page);
    }
    const finalStanding = await authorReportsToThreshold(gamePage.page, 66, 60);
    expect(finalStanding.reportCount).toBeGreaterThanOrEqual(66);
    expect(finalStanding.reputation).toBeGreaterThanOrEqual(60);

    await gamePage.page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      for (const contract of store.getState().gameState.finances.retainerContracts) {
        if (contract.status === "suspended") {
          store.getState().cancelRetainerContract(contract.id);
        }
      }
      const clubIds = Object.keys(store.getState().gameState.clubs);
      for (let index = 2; index <= 8; index++) {
        const activeRetainers = store.getState().gameState.finances.retainerContracts.filter(
          (contract: any) => contract.status === "active",
        ).length;
        if (activeRetainers >= 3) break;
        store.getState().acceptRetainerContract({
          id: `organic_retainer_${index}`,
          clubId: clubIds[(index - 1) % clubIds.length] ?? clubIds[0],
          tier: 2,
          monthlyFee: 2_000,
          requiredReportsPerMonth: 3,
          reportsDeliveredThisMonth: 0,
          status: "active",
        });
      }
      store.getState().upgradeAgencyOffice("small");
      store.getState().hireAgencyEmployee("analyst");
    });
    const marketplaceCapital = await sellReportsToWorkingCapital(
      gamePage.page,
      24_000,
    );
    const cumulativeMarketplaceSales = earlyOperatingCapital.sales
      + foundationCapital.sales
      + tierThreeCapital.sales
      + qualificationCapital.sales
      + marketplaceCapital.sales;
    const cumulativeReportRevenue = earlyOperatingCapital.reportRevenue
      + foundationCapital.reportRevenue
      + tierThreeCapital.reportRevenue
      + qualificationCapital.reportRevenue
      + marketplaceCapital.reportRevenue;
    expect(cumulativeMarketplaceSales).toBeGreaterThanOrEqual(2);
    expect(cumulativeReportRevenue).toBeGreaterThanOrEqual(2_800);
    expect(marketplaceCapital.deliveries).toBeGreaterThanOrEqual(
      cumulativeMarketplaceSales,
    );
    expect(marketplaceCapital.firstSaleBonusUsed).toBe(true);
    const tierFourRequirements = await gamePage.page.evaluate(() => {
      const state = (window as any).__GAME_STORE__.getState().gameState;
      return {
        path: state.scout.careerPath,
        independentTier: state.scout.independentTier,
        reputation: state.scout.reputation,
        reports: state.scout.reportsSubmitted,
        balance: state.finances.balance,
        retainers: state.finances.retainerContracts.filter(
          (contract: any) => contract.status === "active",
        ).length,
        employees: state.finances.employees.length,
      };
    });
    expect(tierFourRequirements).toMatchObject({
      path: "independent",
      independentTier: 3,
      reputation: expect.any(Number),
      retainers: 3,
      employees: 1,
    });
    expect(tierFourRequirements.reports).toBeGreaterThanOrEqual(60);
    expect(tierFourRequirements.reputation).toBeGreaterThanOrEqual(60);
    expect(tierFourRequirements.balance).toBeGreaterThanOrEqual(15_000);
    expect((await advanceCanonicalEmptyWeek(gamePage.page)).after.tier).toBe(4);

    const leadership = await gamePage.page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      const state = store.getState().gameState;
      const npcIds = Object.keys(state.npcScouts);
      const playerId = Object.keys(state.players)[0];
      store.getState().delegateScouting(npcIds[0], playerId);
      return {
        npcIds,
        playerId,
        assigned: npcIds.every((id) => Boolean(state.npcScouts[id].territoryId)),
        delegationCount: Object.keys(store.getState().gameState.npcDelegations).length,
      };
    });
    expect(leadership.npcIds).toHaveLength(2);
    expect(leadership.assigned).toBe(true);
    expect(leadership.delegationCount).toBe(1);

    await gamePage.page.evaluate(async () => {
      const store = (window as any).__GAME_STORE__;
      await store.getState().saveToSlot(5, "Organic leadership checkpoint");
      await store.getState().loadFromSlot(5);
    });
    expect(
      Object.keys(
        (await gamePage.getGameStateValue("npcScouts")) as Record<string, unknown>,
      ),
    ).toEqual(leadership.npcIds);

    // Empty canonical weeks are legitimate rest weeks and take the career to a
    // voluntary-retirement boundary without injecting calendar state.
    for (let safety = 0; safety < 50; safety++) {
      if ((await gamePage.getGameStateValue("currentSeason")) as number >= 2) break;
      await advanceCanonicalEmptyWeek(gamePage.page);
    }
    expect(await gamePage.getGameStateValue("currentSeason")).toBeGreaterThanOrEqual(2);

    const legacy = await gamePage.page.evaluate(() => {
      const store = (window as any).__GAME_STORE__;
      const profile = store.getState().retireLegacyCareer();
      return {
        completedCareers: profile?.completedCareers.length ?? 0,
        perkIds: profile?.legacyPerks.map((perk: any) => perk.id) ?? [],
        retired: store.getState().gameState.completedScenarioIds.includes(
          "career_retired_voluntarily",
        ),
      };
    });
    expect(legacy.retired).toBe(true);
    expect(legacy.completedCareers).toBeGreaterThanOrEqual(1);
    expect(legacy.perkIds).toEqual(
      expect.arrayContaining([
        "starting_network",
        "reputation_head_start",
        "financial_cushion",
      ]),
    );

    const newGamePlus = await gamePage.page.evaluate(async () => {
      const store = (window as any).__GAME_STORE__;
      await store.getState().startNewGamePlus(
        {
          scoutFirstName: "Legacy",
          scoutLastName: "Heir",
          scoutAge: 25,
          specialization: "youth",
          difficulty: "normal",
          worldSeed: "organic-browser-new-game-plus",
          startingCountry: "england",
          selectedCountries: ["england"],
          skillAllocations: {
            technicalEye: 2,
            physicalAssessment: 1,
            psychologicalRead: 1,
            tacticalUnderstanding: 1,
            dataLiteracy: 1,
            playerJudgment: 1,
            potentialAssessment: 1,
          },
        },
        ["starting_network", "reputation_head_start", "financial_cushion"],
      );
      const state = store.getState().gameState;
      return {
        seed: state.seed,
        reputation: state.scout.reputation,
        pathChosen: state.scout.careerPathChosen,
        contactCount: Object.keys(state.contacts).length,
        hasBudgetBonus: state.finances.transactions.some(
          (transaction: any) => transaction.description === "Legacy career starting budget bonus",
        ),
        welcome: state.inbox.some((message: any) => message.id === "ng-plus-welcome"),
      };
    });
    expect(newGamePlus).toMatchObject({
      seed: "organic-browser-new-game-plus",
      reputation: 20,
      pathChosen: false,
      hasBudgetBonus: true,
      welcome: true,
    });
    expect(newGamePlus.contactCount).toBeGreaterThanOrEqual(2);

    await gamePage.page.evaluate(async () => {
      const store = (window as any).__GAME_STORE__;
      await store.getState().deleteSlot(4);
      await store.getState().deleteSlot(5);
    });
    gamePage.expectNoConsoleErrors();
  });
});
