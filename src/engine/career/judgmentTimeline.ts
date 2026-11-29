import type { ClubDecision, GameState, RecommendationReview } from "../core/types";
import { resolvePlayerEntity } from "@/lib/playerResolution";

export type CareerCallOutcome = "Hit" | "Miss" | "Passed on" | "Inconclusive";

function classify(action: string, review: RecommendationReview): CareerCallOutcome {
  const backed = action === "offerAcademyPlace" || action === "inviteForTrial";
  const pathway = review.playerFacingDimensions?.find(
    (dimension) => dimension.key === "pathwayQuality" && dimension.evidenceLevel !== "limited",
  );
  const progressed = review.decisionOutcome === "progressed" || pathway?.status === "positive";
  const setback = review.decisionOutcome === "setback" || pathway?.status === "negative";
  if (action === "pass" && progressed) return "Passed on";
  if (backed && progressed) return "Hit";
  if (backed && setback) return "Miss";
  return "Inconclusive";
}

/** Each entry is tied to a dated, immutable report review and its contemporaneous evidence. */
export function buildJudgmentTimeline(state: GameState, season?: number) {
  const decisions = new Map<string, ClubDecision[]>();
  for (const decision of Object.values(state.clubDecisions ?? {})) {
    if (!decision.reportId) continue;
    const group = decisions.get(decision.reportId);
    if (group) group.push(decision);
    else decisions.set(decision.reportId, [decision]);
  }
  const alumniByReport = new Map(
    (state.alumniRecords ?? []).map((record) => [record.originatingReportId, record]),
  );
  const commissions = new Map(
    (state.finances?.clientFieldwork ?? []).filter((job) => job.reportId).map((job) => [job.reportId, job]),
  );
  return Object.values(state.recommendationReviews ?? {})
    .flatMap((review) => {
      const report = state.reports[review.reportId];
      const receipt = report?.decisionReceipt;
      if (
        review.status !== "complete" ||
        !receipt ||
        report.playerId !== review.playerId ||
        (review.decisionReceiptId && review.decisionReceiptId !== receipt.id)
      )
        return [];
      const date = {
        season: review.completedSeason ?? review.dueSeason,
        week: review.completedWeek ?? review.dueWeek,
      };
      if (season !== undefined && date.season !== season) return [];
      const player = resolvePlayerEntity(state, review.playerId)?.player;
      const replies = (decisions.get(report.id) ?? []).filter(
        (decision) =>
          decision.decidedSeason < date.season ||
          (decision.decidedSeason === date.season && decision.decidedWeek <= date.week),
      );
      const commission = commissions.get(report.id);
      const response =
        commission?.clientResponse &&
        commission.closed &&
        (commission.closed.season < date.season ||
          (commission.closed.season === date.season && commission.closed.week <= date.week))
          ? [`${state.clubs[commission.clubId]?.name ?? "Recruiting club"} · ${commission.clientResponse}`]
          : [];
      const alumni = alumniByReport.get(report.id);
      const milestone = alumni?.milestones
        .filter(
          (item) =>
            (item.season > receipt.season || (item.season === receipt.season && item.week >= receipt.week)) &&
            (item.season < date.season || (item.season === date.season && item.week <= date.week)),
        )
        .at(-1);
      return [
        {
          id: review.id,
          reportId: report.id,
          date,
          receipt,
          outcome: classify(receipt.action, review),
          playerName: player ? `${player.firstName} ${player.lastName}` : "Former prospect",
          evidence: (review.evidence ?? []).map((item) => item.description),
          finding: review.findings?.at(-1),
          milestone: milestone?.description,
          replies: response.concat(
            replies.map(
              (r) =>
                `${state.clubs[r.clubId]?.name ?? "Recruiting club"} · ${r.outcome.replace(/([A-Z])/g, " $1").toLowerCase()}${r.reason ? ` · ${r.reason}` : ""}`,
            ),
          ),
        },
      ];
    })
    .sort((a, b) => b.date.season - a.date.season || b.date.week - a.date.week || a.id.localeCompare(b.id));
}
