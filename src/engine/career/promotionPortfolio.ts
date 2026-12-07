import type { FinancialRecord, GameDate, GameState } from "../core/types";
import { createGameCalendarIndex, gameDateOrdinal, gameWeeksBetweenWithCalendar } from "../core/gameDate";
import { professionalDeliveries } from "./professionalDeliveries";

const REVIEW_WEEKS = 52;
const POINTS = { commission: 1, judgment: 2, pathway: 3 } as const;
const WORK_KINDS = ["commission", "judgment", "pathway"] as const;

export type CareerPromotionWorkKind = typeof WORK_KINDS[number];

interface CareerPromotionProof {
  playerId: string;
  kind: CareerPromotionWorkKind;
  source: "delivery" | "review" | "registration" | "firstTeamDebut" | "internationalCallUp";
  sourceId: string;
  reportId?: string;
  clubId?: string;
  date: GameDate;
}

export interface CareerPromotionReceipt extends CareerPromotionProof {
  points: number;
  breadth?: CareerPromotionProof;
}

export type CareerPromotionPortfolioSource = Pick<GameState,
  "scout" | "reports" | "placementReports" | "alumniRecords" | "playerMovementHistory" | "currentSeason" | "currentWeek"
> & Partial<Pick<GameState, "reportDeliveries" | "clubDecisions" | "recommendationReviews" | "fixtures">>;

export interface CareerPromotionPortfolio {
  points: number;
  requiredPoints: number;
  categories: number;
  requiredCategories: number;
  reviewWeeks: number;
  coveredKinds: CareerPromotionWorkKind[];
  receipts?: CareerPromotionReceipt[];
}

/** Give every credited kind a distinct prospect, moving a previous assignment when necessary. */
function assignWorkKinds(playersByKind: Record<CareerPromotionWorkKind, Set<string>>) {
  const kindByPlayer = new Map<string, CareerPromotionWorkKind>();
  const coveredKinds: CareerPromotionWorkKind[] = [];
  const assign = (kind: CareerPromotionWorkKind, visited: Set<string>): boolean => {
    for (const playerId of playersByKind[kind]) {
      if (visited.has(playerId)) continue;
      visited.add(playerId);
      const previous = kindByPlayer.get(playerId);
      if (!previous || assign(previous, visited)) {
        kindByPlayer.set(playerId, kind);
        return true;
      }
    }
    return false;
  };
  for (const kind of WORK_KINDS) {
    if (assign(kind, new Set<string>())) coveredKinds.push(kind);
  }
  return { kindByPlayer, coveredKinds };
}

export function careerPromotionWork(
  state: CareerPromotionPortfolioSource | undefined,
  finances: FinancialRecord | undefined,
  targetTier: 3 | 4 | 5,
  clubId?: string,
  includeReceipts = false,
): CareerPromotionPortfolio {
  const portfolio: CareerPromotionPortfolio = {
    points: 0,
    requiredPoints: (targetTier - 2) * 6,
    categories: 0,
    requiredCategories: targetTier >= 4 ? 2 : 1,
    reviewWeeks: REVIEW_WEEKS,
    coveredKinds: [],
    ...(includeReceipts ? { receipts: [] } : {}),
  };
  if (!state) return portfolio;

  const now = { season: state.currentSeason, week: state.currentWeek };
  const calendar = createGameCalendarIndex(state.fixtures ?? {});
  const occurred = (date: GameDate) => Number.isInteger(date.week) && date.week >= 1
    && Number.isInteger(date.season) && date.season >= 1 && gameDateOrdinal(date) <= gameDateOrdinal(now);
  const recent = (date: GameDate) => occurred(date) && date.season >= now.season - 2
    && gameWeeksBetweenWithCalendar(calendar, date, now) < REVIEW_WEEKS;
  const strongestByPlayer = new Map<string, CareerPromotionWorkKind>();
  const playersByKind = {
    commission: new Set<string>(),
    judgment: new Set<string>(),
    pathway: new Set<string>(),
  };
  const proofs = includeReceipts ? {
    commission: new Map<string, CareerPromotionProof>(),
    judgment: new Map<string, CareerPromotionProof>(),
    pathway: new Map<string, CareerPromotionProof>(),
  } : undefined;
  const add = (
    playerId: string, kind: CareerPromotionWorkKind, source: CareerPromotionProof["source"], sourceId: string,
    date: GameDate, reportId?: string, recipientId?: string,
  ) => {
    if (playersByKind[kind].has(playerId)) return;
    playersByKind[kind].add(playerId);
    const previous = strongestByPlayer.get(playerId);
    if (!previous || POINTS[kind] > POINTS[previous]) strongestByPlayer.set(playerId, kind);
    proofs?.[kind].set(playerId, {
      playerId, kind, source, sourceId, reportId, clubId: recipientId,
      date: { season: date.season, week: date.week },
    });
  };
  const employerDeliveryDates = new Map<string, number>();
  for (const delivery of professionalDeliveries(state, finances, clubId ? occurred : recent)) {
    if (clubId && delivery.clubId !== clubId) continue;
    if (delivery.commissioned && recent(delivery.date)) {
      // The delivery can coalesce several reports. Only link to its own source.
      const reportId = proofs
        ? [...delivery.reportIds].find(id => {
          const report = state.reports[id];
          return id === delivery.sourceId || id === state.reportDeliveries?.[delivery.sourceId]?.reportId
            || report?.urgentAssessmentDelivery?.requestId === delivery.sourceId
            || report?.seniorPassDeliveries?.some(pass => pass.callId === delivery.sourceId)
            || finances?.clientFieldwork?.some(job => job.id === delivery.sourceId && job.reportId === id);
        })
        : undefined;
      add(delivery.playerId, "commission", "delivery", delivery.sourceId, delivery.date, reportId, delivery.clubId);
    }
    if (clubId) {
      const deliveredAt = gameDateOrdinal(delivery.date);
      for (const reportId of delivery.reportIds) {
        const earliest = employerDeliveryDates.get(reportId) ?? Infinity;
        if (deliveredAt < earliest) employerDeliveryDates.set(reportId, deliveredAt);
      }
    }
  }

  for (const review of Object.values(state.recommendationReviews ?? {})) {
    if (review.status !== "complete" || !review.completedWeek || !review.completedSeason) continue;
    const date = { season: review.completedSeason, week: review.completedWeek };
    if (!recent(date)
      || (clubId && review.clubId && review.clubId !== clubId)
      || !review.evidence?.some(item => item.sourceId)) continue;

    const reviewedAt = gameDateOrdinal(date);
    const report = state.reports[review.reportId];
    if (!report || report.scoutId !== state.scout.id || report.playerId !== review.playerId || report.caseId !== review.caseId
      || gameDateOrdinal({ season: report.submittedSeason, week: report.submittedWeek }) >= reviewedAt
      || (clubId && (employerDeliveryDates.get(report.id) ?? Infinity) > reviewedAt)) continue;

    const supportedPass = review.decisionKind === "pass" && review.decisionOutcome === "setback"
      && report.decisionReceipt?.action === "pass" && report.decisionReceipt.id === review.decisionReceiptId;
    const calibratedRecommendation = review.origin !== "decision" && (review.overallScore ?? 0) >= 65
      && (review.confidenceCalibration ?? 0) >= 70;
    if (supportedPass || calibratedRecommendation) {
      add(report.playerId, "judgment", "review", review.id, date, report.id, review.clubId ?? clubId);
    }
  }

  const registrations = new Set<string>();
  const registrationReports = proofs ? new Map<string, string>() : undefined;
  for (const record of state.alumniRecords ?? []) {
    if (clubId && record.placedClubId !== clubId) continue;
    const report = record.originatingReportId ? state.reports[record.originatingReportId] : undefined;
    const offer = record.placementReportId ? state.placementReports?.[record.placementReportId] : undefined;
    if (!record.caseId || !report || !offer || report.scoutId !== state.scout.id || offer.scoutId !== state.scout.id
      || report.caseId !== record.caseId || offer.caseId !== record.caseId || offer.reportId !== report.id
      || report.playerId !== record.playerId || offer.targetClubId !== record.placedClubId || offer.clubResponse !== "accepted") continue;

    const date = { season: record.placedSeason, week: record.placedWeek };
    if (gameDateOrdinal({ season: report.submittedSeason, week: report.submittedWeek }) > gameDateOrdinal(date)
      || gameDateOrdinal({ season: offer.season, week: offer.week }) > gameDateOrdinal(date)) continue;
    const milestone = record.milestones.find(milestone => milestone.sourceId && recent(milestone)
      && gameDateOrdinal(milestone) > gameDateOrdinal(date)
      && (milestone.type === "firstTeamDebut" || milestone.type === "internationalCallUp"));
    if (milestone?.sourceId && (milestone.type === "firstTeamDebut" || milestone.type === "internationalCallUp")) {
      add(record.playerId, "pathway", milestone.type, milestone.sourceId, milestone, report.id, record.placedClubId);
    }
    if (recent(date)) {
      const key = JSON.stringify([record.playerId, record.placedClubId, date.season, date.week]);
      registrations.add(key);
      registrationReports?.set(key, report.id);
    }
  }
  if (registrations.size) {
    for (const movement of state.playerMovementHistory ?? []) {
      if (movement.type !== "youthSigning" || !movement.toClubId) continue;
      const key = JSON.stringify([movement.playerId, movement.toClubId, movement.season, movement.week]);
      if (registrations.has(key)) {
        add(movement.playerId, "pathway", "registration", movement.id, movement,
          registrationReports?.get(key), movement.toClubId);
      }
    }
  }

  const { kindByPlayer, coveredKinds } = assignWorkKinds(playersByKind);
  const receipts = proofs && Array.from(strongestByPlayer, ([playerId, kind]) => {
    const breadthKind = kindByPlayer.get(playerId);
    return {
      ...proofs[kind].get(playerId)!,
      points: POINTS[kind],
      breadth: breadthKind && proofs[breadthKind].get(playerId),
    };
  }).sort((a, b) => gameDateOrdinal(b.date) - gameDateOrdinal(a.date) || a.playerId.localeCompare(b.playerId));

  return {
    ...portfolio,
    points: [...strongestByPlayer.values()].reduce((sum, kind) => sum + POINTS[kind], 0),
    categories: coveredKinds.length,
    coveredKinds,
    ...(receipts ? { receipts } : {}),
  };
}
