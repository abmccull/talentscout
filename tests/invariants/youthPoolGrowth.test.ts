import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

vi.mock("@/lib/db", () => ({
  AUTOSAVE_SLOT: 0,
  migrateSaveState: (state: unknown) => state,
  db: {
    mods: { toArray: async () => [] },
    leaderboard: { put: async () => undefined, clear: async () => undefined },
  },
}));

describe("unsigned-youth population integrity", () => {
  it("advances the existing population with only the bounded regional registrations due on each date", async () => {
    const { useGameStore } = await import("@/stores/gameStore");
    const { getSeasonLength } = await import("@/engine/core/gameDate");
    const { regionalIntakeForNextWeek } = await import("@/engine/youth/regionalIntake");
    await useGameStore.getState().startNewGame({
      scoutFirstName: "Pool",
      scoutLastName: "Invariant",
      scoutAge: 24,
      specialization: "youth",
      difficulty: "normal",
      worldSeed: "weekly-hot-path-diagnostic",
      selectedCountries: ["england"],
      startingCountry: "england",
      nationality: "English",
      skillAllocations: {
        technicalEye: 2,
        psychologicalRead: 2,
        playerJudgment: 2,
        potentialAssessment: 2,
      },
      originId: "academy-apprentice",
      flawId: "fragile-network",
      doctrineIds: ["evidence-first"],
    });
    const initial = useGameStore.getState().gameState!;
    const initialYouthIds = new Set(Object.keys(initial.unsignedYouth));
    const length = getSeasonLength(initial.fixtures, initial.currentSeason);
    const calendar = Array.from({ length: 8 }, (_, i) =>
      regionalIntakeForNextWeek({ ...initial, currentWeek: i + 1 }, length));
    const expectedEntrants = calendar.flat().map(y => y.id).sort();
    expect(expectedEntrants.length).toBeGreaterThan(0);
    for (const batch of calendar) {
      const countries = new Set(batch.map(y => y.country));
      for (const country of countries) {
        expect(batch.filter(y => y.country === country).length).toBeLessThanOrEqual(country === "england" ? 12 : 5);
      }
    }

    await useGameStore.getState().batchAdvance(8);

    const after = useGameStore.getState().gameState!;
    expect(after.currentSeason).toBe(initial.currentSeason);
    expect(after.currentWeek).toBe(9);
    expect([...initialYouthIds].every(id => after.unsignedYouth[id])).toBe(true);
    const arrivals = Object.values(after.unsignedYouth).filter(y => !initialYouthIds.has(y.id));
    expect(arrivals.map(y => y.id).sort()).toEqual(expectedEntrants);
    expect(arrivals.every(y => y.id === y.player.id && after.subRegions[y.regionId])).toBe(true);
  }, 90_000);

  it("removes an aged-out prospect at rollover while preserving scout-linked history", async () => {
    const { useGameStore } = await import("@/stores/gameStore");
    const { createWeekSchedule } = await import("@/engine/core/calendar");
    const { getSeasonLength } = await import("@/engine/core/gameDate");
    await useGameStore.getState().startNewGame({
      scoutFirstName: "Archive",
      scoutLastName: "Invariant",
      scoutAge: 24,
      specialization: "youth",
      difficulty: "normal",
      worldSeed: "linked-youth-exit",
      selectedCountries: ["england"],
      startingCountry: "england",
      nationality: "English",
      skillAllocations: {
        technicalEye: 2,
        psychologicalRead: 2,
        playerJudgment: 2,
        potentialAssessment: 2,
      },
      originId: "academy-apprentice",
      flawId: "fragile-network",
      doctrineIds: ["evidence-first"],
    });
    const initial = useGameStore.getState().gameState!;
    const [youthId, youth] = Object.entries(initial.unsignedYouth)[0];
    const reportId = "report-linked-aged-out-youth";
    const finalWeek = getSeasonLength(initial.fixtures, initial.currentSeason);
    useGameStore.setState({
      gameState: {
        ...initial,
        currentWeek: finalWeek,
        scout: { ...initial.scout, fatigue: 0 },
        schedule: createWeekSchedule(finalWeek, initial.currentSeason),
        unsignedYouth: {
          ...initial.unsignedYouth,
          [youthId]: {
            ...youth,
            player: { ...youth.player, age: 18 },
            generatedSeason: initial.currentSeason,
            placed: false,
            retired: false,
          },
        },
        reports: {
          ...initial.reports,
          [reportId]: {
            id: reportId,
            playerId: youth.player.id,
            scoutId: initial.scout.id,
            submittedWeek: finalWeek,
            submittedSeason: initial.currentSeason,
            attributeAssessments: [],
            strengths: ["Worth remembering"],
            weaknesses: ["Pathway closed"],
            conviction: "note",
            summary: "A linked historical assessment.",
            estimatedValue: 0,
            qualityScore: 10,
          },
        },
      },
    });

    await useGameStore.getState().batchAdvance(1);

    const after = useGameStore.getState().gameState!;
    expect(after.currentSeason).toBe(initial.currentSeason + 1);
    expect(after.unsignedYouth[youthId]).toBeUndefined();
    expect(after.players[youth.player.id]).toBeUndefined();
    expect(after.retiredPlayers[youth.player.id]).toMatchObject({
      id: youth.player.id,
      firstName: youth.player.firstName,
      lastName: youth.player.lastName,
    });
    expect(after.retiredPlayerIds).toContain(youth.player.id);
    expect(after.reports[reportId].playerId).toBe(youth.player.id);
    expect(after.playerMovementHistory).toContainEqual(expect.objectContaining({
      playerId: youth.player.id,
      type: "footballExit",
    }));
  }, 45_000);

  it("removes an accepted placement from the opportunity pool after its signing commits", async () => {
    const { useGameStore } = await import("@/stores/gameStore");
    await useGameStore.getState().startNewGame({
      scoutFirstName: "Placement",
      scoutLastName: "Invariant",
      scoutAge: 24,
      specialization: "youth",
      difficulty: "normal",
      worldSeed: "accepted-placement-cleanup",
      selectedCountries: ["england"],
      startingCountry: "england",
      nationality: "English",
      skillAllocations: {
        technicalEye: 2,
        psychologicalRead: 2,
        playerJudgment: 2,
        potentialAssessment: 2,
      },
      originId: "academy-apprentice",
      flawId: "fragile-network",
      doctrineIds: ["evidence-first"],
    });
    const initial = useGameStore.getState().gameState!;
    const initialReputation = initial.scout.reputation;
    const [youthId, youth] = Object.entries(initial.unsignedYouth).find(([, prospect]) => prospect.country.toLowerCase() === "england")!;
    const { getEligibleClubsForPlacement } = await import("@/engine/youth/placement");
    const [targetClub, otherClub] = getEligibleClubsForPlacement(youth, Object.values(initial.clubs), initial.scout, initial.leagues);
    const reportId = "report-accepted-placement";
    const caseId = "case-accepted-placement";
    const placementId = "placement-accepted-placement";
    const deliveryId = "delivery-accepted-placement";
    useGameStore.setState({
      gameState: {
        ...initial,
        scout: { ...initial.scout, fatigue: 0 },
        reports: {
          ...initial.reports,
          [reportId]: {
            id: reportId,
            caseId,
            playerId: youth.player.id,
            scoutId: initial.scout.id,
            submittedWeek: initial.currentWeek,
            submittedSeason: initial.currentSeason,
            attributeAssessments: [],
            strengths: ["Outstanding upside"],
            weaknesses: ["Needs a pathway"],
            conviction: "tablePound",
            summary: "A decisive placement recommendation.",
            estimatedValue: 0,
            qualityScore: 100,
          },
        },
        scoutingCases: {
          ...initial.scoutingCases,
          [caseId]: {
            id: caseId,
            playerId: youth.player.id,
            scoutId: initial.scout.id,
            openedWeek: initial.currentWeek,
            openedSeason: initial.currentSeason,
            lastUpdatedWeek: initial.currentWeek,
            lastUpdatedSeason: initial.currentSeason,
            status: "delivered",
            activeReportId: reportId,
            reportIds: [reportId],
            listingIds: [],
            deliveryIds: [deliveryId],
            decisionIds: [],
            placementReportIds: [placementId],
          },
        },
        reportDeliveries: {
          ...initial.reportDeliveries,
          [deliveryId]: {
            id: deliveryId,
            caseId,
            reportId,
            clubId: targetClub.id,
            channel: "directPlacement",
            status: "awaitingDecision",
            deliveredWeek: initial.currentWeek,
            deliveredSeason: initial.currentSeason,
            placementReportId: placementId,
          },
        },
        placementReports: {
          ...initial.placementReports,
          [placementId]: {
            id: placementId,
            reportId,
            caseId,
            deliveryId,
            unsignedYouthId: youthId,
            targetClubId: targetClub.id,
            scoutId: initial.scout.id,
            conviction: "tablePound",
            clubResponse: "pending",
            qualityScore: 100,
            week: initial.currentWeek,
            season: initial.currentSeason,
            responseDueWeek: initial.currentWeek,
            responseDueSeason: initial.currentSeason,
          },
        },
      },
    });

    // Two genuine recipients can act on the same authored general report.
    const seeded = useGameStore.getState().gameState!;
    const otherId = "second-academy-pitch";
    const { recordDirectPlacementDelivery } = await import("@/engine/reports/scoutingCases");
    const competitor = recordDirectPlacementDelivery({
      scoutingCases: seeded.scoutingCases, reportDeliveries: seeded.reportDeliveries,
      report: seeded.reports[reportId], seasonLength: 46,
      placementReport: { ...seeded.placementReports[placementId], id: otherId, targetClubId: otherClub.id, deliveryId: undefined },
    });
    useGameStore.setState({ gameState: { ...seeded, scoutingCases: competitor.scoutingCases,
      reportDeliveries: competitor.reportDeliveries, placementReports: { ...seeded.placementReports, [otherId]: competitor.placementReport } } });
    await useGameStore.getState().batchAdvance(1);

    const offered = useGameStore.getState().gameState!;
    expect(offered.placementReports[placementId].offer?.status).toBe("open");
    expect(offered.placementReports[otherId].offer?.status).toBe("open");
    expect(offered.unsignedYouth[youthId]).toBeDefined();
    expect(offered.alumniRecords.filter(row => row.playerId === youth.player.id)).toHaveLength(0);
    const { advisePlacement } = await import("@/engine/youth/placementOffers");
    useGameStore.setState({ gameState: advisePlacement(offered, youthId, { kind: "recommend", offerId: placementId }) });
    await useGameStore.getState().batchAdvance(1);
    const after = useGameStore.getState().gameState!;
    expect(after.placementReports[placementId].clubResponse).toBe("accepted");
    expect(after.reports[reportId].clubResponse).toBe("signed");
    expect(after.placementReports[otherId]).toMatchObject({ clubResponse: "closed", offer: { status: "withdrawn" } });
    expect(after.reportDeliveries[competitor.delivery.id].status).toBe("resolved");
    expect(after.reportDeliveries[competitor.delivery.id].decisionId).toBeUndefined();
    expect(Object.values(after.clubDecisions).filter(decision => decision.placementReportId === otherId)).toHaveLength(0);
    const signed = after.playerMovementHistory.find(move => move.playerId === youth.player.id && move.type === "youthSigning")!;
    const agreement = after.finances?.agencyPlacementAgreements?.find(item => item.movementId === signed.id);
    const guarantee = offered.placementReports[placementId].offer?.agencyTerms?.quotes.find(quote => quote.choice === "guaranteed");
    expect(agreement).toMatchObject({ quoteId: guarantee!.id, playerId: youth.player.id, clubId: targetClub.id });
    const registrationFee = guarantee!.clauses.find(clause => clause.kind === "registration")!.amount;
    const payment = agreement!.clauses.find(clause => clause.kind === "registration")!.payments!;
    expect(payment).toHaveLength(1);
    expect(after.finances!.transactions.filter(tx => tx.referenceId === payment[0].referenceId))
      .toEqual([expect.objectContaining({ amount: registrationFee, counterpartyId: targetClub.id })]);
    expect(after.finances!.agencyPlacementAgreements?.some(item => item.sourceId === otherId)).toBe(false);
    expect(after.finances!.transactions.some(tx => tx.referenceId?.startsWith(`youth-placement:${signed.id}:`))).toBe(false);
    expect(after.unsignedYouth[youthId]).toBeUndefined();
    expect(after.players[youth.player.id]).toMatchObject({
      id: youth.player.id,
      clubId: targetClub.id,
      contractClubId: targetClub.id,
    });
    expect(after.playerMovementHistory).toContainEqual(expect.objectContaining({
      playerId: youth.player.id,
      type: "youthSigning",
      toClubId: targetClub.id,
    }));
    expect(after.alumniRecords).toContainEqual(expect.objectContaining({
      playerId: youth.player.id,
      placementReportId: placementId,
    }));
    expect(after.scout.reputation).toBeGreaterThanOrEqual(initialReputation + 5);
    expect(after.playerMovementHistory.filter(move => move.playerId === youth.player.id && move.type === "youthSigning")).toHaveLength(1);
    expect(after.alumniRecords.filter(row => row.playerId === youth.player.id)).toHaveLength(1);
    expect(after.inbox).toContainEqual(expect.objectContaining({
      id: `placement-accepted-${placementId}`,
      body: expect.stringContaining("increased by 5.0 reputation"),
    }));
  }, 45_000);
});
