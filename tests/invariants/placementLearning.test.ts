import { describe, expect, it } from "vitest";
import type { AlumniRecord, PlacementReport, Scout, ScoutReport, ScoutingEvidenceCard } from "@/engine/core/types";
import type { AcademyRecommendationReview } from "@/engine/youth/recommendationReviews";
import { forecastWatchSources, settleAlumniDebuts, settlePlacementReviewLearning } from "@/engine/scout/placementLearning";

const scout = { id: "me", skills: { playerJudgment: 5, potentialAssessment: 5 }, skillXp: {} } as Scout;
const report = {
  id: "file", scoutId: "me", caseId: "case", intendedClubId: "town", playerId: "keeper",
  submittedWeek: 1, submittedSeason: 1, seniorMinutesForecast: "sustainedMinutes",
  forecastWatchSourceIds: ["live-1", "live-2"], conviction: "note", evidenceObservationIds: ["a"],
} as ScoutReport;
const pitch = {
  id: "pitch", reportId: "file", caseId: "case", scoutId: "me", targetClubId: "town", clubResponse: "accepted",
} as PlacementReport;
const alumni: AlumniRecord = {
  id: "alumnus", playerId: "keeper", placedClubId: "town", currentClubId: "town",
  placedWeek: 3, placedSeason: 1, placementReportId: "pitch", originatingReportId: "file", caseId: "case",
  currentStatus: "academy", careerUpdates: [], careerSnapshots: [], seasonStats: [], milestones: [], becameContact: false,
};
function review(checkpoint: "oneSeason" | "twoSeasons") {
  return {
    id: checkpoint, checkpoint, status: "complete", playerId: "keeper", clubId: "town",
    reportId: "file", caseId: "case", placementReportId: "pitch", placementMovementId: "youthSigning",
    dueWeek: 3, dueSeason: checkpoint === "oneSeason" ? 2 : 3,
  } as AcademyRecommendationReview;
}
function stats(season: number, minutesPlayed?: number) {
  return {
    season, clubId: "town", appearances: 9, avgRating: 7.1, assists: 0, goals: 0,
    source: "canonicalCompetition" as const, minutesPlayed, postPlacementMinutes: minutesPlayed,
  };
}
function debut(original = alumni, filed = report, submitted = pitch, season = 1, week = 8) {
  const after: AlumniRecord = { ...original, milestones: [...original.milestones, {
    type: "firstTeamDebut", sourceId: `senior-match-${season}-${week}`, season, week, description: "Played in a senior fixture", notified: true,
  }] };
  return settleAlumniDebuts(scout, {
    currentSeason: season, currentWeek: week, alumniRecords: [original],
    reports: { file: filed }, placementReports: { pitch: submitted },
  }, [after]);
}

describe("professional growth from attributable placements", () => {
  it("freezes cited, supported marks from independent first-hand watches when a forecast is filed", () => {
    function card(id: string, sessionId: string, overrides: Partial<ScoutingEvidenceCard> = {}) {
      return {
        id, sessionId, sourceType: "liveObservation", playerId: "keeper",
        eyeTestMark: { playerId: "keeper", interpretation: "technicalExecution", supported: ["technicalExecution"] },
        ...overrides,
      } as ScoutingEvidenceCard;
    }
    const cards = [
      card("a", "session-1"), card("b", "session-1"), card("c", "session-2"),
      card("uncited", "session-3"), card("other", "session-4", { playerId: "other" }),
      card("withheld", "session-5"), card("auto", "session-6", { eyeTestMark: undefined }),
    ];
    const citedReport = { ...report, evidenceAssessment: { claims: [
      { support: "supported", classification: "technicalExecution", evidenceIds: ["a", "b", "c", "other", "auto"] },
      { support: "withheld", classification: "noConclusion", evidenceIds: ["withheld"] },
    ] } } as ScoutReport;
    expect(forecastWatchSources(citedReport, cards)).toEqual(["session:session-1", "session:session-2"]);
    expect(forecastWatchSources(citedReport, cards.filter((entry) => entry.id !== "c"))).toEqual(["session:session-1"]);
    const rewatches = ["a", "b", "c"].map((id, i) => card(id, `different-session-${i}`, { watchSourceId: "fixture:town-9" }));
    expect(forecastWatchSources(citedReport, rewatches)).toEqual(["fixture:town-9"]);
    expect(forecastWatchSources({ ...citedReport, seniorMinutesForecast: undefined }, cards)).toEqual([]);
  });

  it("credits a documented debut once and reserves forecasting XP for a pre-signing prediction", () => {
    expect(debut().scout.skillXp).toEqual({ playerJudgment: 2 });
    const forecast: ScoutReport = { ...report, seniorMinutesForecast: "debut" };
    const result = debut(alumni, forecast);
    expect(result.scout.skillXp).toEqual({ playerJudgment: 2, potentialAssessment: 3 });
    expect(result.scout.development?.lessons[0]).toMatchObject({ reportId: "file", playerId: "keeper", source: "outcome" });
    expect(result.records[0].learningCredits).toEqual({ debut: true, forecast: true });
    expect(debut(JSON.parse(JSON.stringify(result.records[0])), forecast).scout).toBe(scout);
    expect(debut(alumni, { ...forecast, forecastWatchSourceIds: ["same", "same"] }).scout.skillXp).toEqual({ playerJudgment: 2 });
    expect(debut(alumni, forecast, pitch, 3, 4).scout.skillXp).toEqual({ playerJudgment: 2 });
    // A general report can be sent to multiple clubs. A later loan does not undo the signed placement.
    const open = { ...forecast, intendedClubId: undefined };
    expect(debut({ ...alumni, currentClubId: "loan-club" }, open).scout.skillXp).toEqual({ playerJudgment: 2, potentialAssessment: 3 });
  });

  it("protects older saves and excludes someone else's report, postdated revisions and unrelated clubs", () => {
    expect(debut({ ...alumni, originatingReportId: undefined }).scout).toBe(scout);
    expect(debut(alumni, { ...report, scoutId: "staff" }).scout).toBe(scout);
    expect(debut(alumni, { ...report, submittedWeek: 4 }).scout).toBe(scout);
    expect(debut(alumni, report, { ...pitch, targetClubId: "other" }).scout).toBe(scout);
    expect(debut(alumni, report, { ...pitch, clubResponse: "trial" }).scout).toBe(scout);
    expect(debut(alumni, { ...report, intendedClubId: "other", seniorMinutesForecast: "debut" }).scout.skillXp)
      .toEqual({ playerJudgment: 2 });
  });

  it("rewards a lower-tier keeper with verified minutes and cannot reuse the signing-season spell or forecast", () => {
    const withMinutes = { ...alumni, seasonStats: [stats(1, 450), stats(2, 510)] };
    const first = settlePlacementReviewLearning(scout, withMinutes, report, pitch, review("oneSeason"), [report]);
    expect(first.scout.skillXp).toEqual({ playerJudgment: 3, potentialAssessment: 3 });
    expect(first.record.learningCredits).toEqual({ oneSeason: true, forecast: true });
    const resetHistory: Scout = { ...first.scout, development: { lessons: [] } };
    const replay = settlePlacementReviewLearning(resetHistory, JSON.parse(JSON.stringify(first.record)), report, pitch, review("oneSeason"), [report]);
    expect(replay.scout).toBe(resetHistory);
    const missingSecondSeason = { ...first.record, seasonStats: [stats(1, 850)] };
    expect(settlePlacementReviewLearning(first.scout, missingSecondSeason, report, pitch, review("twoSeasons"), []).scout).toBe(first.scout);
    const second = settlePlacementReviewLearning(first.scout, first.record, report, pitch, review("twoSeasons"), []);
    expect(second.scout.skillXp).toEqual({ playerJudgment: 6, potentialAssessment: 3 });
  });

  it("keeps nonparticipation, estimated appearances and subthreshold minutes ungraded", () => {
    for (const evidence of [stats(1), stats(1, 0), { ...stats(1, 449), goals: 35 },
      { ...stats(1, 1100), source: "legacyEstimate" as const }]) {
      const record = { ...alumni, seasonStats: [evidence] };
      expect(settlePlacementReviewLearning(scout, record, report, pitch, review("oneSeason"), []).scout).toBe(scout);
    }
    expect(settlePlacementReviewLearning(scout, { ...alumni, seasonStats: [stats(1, 1000)] }, report, pitch,
      { ...review("oneSeason"), placementMovementId: "" }, []).scout).toBe(scout);
  });

  it("recognizes a supported correction and cannot pay it twice through older revisions", () => {
    const changed: ScoutReport = { ...report, id: "rev-1", supersedesReportId: "file",
      conviction: "recommend", submittedWeek: 2, evidenceObservationIds: ["a", "b"] };
    const changedAgain: ScoutReport = { ...changed, id: "rev-2", supersedesReportId: "rev-1",
      conviction: "note", submittedWeek: 3, evidenceObservationIds: ["a", "b", "c"] };
    const chain = [report, changed, changedAgain];
    const one = { ...review("oneSeason"), opinionRevised: true, outcomeEvidence: { appearances: 1 },
      playerFacingDimensions: [{ key: "revisionQuality", status: "positive" }] } as AcademyRecommendationReview;
    const playedAfterSigning = { ...alumni, seasonStats: [stats(1, 15)] };
    const first = settlePlacementReviewLearning(scout, playedAfterSigning, report, pitch, one, chain);
    expect(first.scout.skillXp).toEqual({ playerJudgment: 2 });
    expect(first.record.learningCredits?.lastReviewedRevisionId).toBe("rev-2");
    const two = { ...one, ...review("twoSeasons") };
    expect(settlePlacementReviewLearning(first.scout, first.record, report, pitch, two, chain).scout).toBe(first.scout);
    const onlyBefore = { ...alumni, seasonStats: [{ ...stats(1, 700), postPlacementMinutes: 0 }] };
    expect(settlePlacementReviewLearning(scout, onlyBefore, report, pitch, one, chain).scout).toBe(scout);
    const noOpportunity = { ...one, outcomeEvidence: { appearances: 0 } } as AcademyRecommendationReview;
    expect(settlePlacementReviewLearning(scout, alumni, report, pitch, noOpportunity, chain).scout).toBe(scout);
  });
});
