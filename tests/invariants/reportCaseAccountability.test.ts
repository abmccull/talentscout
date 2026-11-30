import { describe, expect, it } from "vitest";

import type { GameState, Observation, Scout, ScoutReport } from "@/engine/core/types";
import {
  calculatePerformanceReview,
  updateReputation,
} from "@/engine/career/progression";
import {
  applyPulseConsequences,
  generatePerformancePulse,
} from "@/engine/career/performancePulse";
import { hasSuccessfulSigningResponseThisWeek } from "@/engine/core/gameLoop";
import { generateSeasonAwardsData } from "@/engine/core/seasonAwards";
import { EVENT_TEMPLATES } from "@/engine/events/eventTemplates";
import { checkPlacementFeeEligibility } from "@/engine/finance/placementFees";
import { getRemainingTablePounds } from "@/engine/reports/conviction";
import {
  attachReportEvidence,
  calculateReportAccountabilityMetrics,
  getFreshReportObservationIds,
  groupReportRevisionsByCase,
  selectMatureReportCasesForValidation,
  selectLatestReportsByCase,
  selectLatestReportsByCaseOpenedInRange,
} from "@/engine/reports/reportAccountability";
import { validateMatureReportCasesAtSeasonEnd } from "@/stores/actions/weeklySeasonRollover";

function report(
  id: string,
  caseId: string,
  playerId: string,
  week: number,
  revision: number,
  qualityScore = 70,
): ScoutReport {
  return {
    id,
    caseId,
    playerId,
    scoutId: "scout-1",
    submittedWeek: week,
    submittedSeason: 1,
    revision,
    attributeAssessments: [],
    strengths: [],
    weaknesses: [],
    conviction: "recommend",
    summary: id,
    estimatedValue: 0,
    qualityScore,
  } as ScoutReport;
}

describe("report case accountability", () => {
  it("requires an independent watch to earn credit for filing a new revision of a case", () => {
    const original = report("report", "case", "player", 1, 1);
    function row(id: string, week: number, source: Partial<Observation>): Observation {
      return { id, playerId: original.playerId, scoutId: original.scoutId, week, season: 1, context: "liveMatch",
        notes: [], attributeReadings: [], flaggedMoments: [], ...source };
    }
    const first = row("booking-1", 1, { matchId: "match-1", sourceSessionId: "session-1" });
    const replay = row("booking-2", 2, { watchSourceId: "fixture:match-1", sourceSessionId: "session-2" });
    const next = row("booking-3", 3, { watchSourceId: "fixture:match-2" });
    const unrelated = row("other-player", 3, { watchSourceId: "fixture:match-3", playerId: "other" });
    const legacy = row("legacy", 3, {});
    const filed = attachReportEvidence(original, [first]);
    expect(filed.evidenceObservationIds).toEqual([first.id]);
    expect(filed.evidenceWatchSourceIds).toEqual(["fixture:match-1"]);
    expect(getFreshReportObservationIds([replay, next, unrelated, legacy], filed)).toEqual([next.id, legacy.id]);
    const older = { ...filed, evidenceWatchSourceIds: undefined };
    expect(getFreshReportObservationIds([first, replay], older)).toEqual([]);
    expect(getFreshReportObservationIds([first, replay], { ...older, evidenceObservationIds: undefined })).toEqual([]);
    expect(getFreshReportObservationIds([first, replay])).toEqual([first.id]);
    expect(getFreshReportObservationIds([first, { ...first, id: "other-subject", playerId: "other" }])).toEqual([first.id, "other-subject"]);
    const revised = attachReportEvidence({ ...original, id: "revised" }, [next, legacy], filed);
    expect(revised.evidenceWatchSourceIds).toEqual(["fixture:match-1", "fixture:match-2", `observation:${legacy.id}`]);
    expect(getFreshReportObservationIds([replay, next, legacy], revised)).toEqual([]);
  });

  it("keeps revisions in history while counting only newly opened cases", () => {
    const original = report("case-a-r1", "case-a", "player-a", 1, 1, 50);
    const revision = {
      ...report("case-a-r2", "case-a", "player-a", 7, 2, 99),
      supersedesReportId: original.id,
    };
    const newCase = report("case-b-r1", "case-b", "player-b", 6, 1, 72);
    const reports = [original, revision, newCase];

    expect(selectLatestReportsByCase(reports).map((item) => item.id).sort()).toEqual([
      revision.id,
      newCase.id,
    ].sort());
    expect(selectLatestReportsByCaseOpenedInRange(
      reports,
      { submittedWeek: 5, submittedSeason: 1 },
      { submittedWeek: 8, submittedSeason: 1 },
    ).map((item) => item.id)).toEqual([newCase.id]);

    const grouped = groupReportRevisionsByCase(reports);
    expect(grouped.find((item) => item.caseKey === "case-a")).toMatchObject({
      latestReport: { id: revision.id },
      wasPreviouslyValidated: false,
    });
    expect(grouped.find((item) => item.caseKey === "case-a")?.revisions).toHaveLength(2);
  });

  it("does not let an old-case revision inflate a monthly performance pulse", () => {
    const scout = {
      id: "scout-1",
      fatigue: 20,
      reputation: 50,
      accuracyHistory: [],
      performancePulses: [],
    } as unknown as Scout;
    const original = report("old-r1", "old-case", "player-a", 1, 1, 45);
    const revision = report("old-r2", "old-case", "player-a", 7, 2, 99);
    const newCase = report("new-r1", "new-case", "player-b", 6, 1, 72);
    const state = {
      currentWeek: 8,
      currentSeason: 1,
      reports: {
        [original.id]: original,
        [revision.id]: revision,
        [newCase.id]: newCase,
      },
      discoveryRecords: [],
    } as unknown as GameState;

    const pulse = generatePerformancePulse(state, scout);

    expect(pulse.reportsSubmitted).toBe(1);
    expect(pulse.reportQualityAvg).toBe(72);
  });

  it("treats scheduled professional study as neutral work rather than inactivity", () => {
    const scout = {
      id: "scout-learning",
      fatigue: 20,
      reputation: 31.564,
      accuracyHistory: [],
      performancePulses: [],
    } as unknown as Scout;
    const state = {
      currentWeek: 4,
      currentSeason: 1,
      reports: {},
      discoveryRecords: [],
      inbox: [],
      schedule: {
        activities: [{ type: "study" }],
      },
      finances: {
        activeEnrollment: {
          courseId: "fa_level_1",
          startWeek: 1,
          startSeason: 1,
          completionWeek: 5,
          completionSeason: 1,
        },
      },
    } as unknown as GameState;

    const pulse = generatePerformancePulse(state, scout);
    const applied = applyPulseConsequences(scout, pulse, 4, 1);

    expect(pulse).toMatchObject({
      reportsSubmitted: 0,
      professionalDevelopment: true,
      grade: "C",
    });
    expect(applied.scout.reputation).toBe(31.564);
    expect(applied.messages[0]?.body).toContain("Professional development: active");
  });

  it("uses the active revision for transfer rewards and narrative volume gates", () => {
    const original = {
      ...report("fee-r1", "fee-case", "player-a", 1, 1),
      conviction: "tablePound" as const,
    };
    const revision = {
      ...report("fee-r2", "fee-case", "player-a", 2, 2),
      conviction: "recommend" as const,
    };
    const reports = {
      [original.id]: original,
      [revision.id]: revision,
    };

    const transfer = {
      playerId: "player-a",
      fromClubId: "club-b",
      toClubId: "club-a",
      fee: 1_000_000,
      week: 3,
      season: 1,
    };
    const eligibility = checkPlacementFeeEligibility({
      currentWeek: 3,
      currentSeason: 1,
      reports,
      reportDeliveries: {
        delivery: {
          id: "delivery",
          caseId: "fee-case",
          reportId: revision.id,
          clubId: "club-a",
          channel: "marketplaceSale",
          status: "delivered",
          deliveredWeek: 2,
          deliveredSeason: 1,
        },
      },
      playerMovementHistory: [{
        id: "movement",
        playerId: "player-a",
        type: "permanentTransfer",
        fromClubId: "club-b",
        toClubId: "club-a",
        fee: transfer.fee,
        week: transfer.week,
        season: transfer.season,
      }],
    }, transfer, "scout-1");

    expect(eligibility?.report.id).toBe(revision.id);

    const lateBlooming = EVENT_TEMPLATES.find(
      (template) => template.type === "lateBloomingSurprise",
    );
    const fiveRevisions = Object.fromEntries(
      Array.from({ length: 5 }, (_, index) => {
        const item = report(
          `same-case-r${index + 1}`,
          "same-case",
          "player-a",
          index + 1,
          index + 1,
        );
        return [item.id, item];
      }),
    );
    expect(lateBlooming?.prerequisites({ reports: fiveRevisions } as GameState)).toBe(false);
  });

  it("consumes one table-pound allowance per case and never restores it by revision", () => {
    const firstStake = {
      ...report("stake-r1", "stake-case", "player-a", 3, 1),
      conviction: "tablePound" as const,
    };
    const repeatedStake = {
      ...report("stake-r2", "stake-case", "player-a", 4, 2),
      conviction: "tablePound" as const,
    };
    const loweredRevision = {
      ...report("stake-r3", "stake-case", "player-a", 5, 3),
      conviction: "recommend" as const,
    };

    expect(getRemainingTablePounds({
      reports: [firstStake, repeatedStake, loweredRevision],
      scoutId: "scout-1",
      season: 1,
      careerTier: 1,
    })).toBe(0);
  });

  it("attributes season volume to cases opened that season, not old-case revisions", () => {
    const oldCase = report("old-season-r1", "old-season-case", "player-a", 20, 1, 40);
    const oldCaseRevision = {
      ...report("old-season-r2", "old-season-case", "player-a", 2, 2, 99),
      submittedSeason: 2,
    };
    const newCase = {
      ...report("new-season-r1", "new-season-case", "player-b", 3, 1, 72),
      submittedSeason: 2,
    };
    const scout = {
      id: "scout-1",
      careerTier: 1,
      reputation: 50,
      fatigue: 25,
      salary: 0,
      countryReputations: { england: 10 },
    } as unknown as Scout;

    const review = calculatePerformanceReview(
      scout,
      [oldCase, oldCaseRevision, newCase],
      2,
    );
    expect(review.reportsSubmitted).toBe(1);
    expect(review.averageQuality).toBe(72);

    const awards = generateSeasonAwardsData({
      reports: {
        [oldCase.id]: oldCase,
        [oldCaseRevision.id]: oldCaseRevision,
        [newCase.id]: newCase,
      },
      observations: {},
      discoveryRecords: [],
      performanceReviews: [],
      scout,
      clubs: {},
      players: {},
      fixtures: {},
      unsignedYouth: {},
      subRegions: {},
      placementReports: {},
      alumniRecords: [],
      scoutingCases: {},
    } as unknown as GameState, 2);
    expect(awards.stats.reportsSubmitted).toBe(1);
    expect(awards.stats.avgReportQuality).toBe(72);
  });

  it("requires a same-week authoritative movement before signing reputation can pay", () => {
    const signedReport = report("signed-report", "signed-case", "player-1", 5, 1);
    const response = {
      reportId: "signed-report",
      response: "signed" as const,
      feedback: "Approved",
      reputationDelta: 2,
      week: 6,
      season: 1,
    };
    const base = {
      clubResponses: [response],
      reports: { [signedReport.id]: signedReport },
      playerMovementHistory: [],
    };
    expect(hasSuccessfulSigningResponseThisWeek({
      ...base,
      currentWeek: 6,
      currentSeason: 1,
    })).toBe(false);

    const withRegisteredMovement = {
      ...base,
      playerMovementHistory: [{
        id: "movement-1",
        playerId: "player-1",
        type: "permanentTransfer" as const,
        fromClubId: "club-a",
        toClubId: "club-b",
        fee: 1_000_000,
        week: 6,
        season: 1,
      }],
    };
    expect(hasSuccessfulSigningResponseThisWeek({
      ...withRegisteredMovement,
      currentWeek: 6,
      currentSeason: 1,
    })).toBe(true);
    expect(hasSuccessfulSigningResponseThisWeek({
      ...withRegisteredMovement,
      currentWeek: 7,
      currentSeason: 1,
    })).toBe(false);
  });

  it("makes mature no-deal cases eligible for exact-once validation", () => {
    const noDeal = {
      ...report("no-deal", "no-deal-case", "player-no-deal", 4, 1, 80),
      attributeAssessments: [{
        attribute: "pace" as const,
        estimatedValue: 15,
        confidenceRange: [14, 16] as [number, number],
        domain: "physical" as const,
      }],
      validationSnapshot: { pace: 15 },
    };
    const recent = {
      ...noDeal,
      id: "recent",
      caseId: "recent-case",
      submittedSeason: 2,
    };
    const legacyWithoutEvidence = report(
      "legacy-empty",
      "legacy-empty-case",
      "player-no-deal",
      5,
      1,
    );

    expect(selectMatureReportCasesForValidation(
      [noDeal, recent, legacyWithoutEvidence],
      3,
      "scout-1",
    ).map((item) => item.caseKey)).toEqual(["no-deal-case"]);

    const player = {
      id: "player-no-deal",
      firstName: "No",
      lastName: "Deal",
      currentAbility: 100,
      attributes: { pace: 15 },
    };
    const state = {
      currentWeek: 1,
      currentSeason: 4,
      scout: {
        id: "scout-1",
        reputation: 50,
        accuracyHistory: [],
      },
      reports: { [noDeal.id]: noDeal },
      players: { [player.id]: player },
      retiredPlayers: {},
      unsignedYouth: {},
      alumniRecords: [],
      transferRecords: [],
    } as unknown as GameState;

    const validated = validateMatureReportCasesAtSeasonEnd(state, 3);
    expect(validated.state.reports[noDeal.id]).toMatchObject({
      attributeAccuracyRating: 100,
      accuracyReputationDelta: 3,
    });
    expect(validated.state.reports[noDeal.id].postTransferRating).toBeUndefined();
    expect(validated.state.scout.reputation).toBe(53);
    expect(validated.state.scout.accuracyHistory?.[0]).toMatchObject({ predictedCA: 150, actualCA: 150 });
    expect(validated.messages).toHaveLength(1);
    expect(validated.messages[0].body).toContain("career outcome is still pending");
    expect(calculateReportAccountabilityMetrics(Object.values(validated.state.reports), state.scout.id))
      .toMatchObject({ validatedCases: 1, averageAccuracy: 100, averageDecisionValue: undefined });

    const replay = validateMatureReportCasesAtSeasonEnd(validated.state, 3);
    expect(replay.state.scout.reputation).toBe(53);
    expect(replay.messages).toEqual([]);
  });

  it("validates a filing snapshot without a senior career, then adds a later competitive outcome exactly once", () => {
    const prospect = {
      id: "u-player", firstName: "Raul", lastName: "Ortiz", clubId: "", currentAbility: 80,
      marketValue: 50_000, attributes: { pace: 17 }, seasonRatings: [],
    };
    const filed: ScoutReport = {
      ...report("unsigned", "case-u", prospect.id, 2, 1),
      currentAbilityAtSubmission: 67, perceivedCAStars: 2, validationSnapshot: { pace: 12 },
      attributeAssessments: [{ attribute: "pace", domain: "physical", estimatedValue: 12, confidenceRange: [11, 13] }],
    };
    const state = {
      currentSeason: 4, currentWeek: 1, scout: { id: filed.scoutId, reputation: 50, accuracyHistory: [] },
      players: {}, retiredPlayers: {}, unsignedYouth: { "u-origin": { player: prospect } },
      transferRecords: [], alumniRecords: [], reports: { unsigned: filed },
      clubs: { academy: { reputation: 52, leagueId: "second" } }, leagues: { second: { tier: 2 } },
    } as unknown as GameState;
    expect(validateMatureReportCasesAtSeasonEnd(state, 2).state).toBe(state);
    const reviewed = validateMatureReportCasesAtSeasonEnd(state, 3);
    expect(reviewed.state.reports.unsigned).toMatchObject({ attributeAccuracyRating: 100, accuracyReputationDelta: 3 });
    expect(reviewed.state.reports.unsigned.postTransferRating).toBeUndefined();
    expect(reviewed.state.scout.accuracyHistory).toEqual([{ week: 1, season: 4, predictedCA: 67, actualCA: 67 }]);
    expect(reviewed.messages).toHaveLength(1);
    expect(validateMatureReportCasesAtSeasonEnd(reviewed.state, 3)).toEqual({ state: reviewed.state, messages: [] });

    const pruned = validateMatureReportCasesAtSeasonEnd({ ...state, unsignedYouth: {} }, 3);
    expect(pruned.state.reports.unsigned.attributeAccuracyRating).toBe(100);
    expect(pruned.state.reports.unsigned.postTransferRating).toBeUndefined();

    const playing = {
      ...reviewed.state,
      currentSeason: 7, unsignedYouth: {},
      players: { [prospect.id]: { ...prospect, clubId: "academy",
        seasonRatings: [{ season: 5, appearances: 18, avgRating: 7.5, assists: 1, goals: 6, cleanSheets: 0 }] } },
      alumniRecords: [{ playerId: prospect.id, originatingReportId: filed.id, caseId: filed.caseId,
        placedSeason: 4, placedWeek: 3, placedClubId: "academy" }],
    } as unknown as GameState;
    expect(validateMatureReportCasesAtSeasonEnd(playing, 5).state.reports.unsigned.postTransferRating).toBeUndefined();
    const mature = validateMatureReportCasesAtSeasonEnd(playing, 6);
    expect(mature.state.reports.unsigned.postTransferRating).toBeTypeOf("number");
    expect(mature.state.reports.unsigned.accuracyReputationDelta).toBe(3);
    expect(mature.state.scout.reputation).toBe(53);
    expect(mature.state.scout.accuracyHistory).toEqual(reviewed.state.scout.accuracyHistory);
    expect(mature.messages).toEqual([]);
    expect(validateMatureReportCasesAtSeasonEnd(mature.state, 6).state).toBe(mature.state);
  });

  it("keeps an exact attribute read separate from a failed table-pound at the destination club", () => {
    const judgment: ScoutReport = {
      ...report("signed", "case-signed", "player-signed", 4, 1),
      conviction: "tablePound",
      attributeAssessments: [{ attribute: "pace", estimatedValue: 12, confidenceRange: [11, 13], domain: "physical" }],
      validationSnapshot: { pace: 12 },
      marketValueAtSubmission: 500_000,
      leagueTierAtSubmission: 2,
    };
    const subject = {
      id: judgment.playerId, firstName: "Alex", lastName: "Vale", clubId: "destination",
      currentAbility: 50, marketValue: 100_000, attributes: { pace: 16 },
    };
    const state = {
      currentWeek: 1, currentSeason: 5, reports: { signed: judgment },
      scout: { id: judgment.scoutId, reputation: 50, accuracyHistory: [] },
      clubs: { destination: { leagueId: "premier", reputation: 95 } }, leagues: { premier: { tier: 1 } },
      players: { [subject.id]: subject }, retiredPlayers: {}, unsignedYouth: {}, alumniRecords: [],
      transferRecords: [{
        reportId: judgment.id, playerId: subject.id, transferSeason: 2, transferWeek: 8, toClubId: "destination",
        seasonParticipation: [{ season: 3, appearances: 4, avgMatchRating: 5.8, minutesPlayed: 75,
          appearancesWithoutMinutes: 0, teamMatches: 38 }],
      }],
    } as unknown as GameState;
    const filingReview = validateMatureReportCasesAtSeasonEnd(state, 3);
    expect(filingReview.state.reports.signed.attributeAccuracyRating).toBe(100);
    expect(filingReview.state.reports.signed.postTransferRating).toBeUndefined();
    expect(filingReview.messages).toHaveLength(1);
    const secondReview = validateMatureReportCasesAtSeasonEnd(filingReview.state, 4);
    expect(secondReview.messages).toEqual([]);
    expect(secondReview.state.scout.accuracyHistory).toEqual(filingReview.state.scout.accuracyHistory);
    expect(secondReview.state.scout.reputation).toBe(filingReview.state.scout.reputation);
    expect(secondReview.state.reports.signed.accuracyReputationDelta).toBe(3);
    const reviewed = secondReview.state;
    const scored = reviewed.reports.signed;
    expect(scored.attributeAccuracyRating).toBe(100);
    expect(scored.postTransferRating).toBeLessThan(30);
    const metrics = calculateReportAccountabilityMetrics([scored], state.scout.id);
    expect(metrics.averageAccuracy).toBe(100);
    expect(metrics.averageCalibration).toBeLessThan(40);

    const thriving = validateMatureReportCasesAtSeasonEnd({
      ...state,
      players: { [subject.id]: { ...state.players[subject.id], currentAbility: 190, marketValue: 2_000_000 } },
      transferRecords: state.transferRecords.map((record) => ({
        ...record,
        seasonParticipation: record.seasonParticipation?.map((season) => ({
          ...season, appearances: 32, avgMatchRating: 8.2, minutesPlayed: 2_250,
        })),
      })),
    }, 4).state.reports.signed;
    expect(thriving.attributeAccuracyRating).toBe(100);
    expect(thriving.postTransferRating).toBeGreaterThan(85);
    expect(validateMatureReportCasesAtSeasonEnd(reviewed, 4).messages).toEqual([]);
  });

  it("reviews an older placement revision at its own horizon without a second case reward", () => {
    const original: ScoutReport = {
      ...report("placed", "youth-case", "prospect", 1, 1),
      attributeAssessments: [{ attribute: "passing", estimatedValue: 10, domain: "technical", confidenceRange: [9, 11] }],
      validationSnapshot: { passing: 10 },
      clubReputationAtSubmission: 15, currentAbilityAtSubmission: 67, perceivedCAStars: 2,
    };
    const revision = { ...original, id: "later", submittedWeek: 5, revision: 2 };
    const subject = { id: original.playerId, firstName: "Tariq", lastName: "Vale", currentAbility: 150,
      marketValue: 1_000_000, clubId: "senior", attributes: { passing: 18 },
      seasonRatings: [{ season: 3, avgRating: 7.1, appearances: 12, goals: 0, assists: 1, cleanSheets: 2 }] };
    const state = {
      currentSeason: 4, currentWeek: 1, scout: { id: original.scoutId, reputation: 50, accuracyHistory: [] },
      reports: { placed: original, later: revision }, players: { prospect: subject }, retiredPlayers: {}, unsignedYouth: {},
      clubs: { academy: { reputation: 95, leagueId: "first" }, senior: { reputation: 15, leagueId: "third" } },
      leagues: { first: { tier: 1 }, third: { tier: 3 } }, placementReports: {}, transferRecords: [],
      alumniRecords: [{ playerId: subject.id, caseId: original.caseId, originatingReportId: original.id,
        placedSeason: 2, placedWeek: 3, placedClubId: "academy", currentClubId: "senior" }],
    } as unknown as GameState;
    const first = validateMatureReportCasesAtSeasonEnd(state, 3);
    expect(first.state.reports.placed.postTransferRating).toBeUndefined();
    expect(first.state.reports.later.attributeAccuracyRating).toBe(100);
    expect(first.state.scout.accuracyHistory).toEqual([{ week: 1, season: 4, predictedCA: 67, actualCA: 67 }]);
    const second = validateMatureReportCasesAtSeasonEnd(first.state, 4);
    expect(second.state.reports.placed.attributeAccuracyRating).toBe(100);
    // The same player cleared the much lower filing standard for the unplaced revision.
    expect(second.state.reports.placed.postTransferRating).toBeLessThan(second.state.reports.later.postTransferRating!);
    expect(second.state.scout.reputation).toBe(first.state.scout.reputation);
    expect(second.state.scout.accuracyHistory).toEqual(first.state.scout.accuracyHistory);
    expect(second.messages).toEqual([]);
    expect(validateMatureReportCasesAtSeasonEnd(second.state, 4).state).toBe(second.state);

    const transferHistory: GameState = {
      ...state,
      alumniRecords: [],
      transferRecords: [{
        id: "deal", transferWeek: 3, transferSeason: 2, playerId: subject.id,
        reportId: original.id, scoutId: original.scoutId, fromClubId: "origin", toClubId: "academy",
        scoutConviction: original.conviction, fee: 100_000, caAtTransfer: 75,
        seasonsSinceTransfer: 1, accountabilityApplied: false,
        seasonParticipation: [{
          season: 3, seasonLength: 38, teamMatches: 38, appearances: 12, starts: 9,
          minutesPlayed: 780, appearancesWithoutMinutes: 0, avgMatchRating: 7.1,
          injuryIncidents: 0, recordedInjuryWeeks: 0, movementStatus: "atDestination", evidenceLevel: "sufficient",
        }],
      }],
    };
    const seniorAtThree = validateMatureReportCasesAtSeasonEnd(transferHistory, 3);
    expect(seniorAtThree.state.reports.placed.attributeAccuracyRating).toBe(100);
    expect(seniorAtThree.state.reports.placed.postTransferRating).toBeUndefined();
    const seniorAtFour = validateMatureReportCasesAtSeasonEnd(seniorAtThree.state, 4);
    expect(seniorAtFour.state.reports.placed.attributeAccuracyRating).toBe(100);
    expect(seniorAtFour.state.reports.placed.postTransferRating).toBeTypeOf("number");
    expect(seniorAtFour.state.scout.reputation).toBe(seniorAtThree.state.scout.reputation);
    expect(seniorAtFour.messages).toEqual([]);

    // A case-only alumni record resolves against the revision in force at pitch time.
    const legacy: GameState = {
      ...state,
      alumniRecords: state.alumniRecords.map((alumnus) => ({
        ...alumnus, originatingReportId: undefined, placementReportId: "pitch",
      })),
      placementReports: { pitch: {
        id: "pitch", caseId: original.caseId, week: 2, season: 1, unsignedYouthId: "youth",
        targetClubId: "academy", scoutId: original.scoutId, conviction: original.conviction, qualityScore: 70,
      } },
    };
    const legacyReview = validateMatureReportCasesAtSeasonEnd(legacy, 3);
    expect(legacyReview.state.reports.placed.postTransferRating).toBeUndefined();
    expect(legacyReview.state.reports.later.attributeAccuracyRating).toBe(100);
  });

  it("weights mature accuracy and calibrated conviction above craft volume", () => {
    const scout = {
      id: "scout-1",
      careerTier: 2,
      careerPath: "club",
      reputation: 50,
      fatigue: 20,
      salary: 1_000,
      countryReputations: { england: 10 },
    } as unknown as Scout;
    const currentCases = Array.from({ length: 10 }, (_, index) => ({
      ...report(`current-${index}`, `current-case-${index}`, `current-player-${index}`, index + 1, 1, 100),
      submittedSeason: 3,
      conviction: index === 0 ? "tablePound" as const : "recommend" as const,
      clubResponse: "signed" as const,
    }));
    const craftOnly = calculatePerformanceReview(scout, currentCases, 3);
    expect(craftOnly.outcome).toBe("retained");

    const matureCases = Array.from({ length: 5 }, (_, index) => ({
      ...report(`mature-${index}`, `mature-case-${index}`, `mature-player-${index}`, index + 1, 1, 75),
      conviction: "strongRecommend" as const,
      attributeAccuracyRating: 95,
      postTransferRating: 95,
    }));
    const accountable = calculatePerformanceReview(
      scout,
      [...currentCases, ...matureCases],
      3,
    );
    expect(accountable.outcome).toBe("promoted");

    const metrics = calculateReportAccountabilityMetrics(
      [
        { ...matureCases[0], attributeAccuracyRating: 90, postTransferRating: 35 },
        {
          ...matureCases[1],
          conviction: "recommend",
          attributeAccuracyRating: 70,
          postTransferRating: 45,
        },
      ],
      scout.id,
    );
    expect(metrics).toEqual({
      validatedCases: 2,
      averageAccuracy: 80,
      averageCalibration: 75,
      averageDecisionValue: 78.3,
    });
  });

  it("keeps opening credibility attainable but makes established craft secondary to truth", () => {
    const openingScout = {
      id: "scout-1",
      reputation: 10,
      reportsSubmitted: 0,
    } as unknown as Scout;

    let developingScout = openingScout;
    for (let index = 0; index < 5; index += 1) {
      developingScout = {
        ...updateReputation(developingScout, {
          type: "reportSubmitted",
          quality: 100,
        }),
        reportsSubmitted: developingScout.reportsSubmitted + 1,
      };
    }
    expect(developingScout.reputation).toBe(20);

    const established = updateReputation(developingScout, {
      type: "reportSubmitted",
      quality: 100,
    });
    expect(established.reputation).toBe(20.5);
    expect(updateReputation(established, {
      type: "reportValidated",
      accuracy: 100,
    }).reputation).toBe(23.5);
    expect(updateReputation(established, {
      type: "reportValidated",
      accuracy: 0,
    }).reputation).toBe(17.5);
  });
});
