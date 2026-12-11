import { applyPlacementSupportCommitments, createPlacementSupportCommitment, describePlacementSupport } from "@/engine/youth/placementSupport";
import type {
  Club,
  ClubDecision,
  GameState,
  InboxMessage,
  Player,
} from "@/engine/core/types";
import { createRNG } from "@/engine/rng";
import {
  createAcademyClubDecisionMemory,
  recordStakeholderMemory,
} from "@/engine/consequences";
import { getSeasonLength } from "@/engine/core/gameLoop";
import {
  getScheduledActivityInstances,
  processCompletedWeek,
} from "@/engine/core/calendar";
import {
  getActiveWorldConditionNames,
  getWorldConditionModifiers,
} from "@/engine/world";
import {
  getLifecycleWorld,
  resolvePlayerMovements,
  withLifecycleWorld,
} from "@/engine/world/playerLifecycle";
import {
  createAlumniRecord,
  assessYouthMobility,
  generatePlacementReport,
  getEligibleClubsForPlacement,
  processPlacementOutcome,
  scoreAcademyClubDecision,
} from "@/engine/youth";
import { projectProspectiveDevelopmentEnvironment } from "@/engine/world/developmentEnvironment";
import { settleYouthAgencyPlacement } from "@/engine/finance";
import { recordYouthPlacementRelationship } from "@/engine/finance/youthAgencySettlement";
import { registerAgencyPlacement } from "@/engine/finance/agencyPlacementAgreements";
import {
  fulfillAcademyRecruitmentBrief,
  type AcademyRecruitmentBrief,
} from "@/engine/youth/recruitmentBriefs";
import { scheduleAcademyRecommendationReviews } from "@/engine/youth/recommendationReviews";
import { resolveUnsignedYouth } from "@/lib/playerResolution";
import {
  getFirstMoverReputationMultiplier,
  getProspectClubPitchBoost,
  getProspectExposureScore,
} from "@/engine/scout/visibilityRace";
import { normalizeCountryKey } from "@/lib/country";
import { getPlacementSourceReport } from "@/engine/youth/placement";
import { assessDirectorChallenge } from "@/engine/youth/employerVacancy";
import { canPitchPlacementReport, createPlacementOffer, decidePlacementOffers, getPlacementMandate, hasPlacementMandate, type FamilyResolution } from "@/engine/youth/placementOffers";
import {
  ensureScoutingCaseForReport,
  isGameDateDue,
  nextGameWeek,
  recordDirectPlacementDelivery,
  resolveClubDecision,
} from "@/engine/reports/scoutingCases";
import { updateReputation } from "@/engine/career";
import { scaleReputationChange } from "@/engine/core/difficulty";
import { recordStaffYouthRegistration } from "@/engine/finance/employeeTrackRecord";
import { makeSigningCredit } from "@/engine/reports/registrationCredit";
import { recordReputationChange } from "@/engine/career/reputationJournal";

import { advancePlacementAftercare } from "@/engine/youth/placementAftercare";

type CompletedWeekResult = ReturnType<typeof processCompletedWeek>;

export interface WeeklyPlacementResolutionInput {
  sourceState: GameState;
  state: GameState;
  weekResult: CompletedWeekResult;
}
export function processWeeklyPlacementResolution(
  input: WeeklyPlacementResolutionInput,
): GameState {
  const gameState = input.sourceState;
  let stateWithScheduleApplied = input.state;
  const { weekResult } = input;

  // ── Youth placement resolution ────────────────────────────────────────
  // A placement is a delivery of an existing authored report, not a second
  // standalone opinion. Persist it now, then let the club decide no earlier
  // than the following game week.
  const hasPendingPlacement = Object.values(stateWithScheduleApplied.placementReports).some(
    (report) => report.clubResponse === "pending",
  );
  if (weekResult.writePlacementReportsExecuted > 0 || hasPendingPlacement) {
    const seasonLength = getSeasonLength(
      stateWithScheduleApplied.fixtures,
      stateWithScheduleApplied.currentSeason,
    );
    const observationsByPlayerId = new Map<
      string,
      Array<GameState["observations"][string]>
    >();
    for (const observation of Object.values(stateWithScheduleApplied.observations)) {
      const observations = observationsByPlayerId.get(observation.playerId) ?? [];
      observations.push(observation);
      observationsByPlayerId.set(observation.playerId, observations);
    }
    const clubRelationshipScoreByOrganization = new Map<string, number>();
    for (const contact of Object.values(stateWithScheduleApplied.contacts)) {
      const prior = clubRelationshipScoreByOrganization.get(contact.organization) ?? 0;
      if (contact.relationship > prior) {
        clubRelationshipScoreByOrganization.set(contact.organization, contact.relationship);
      }
    }
    const placementRng = createRNG(
      `${gameState.seed}-placement-${gameState.currentWeek}-${gameState.currentSeason}`,
    );
    let preparedPlacementReports = { ...stateWithScheduleApplied.placementReports };
    let preparedReports = { ...stateWithScheduleApplied.reports };
    let preparedScoutingCases = { ...(stateWithScheduleApplied.scoutingCases ?? {}) };
    let preparedReportDeliveries = { ...(stateWithScheduleApplied.reportDeliveries ?? {}) };
    const placementClubs = Object.values(stateWithScheduleApplied.clubs);
    const submissionMessages: InboxMessage[] = [];
    const scheduledPlacementActivities = weekResult.writePlacementReportsExecuted > 0
      ? getScheduledActivityInstances(stateWithScheduleApplied.schedule)
          .map((entry) => entry.activity)
          .filter((activity) => activity.type === "writePlacementReport" && !!activity.targetId)
      : [];

    for (const placementActivity of scheduledPlacementActivities) {
      if (!placementActivity.targetId) continue;
      const youth = resolveUnsignedYouth(stateWithScheduleApplied, placementActivity.targetId);
      if (!youth || youth.placed || youth.retired) continue;


      const youthObservations = observationsByPlayerId.get(youth.player.id) ?? [];
      if (youthObservations.length === 0) continue;

      const sourceReport = getPlacementSourceReport(stateWithScheduleApplied, youth, placementActivity.destinationClubId);
      if (placementActivity.placementSourceReportId && sourceReport?.id !== placementActivity.placementSourceReportId) {
        submissionMessages.push({
          id: `placement-revision-changed-${placementActivity.instanceId ?? youth.id}-${gameState.currentSeason}-${gameState.currentWeek}`,
          week: gameState.currentWeek, season: gameState.currentSeason, type: "feedback", title: "Pitch needs a current report",
          body: "The filed judgment or audience changed after booking. Review the current report before sending it.", read: false, actionRequired: true,
        });
        continue;
      }
      if (!sourceReport || sourceReport.recommendedAction === "pass") {
        submissionMessages.push({
          id: `placement-report-required-${youth.id}-${stateWithScheduleApplied.currentSeason}-${stateWithScheduleApplied.currentWeek}`,
          week: stateWithScheduleApplied.currentWeek,
          season: stateWithScheduleApplied.currentSeason,
          type: "feedback",
          title: sourceReport?.recommendedAction === "pass" ? "Reconsider before pitching" : "Authored Report Required",
          body: sourceReport?.recommendedAction === "pass"
            ? `You passed on ${youth.player.firstName} ${youth.player.lastName}. Gather fresh evidence and file a revised recruitment judgment before pitching a club.`
            : `Write and submit a scouting report for ${youth.player.firstName} ${youth.player.lastName} before pitching a club. A placement must stand behind a preserved opinion, not just raw observations.`,
          read: false,
          actionRequired: true,
          relatedId: youth.player.id,
          relatedEntityType: "player",
        });
        continue;
      }

      const targetClubId = sourceReport.intendedClubId
        ?? placementActivity.destinationClubId;
      if (!targetClubId) {
        submissionMessages.push({
          id: `placement-club-required-${youth.id}-s${stateWithScheduleApplied.currentSeason}w${stateWithScheduleApplied.currentWeek}`,
          week: stateWithScheduleApplied.currentWeek,
          season: stateWithScheduleApplied.currentSeason,
          type: "feedback",
          title: "Choose the club you are pitching",
          body: `Your opinion on ${youth.player.firstName} ${youth.player.lastName} is ready, but a placement pitch needs a named academy. Return to Planner, choose the destination club, and schedule the pitch again.`,
          read: false,
          actionRequired: true,
          relatedId: youth.player.id,
          relatedEntityType: "player",
        });
        continue;
      }
      if (!canPitchPlacementReport(stateWithScheduleApplied, sourceReport, targetClubId)
        || Object.values(preparedPlacementReports).some(proposal => proposal.unsignedYouthId === youth.id
          && proposal.targetClubId === targetClubId && (proposal.clubResponse === "pending" || proposal.reportId === sourceReport.id))) continue;
      const eligibleClubs = getEligibleClubsForPlacement(
        youth,
        placementClubs,
        stateWithScheduleApplied.scout,
        stateWithScheduleApplied.leagues,
        { preferredClubId: targetClubId },
      );
      const targetClub = eligibleClubs.find((club) => club.id === targetClubId);
      if (!targetClub) {
        submissionMessages.push({
          id: `placement-club-ineligible-${youth.id}-${targetClubId}-s${stateWithScheduleApplied.currentSeason}w${stateWithScheduleApplied.currentWeek}`,
          week: stateWithScheduleApplied.currentWeek,
          season: stateWithScheduleApplied.currentSeason,
          type: "feedback",
          title: "That academy is not a credible destination",
          body: `The selected club is not currently eligible for this placement. Review the player's route, registration risk, academy fit, and your access before choosing another destination.`,
          read: false,
          actionRequired: true,
          relatedId: youth.player.id,
          relatedEntityType: "player",
        });
        continue;
      }

      const generatedReport = {
        ...generatePlacementReport(
        placementRng,
        youth,
        targetClub,
        youthObservations,
        stateWithScheduleApplied.scout,
        stateWithScheduleApplied.currentWeek,
        stateWithScheduleApplied.currentSeason,
        ),
        proposalMandate: getPlacementMandate(stateWithScheduleApplied, targetClubId, sourceReport.briefId),
        conviction: sourceReport.conviction,
        qualityScore: sourceReport.qualityScore,
        briefId: sourceReport.briefId,
        recruitmentSnapshot: sourceReport.briefId
          ? stateWithScheduleApplied.youthRecruitmentBriefs[sourceReport.briefId]?.recruitmentSnapshot
          : undefined,
        pitchPosture: placementActivity.placementPitchPosture ?? "evidenceLed",
        supportCondition: placementActivity.placementSupportCondition ?? "none",
      };
      if (!hasPlacementMandate(stateWithScheduleApplied, generatedReport)) continue;
      const linked = ensureScoutingCaseForReport(preparedScoutingCases, sourceReport);
      const recorded = recordDirectPlacementDelivery({
        scoutingCases: linked.scoutingCases,
        reportDeliveries: preparedReportDeliveries,
        report: linked.report,
        placementReport: generatedReport,
        seasonLength,
      });
      preparedReports[sourceReport.id] = recorded.report;
      preparedScoutingCases = recorded.scoutingCases;
      preparedReportDeliveries = recorded.reportDeliveries;
      preparedPlacementReports[recorded.placementReport.id] = recorded.placementReport;

    }

    stateWithScheduleApplied = {
      ...stateWithScheduleApplied,
      reports: preparedReports,
      placementReports: preparedPlacementReports,
      scoutingCases: preparedScoutingCases,
      reportDeliveries: preparedReportDeliveries,
      inbox: [...stateWithScheduleApplied.inbox, ...submissionMessages],
    };

    const pendingReports = Object.values(preparedPlacementReports).filter(
      (report) =>
        report.clubResponse === "pending"
        && report.deliveryId
        && isGameDateDue(
          stateWithScheduleApplied.currentWeek,
          stateWithScheduleApplied.currentSeason,
          report.responseDueWeek ?? report.week + 1,
          report.responseDueSeason ?? report.season,
        ),
    );

    if (pendingReports.length > 0) {
      let updatedPlacementReports = { ...stateWithScheduleApplied.placementReports };
      let updatedUnsignedYouth = { ...stateWithScheduleApplied.unsignedYouth };
      let placementLifecycle = getLifecycleWorld(stateWithScheduleApplied);
      let updatedAlumniRecords = [...stateWithScheduleApplied.alumniRecords];
      let updatedScoutingCases = { ...stateWithScheduleApplied.scoutingCases };
      let updatedReportDeliveries = { ...stateWithScheduleApplied.reportDeliveries };
      let updatedClubDecisions = { ...(stateWithScheduleApplied.clubDecisions ?? {}) };
      let updatedConsequenceState = stateWithScheduleApplied.consequenceState;
      let updatedRecruitmentBriefs = { ...stateWithScheduleApplied.youthRecruitmentBriefs };
      let updatedRecommendationReviews = { ...stateWithScheduleApplied.recommendationReviews };
      const existingRecommendationReviews = Object.values(updatedRecommendationReviews);
      let updatedFinances = stateWithScheduleApplied.finances;
      let updatedInbox = stateWithScheduleApplied.inbox;
      const placementMessages: InboxMessage[] = [];
      let updatedScout = stateWithScheduleApplied.scout;

      const closeProposal = (
        report: (typeof pendingReports)[number],
        status: "declined" | "expired" | "withdrawn", reason: string,
      ) => {
        if (!report.deliveryId || updatedPlacementReports[report.id]?.clubResponse !== "pending") return;
        // A family declining, a lapsed mandate or a competing signing says nothing about the quality of the report.
        const delivery = updatedReportDeliveries[report.deliveryId];
        if (delivery) updatedReportDeliveries[delivery.id] = { ...delivery, status: "resolved",
          resolvedWeek: stateWithScheduleApplied.currentWeek, resolvedSeason: stateWithScheduleApplied.currentSeason };
        updatedPlacementReports[report.id] = {
          ...report, clubResponse: "closed",
          ...(report.offer ? { offer: { ...report.offer, status, reason } } : {}),
        };
        const prospect = updatedUnsignedYouth[report.unsignedYouthId]?.player;
        const club = placementLifecycle.clubs[report.targetClubId];
        placementMessages.push({
          id: `placement-closed-${report.id}`, week: stateWithScheduleApplied.currentWeek, season: stateWithScheduleApplied.currentSeason,
          type: "feedback", title: `${club?.name ?? "Academy"} placement closed`, body: reason, read: false, actionRequired: false,
          relatedId: prospect?.id ?? stateWithScheduleApplied.reports[report.reportId ?? ""]?.playerId, relatedEntityType: "player",
        });
      };

      const resolveProposal = (report: (typeof pendingReports)[number], familyDecision?: FamilyResolution) => {
        if (updatedPlacementReports[report.id]?.clubResponse !== "pending") return;
        const currentScoutForPlacement = updatedScout;
        let resolvedClubDecision: ClubDecision | undefined;
        const youth = updatedUnsignedYouth[report.unsignedYouthId];
        const club = placementLifecycle.clubs[report.targetClubId];
        if (!youth || youth.placed || youth.retired || !club) {
          closeProposal(report, "withdrawn", "The prospect or the destination is no longer available.");
          return;
        }
        if (familyDecision && familyDecision.status !== "sign") {
          closeProposal(report, familyDecision.status, familyDecision.reason);
          return;
        }
        if (report.offer && familyDecision?.status !== "sign") return;
        if (!report.deliveryId || updatedReportDeliveries[report.deliveryId]?.decisionId) return;
        const sourceReport = report.reportId
          ? stateWithScheduleApplied.reports[report.reportId]
          : undefined;
        const brief = sourceReport?.briefId
          ? updatedRecruitmentBriefs[sourceReport.briefId]
          : undefined;
        const liveState = { ...stateWithScheduleApplied, players: placementLifecycle.players, clubs: placementLifecycle.clubs, youthRecruitmentBriefs: updatedRecruitmentBriefs };
        if (!hasPlacementMandate(liveState, report)
          || (sourceReport && !canPitchPlacementReport(liveState, sourceReport, club.id))
          || !getEligibleClubsForPlacement(youth, [club], updatedScout, liveState.leagues).length) {
          closeProposal(report, "withdrawn", "The destination is no longer available under the current mandate, eligibility or confidentiality terms.");
          return;
        }
        const clubPitchBoost = getProspectClubPitchBoost(liveState, youth.player.id);
        const relationshipScore = (clubRelationshipScoreByOrganization.get(club.name) ?? 0) + clubPitchBoost;
        const targetLeague = stateWithScheduleApplied.leagues[club.leagueId];
        const targetCountryKey = normalizeCountryKey(targetLeague?.country);
        const targetRegionalKnowledge = targetCountryKey
          ? stateWithScheduleApplied.regionalKnowledge[targetCountryKey]
            ?? Object.values(stateWithScheduleApplied.regionalKnowledge).find(
              (knowledge) => normalizeCountryKey(knowledge.countryId) === targetCountryKey,
            )
          : undefined;
        const worldConditionModifiers = targetLeague
          ? getWorldConditionModifiers(stateWithScheduleApplied, targetLeague.country)
          : undefined;
        const mobilityAssessment = targetLeague
          ? assessYouthMobility({
              youth,
              targetClub: club,
              targetLeague,
              targetRegionalKnowledge,
              worldContext: worldConditionModifiers,
              developmentEnvironment: projectProspectiveDevelopmentEnvironment(
                stateWithScheduleApplied,
                youth.player,
                club.id,
              ),
            })
          : undefined;
        const mandate=liveState.finances?.goalkeeperMandate;
        const trial = mandate?.clubId === club.id && mandate.status === "answered" && mandate.vacancy !== "filled"
          && mandate.season === liveState.currentSeason && liveState.currentWeek <= mandate.closingWeek
          && mandate.visits.find(visit => visit.playerId === youth.player.id && visit.purpose === "trial" && visit.status === "attended"
            && (visit.footballVerdict || visit.evidenceId));
        const employerTrial = brief?.clubId === club.id && liveState.scout.currentClubId === club.id
          ? brief.employerTrials?.[youth.player.id] : undefined;
        const trialVerdict = trial ? trial.footballVerdict : employerTrial;
        const structuredDecision = sourceReport && brief
          ? scoreAcademyClubDecision({
              rng: createRNG(`${stateWithScheduleApplied.seed}-academy-decision-${report.id}`),
              report: sourceReport,
              brief: brief as AcademyRecruitmentBrief,
              player: youth.player,
              observations: observationsByPlayerId.get(youth.player.id) ?? [],
              scout: currentScoutForPlacement,
              club,
              relationshipScore,
              directorChallenge: assessDirectorChallenge(liveState, brief, youth.player.id),
              reservedTrialGround: trial ? trial.ground.groundName : employerTrial?.ground,
              reservedTrialVerdict: trialVerdict,
              placementStrategy: {
                pitchPosture: report.pitchPosture,
                supportCondition: report.supportCondition,
              },
              mobilityAssessment,
              stakeholderContext: {
                consequenceState: updatedConsequenceState,
                now: {
                  week: stateWithScheduleApplied.currentWeek,
                  season: stateWithScheduleApplied.currentSeason,
                },
                seasonLength,
              },
              worldConditionContext: {
                scoreAdjustment: getWorldConditionModifiers(
                  stateWithScheduleApplied,
                  stateWithScheduleApplied.leagues[club.leagueId]?.country,
                ).recruitmentScoreAdjustment,
                label: getActiveWorldConditionNames(
                  stateWithScheduleApplied,
                  stateWithScheduleApplied.leagues[club.leagueId]?.country,
                ).join(" and ") || "The seasonal recruitment climate",
              },
            })
          : undefined;
        const legacyDecisionScore = Math.round(
          report.qualityScore * 0.65
          + ({ note: 20, recommend: 50, strongRecommend: 75, tablePound: 92 } as const)[report.conviction] * 0.35
          + (mobilityAssessment?.clubDecisionAdjustment.score ?? 0)
          + (placementRng.next() - 0.5) * 8,
        );
        const legacyTrialAdjustment = trial ? (trial.footballVerdict?.passed === false ? -7 : 7) : 0;
        let decisionOutcome = structuredDecision?.outcome
          ?? (legacyDecisionScore + legacyTrialAdjustment >= 58 ? "accepted" as const : "rejected" as const);
        if (mobilityAssessment?.status === "blocked") {
          decisionOutcome = "followUpRequested";
        }
        const mobilityFallbackReasons = mobilityAssessment
          ? [
              mobilityAssessment.clubDecisionAdjustment.summary,
              ...(mobilityAssessment.visibleReasons[0]
                ? [mobilityAssessment.visibleReasons[0]]
                : []),
              ...(mobilityAssessment.suggestedMitigationActions[0]
                ? [`Required next step: ${mobilityAssessment.suggestedMitigationActions[0]}`]
                : []),
            ]
          : [];
        const decisionReasons = report.offer?.clubReasons ?? structuredDecision?.reasons ?? [
          ...(trial ? [trial.footballVerdict?.detail ?? "The director had a dated assessment from the reserved academy trial."] : []),
          ...mobilityFallbackReasons,
        ];
        const decisionReasonText = decisionReasons.join(" ");
        if (report.offer && familyDecision?.status === "sign") {
          // The club has already made its offer; only live registration restrictions can veto it now.
          if (mobilityAssessment?.status === "blocked") {
            closeProposal(report, "withdrawn", "The family selected this offer but the registration route is now blocked.");
            return;
          }
          decisionOutcome = "accepted";
        } else if (decisionOutcome === "accepted") {
          const wage = Math.max(100, Math.round(sourceReport?.estimatedWeeklyWage ?? 250));
          const offer = createPlacementOffer(liveState, report, youth, club, seasonLength, wage);
          updatedPlacementReports[report.id] = {
            ...report, proposalMandate: report.proposalMandate ?? getPlacementMandate(liveState, club.id, sourceReport?.briefId),
            offer: { ...offer, clubReasons: decisionReasons, scoreBreakdown: structuredDecision?.breakdown },
          };
          placementMessages.push({
            id: `placement-offer-${report.id}`, week: liveState.currentWeek, season: liveState.currentSeason,
            type: "event", title: `Placement offer from ${club.name}`,
            body: `${youth.player.firstName} ${youth.player.lastName} has an offer. The family prioritises ${offer.priority}. Compare their options before S${offer.expiresSeason} W${offer.expiresWeek}.`,
            read: false, actionRequired: true, relatedId: report.id, relatedEntityType: "placementOffer",
          });
          return;
        }
        const outcome = decisionOutcome === "accepted"
          ? processPlacementOutcome(placementRng, report, 1, youth, club)
          : processPlacementOutcome(placementRng, report, 0, youth, club);

        let signedPlayerId: string | undefined;
        let signedMovement = undefined;
        let signingRejectionReason: string | undefined;
        if (outcome.success && outcome.newPlayer) {
          const detachedPlayer = {
            ...outcome.newPlayer,
            clubId: "",
            contractClubId: undefined,
            contractExpiry: 0,
            wage: 0,
          };
          const resolution = resolvePlayerMovements(
            {
              ...placementLifecycle,
              players: {
                ...placementLifecycle.players,
                [detachedPlayer.id]: detachedPlayer,
              },
            },
            [{
              type: "youthSigning",
              playerId: detachedPlayer.id,
              toClubId: club.id,
              contractLength: 3,
              wage: report.offer?.terms.wage ?? Math.max(100, Math.round(sourceReport?.estimatedWeeklyWage ?? 250)),
              reason: `Placement report ${report.id} accepted`,
            }],
            stateWithScheduleApplied.currentWeek,
            stateWithScheduleApplied.currentSeason,
            seasonLength,
          );
          if (resolution.applied.length > 0) {
            placementLifecycle = resolution.state;
            signedPlayerId = detachedPlayer.id;
            signedMovement = resolution.applied.find((movement) =>
              movement.playerId === detachedPlayer.id && movement.type === "youthSigning"
            );
          } else {
            signingRejectionReason = resolution.rejected[0]?.reason;
          }
        }

        if (decisionOutcome === "accepted" && !signedPlayerId) {
          closeProposal(report, "withdrawn", signingRejectionReason ?? "Registration did not complete; the offer has closed.");
          return;
        }

        if (signedPlayerId) {
          const resolved = resolveClubDecision({
            scoutingCases: updatedScoutingCases,
            reportDeliveries: updatedReportDeliveries,
            clubDecisions: updatedClubDecisions,
            deliveryId: report.deliveryId,
            recruitmentSnapshot: report.recruitmentSnapshot,
            outcome: "accepted",
            week: stateWithScheduleApplied.currentWeek,
            season: stateWithScheduleApplied.currentSeason,
            reason: decisionReasonText || "Club accepted the youth placement recommendation",
            reasons: decisionReasons.length > 0 ? decisionReasons : undefined,
            scoreBreakdown: report.offer?.scoreBreakdown ?? structuredDecision?.breakdown,
          });
          updatedScoutingCases = resolved.scoutingCases;
          updatedReportDeliveries = resolved.reportDeliveries;
          updatedClubDecisions = resolved.clubDecisions;
          resolvedClubDecision = resolved.decision;
          // Update placement report as accepted
          const acceptedPlacement = {
            ...report,
            clubResponse: "accepted" as const,
            supportCommitment: createPlacementSupportCommitment(report.supportCondition ?? "none", signedPlayerId,
              { season: liveState.currentSeason, week: liveState.currentWeek }, seasonLength,
              observationsByPlayerId.get(signedPlayerId) ?? []),
            ...(report.offer ? { offer: { ...report.offer, status: "signed" as const, reason: familyDecision?.reason } } : {}),
            placementType: outcome.placementType ?? undefined,
            decisionId: resolved.decision?.id,
          };
          updatedPlacementReports[report.id] = acceptedPlacement;
          if (sourceReport) preparedReports[sourceReport.id] = { ...preparedReports[sourceReport.id], clubResponse: "signed" };

          // The authoritative Player, movement, report, case, and alumni
          // record now own this history. Keep the unsigned pool limited to
          // live opportunities instead of retaining a duplicate dossier.
          for (const other of Object.values(updatedPlacementReports)) {
            if (other.unsignedYouthId === report.unsignedYouthId && other.id !== report.id && other.clubResponse === "pending") {
              closeProposal(other, "withdrawn", `The prospect signed with ${club.name}.`);
            }
          }
          delete updatedUnsignedYouth[report.unsignedYouthId];

          // Create alumni record
          const alumniRecord = createAlumniRecord(
            youth,
            club.id,
            stateWithScheduleApplied.currentWeek,
            stateWithScheduleApplied.currentSeason,
            {
              caseId: report.caseId,
              placementReportId: report.id,
              originatingReportId: report.reportId,
            },
          );
          updatedAlumniRecords = [...updatedAlumniRecords, { ...alumniRecord, aftercare: {
            managerAtSigning: club.managerId, regionAtSigning: youth.regionId, countryAtSigning: youth.country,
          } }];
          if (report.caseId && updatedScoutingCases[report.caseId]) {
            updatedScoutingCases[report.caseId] = {
              ...updatedScoutingCases[report.caseId],
              status: "placed",
              alumniRecordId: alumniRecord.id,
            };
          }
          const placedCase = report.caseId ? updatedScoutingCases[report.caseId] : undefined;
          const signedPlayer = signedPlayerId
            ? placementLifecycle.players[signedPlayerId]
            : undefined;
          if (
            brief
            && placedCase
            && sourceReport
            && resolved.decision
            && signedMovement
            && signedPlayer
          ) {
            const fulfilled = fulfillAcademyRecruitmentBrief({
              brief: brief as AcademyRecruitmentBrief,
              player: signedPlayer,
              scoutingCase: placedCase,
              report: sourceReport,
              placementReport: acceptedPlacement,
              clubDecision: resolved.decision,
              movementHistory: placementLifecycle.playerMovementHistory,
              currentWeek: stateWithScheduleApplied.currentWeek,
              currentSeason: stateWithScheduleApplied.currentSeason,
              seasonLength,
            });
            updatedRecruitmentBriefs[brief.id] = fulfilled.fulfilled
              ? { ...fulfilled.brief, fulfillmentFailures: undefined }
              : { ...fulfilled.brief, fulfillmentFailures: fulfilled.failures };
          }

          const placementReputation = updateReputation(updatedScout, {
            type: "youthPlacement",
            convictionLevel: report.conviction,
          });
          const standingBeforePlacement = updatedScout.reputation;
          const rawReputationGain = placementReputation.reputation - updatedScout.reputation;
          const hasTrackedExposure = liveState.prospectMarketExposure?.[youth.player.id] !== undefined;
          const exposureScore = getProspectExposureScore(liveState, youth.player.id);
          const firstMover = hasTrackedExposure
            ? getFirstMoverReputationMultiplier(exposureScore)
            : { successMultiplier: 1, missMultiplier: 1, label: "Standard Credit", summary: "" };
          const baseReputationGain = scaleReputationChange(
            rawReputationGain,
            stateWithScheduleApplied.difficulty,
          );
          const scaledReputationGain = hasTrackedExposure
            ? Math.round(baseReputationGain * firstMover.successMultiplier * 10) / 10
            : baseReputationGain;
          if (signedMovement && !acceptedPlacement.signingCredit) {
            const credit = makeSigningCredit({ ...liveState, scout:updatedScout, players:placementLifecycle.players, finances:updatedFinances },
              signedMovement,club.id,report.id,report,sourceReport);
            updatedScout = recordReputationChange(updatedScout,{ id:"registration:"+signedMovement.id, season:signedMovement.season,
              week:signedMovement.week, label:club.name+" signed "+credit.playerName+" on your recommendation" + (firstMover.successMultiplier > 1 ? " (First-Mover call)" : ""),
              playerId:signedMovement.playerId,clubId:club.id },scaledReputationGain);
            updatedPlacementReports[report.id] = { ...acceptedPlacement, signingCredit: { ...credit,delta:updatedScout.reputation-standingBeforePlacement } };
          }

          let commercialOutcome = "Commercial outcome: no finance ledger was available to settle this placement.";
          const commercialTerms = acceptedPlacement.offer?.agencyTerms;
          if (commercialTerms === null) {
            commercialOutcome = "The club offered this pathway without an agency fee.";
            if (updatedFinances) updatedFinances = recordYouthPlacementRelationship(updatedFinances, club.id, liveState.currentWeek, liveState.currentSeason, 0);
          } else if (updatedFinances && commercialTerms && signedMovement) {
            const quote = commercialTerms.quotes.find(candidate => candidate.choice === commercialTerms.selected);
            commercialOutcome = "The agency has no verified fee receipt for this registration.";
            if (quote && currentScoutForPlacement.careerPath === "independent") {
              const clientFinances = recordYouthPlacementRelationship(updatedFinances, club.id, liveState.currentWeek, liveState.currentSeason, 0);
              const signed = registerAgencyPlacement(
                { ...withLifecycleWorld(liveState, placementLifecycle), placementReports: updatedPlacementReports,
                  reportDeliveries: updatedReportDeliveries, finances: clientFinances, inbox: updatedInbox }, quote,
                { movementId: signedMovement.id, legacyReferenceId: `youth-placement:${signedMovement.id}:placementFee` },
              );
              updatedFinances = signed.finances;
              placementLifecycle = { ...placementLifecycle, clubs: signed.clubs };
              updatedInbox = signed.inbox;
              const agreement = signed.finances?.agencyPlacementAgreements?.find(item => item.movementId === signedMovement.id);
              const registration = agreement?.clauses.find(clause => clause.kind === "registration");
              if (registration) {
                const paid = registration.paidAmount ?? 0;
                const owed = (registration.earnedAmount ?? 0) - paid;
                commercialOutcome = owed > 0
                  ? `${club.name} owes the agency £${owed.toLocaleString("en-GB")} for this registration.`
                  : `The agency received £${paid.toLocaleString("en-GB")} on registration.`;
              }
            }
          } else if (updatedFinances && sourceReport && signedMovement) {
            const settlement = settleYouthAgencyPlacement({
              finances: updatedFinances,
              scout: currentScoutForPlacement,
              report: sourceReport,
              placementReport: acceptedPlacement,
              club,
              playerId: signedPlayerId,
              playerAge: youth.player.age,
              movementId: signedMovement.id,
              week: stateWithScheduleApplied.currentWeek,
              season: stateWithScheduleApplied.currentSeason,
            });
            updatedFinances = settlement.finances;
            commercialOutcome = settlement.commercialOutcome;
          }

          if (signedMovement && updatedFinances) {
            updatedFinances = recordStaffYouthRegistration(updatedFinances, signedMovement, report,
              youth.player.firstName + " " + youth.player.lastName, updatedScout.reputation - standingBeforePlacement);
          }
          if (placedCase && sourceReport && resolved.decision) {
            const reviewSchedule = scheduleAcademyRecommendationReviews({
              scoutingCase: placedCase,
              report: sourceReport,
              placementReport: acceptedPlacement,
              clubDecision: resolved.decision,
              movementHistory: placementLifecycle.playerMovementHistory,
              existingReviews: existingRecommendationReviews,
              seasonLength,
            });
            for (const review of reviewSchedule.created) {
              updatedRecommendationReviews[review.id] = review;
              existingRecommendationReviews.push(review);
            }
            if (reviewSchedule.created.length > 0) {
              updatedScoutingCases[placedCase.id] = {
                ...placedCase,
                reviewIds: [
                  ...(placedCase.reviewIds ?? []),
                  ...reviewSchedule.created.map((review) => review.id),
                ],
              };
            }
          }

          placementMessages.push({
            id: `placement-accepted-${report.id}`,
            week: stateWithScheduleApplied.currentWeek,
            season: stateWithScheduleApplied.currentSeason,
            type: "event" as const,
            title: `Placement Accepted: ${youth.player.firstName} ${youth.player.lastName}`,
            body: `${youth.player.firstName} ${youth.player.lastName} signed with ${club.name}. ${familyDecision?.reason ?? ""} The ${outcome.placementType === "academyIntake" ? "academy intake" : "youth contract"} has been finalized. Your standing increased by ${(updatedScout.reputation-standingBeforePlacement).toFixed(1)} reputation. ${commercialOutcome} You can track their career progress in your alumni records.${acceptedPlacement.supportCommitment ? `\n\n${describePlacementSupport(acceptedPlacement.supportCommitment)}` : ""}`,
            read: false,
            actionRequired: false,
            relatedId: signedPlayerId,
            relatedEntityType: "player" as const,
          });
        } else if (decisionOutcome === "followUpRequested") {
          const followUpDue = nextGameWeek(
            stateWithScheduleApplied.currentWeek,
            stateWithScheduleApplied.currentSeason,
            seasonLength,
          );
          const resolved = resolveClubDecision({
            scoutingCases: updatedScoutingCases,
            reportDeliveries: updatedReportDeliveries,
            clubDecisions: updatedClubDecisions,
            deliveryId: report.deliveryId,
            recruitmentSnapshot: report.recruitmentSnapshot,
            outcome: "followUpRequested",
            week: stateWithScheduleApplied.currentWeek,
            season: stateWithScheduleApplied.currentSeason,
            reason: decisionReasonText || "The club requested more evidence.",
            reasons: decisionReasons.length > 0 ? decisionReasons : undefined,
            scoreBreakdown: structuredDecision?.breakdown,
            requestedEvidenceCategory: structuredDecision?.requestedEvidenceCategory,
            followUpDueWeek: followUpDue.week,
            followUpDueSeason: followUpDue.season,
          });
          updatedScoutingCases = resolved.scoutingCases;
          updatedReportDeliveries = resolved.reportDeliveries;
          updatedClubDecisions = resolved.clubDecisions;
          resolvedClubDecision = resolved.decision;
          updatedPlacementReports[report.id] = {
            ...report,
            clubResponse: "followUpRequested",
            decisionId: resolved.decision?.id,
          };
          placementMessages.push({
            id: `placement-follow-up-${report.id}`,
            week: stateWithScheduleApplied.currentWeek,
            season: stateWithScheduleApplied.currentSeason,
            type: "feedback",
            title: `More Evidence Requested: ${youth.player.firstName} ${youth.player.lastName}`,
            body: `${club.name} is not ready to offer a place. ${decisionReasonText || "Build the case in another context."} Requested focus: ${mobilityAssessment?.status === "blocked" ? "registration clearance and route verification" : structuredDecision?.requestedEvidenceCategory ?? "overall confidence"}.`,
            read: false,
            actionRequired: true,
            relatedId: youth.player.id,
            relatedEntityType: "player",
          });
        } else {
          const resolved = resolveClubDecision({
            scoutingCases: updatedScoutingCases,
            reportDeliveries: updatedReportDeliveries,
            clubDecisions: updatedClubDecisions,
            deliveryId: report.deliveryId,
            recruitmentSnapshot: report.recruitmentSnapshot,
            outcome: "rejected",
            week: stateWithScheduleApplied.currentWeek,
            season: stateWithScheduleApplied.currentSeason,
            reason: signingRejectionReason
              ?? (decisionReasonText || "Club declined the youth placement recommendation"),
            reasons: signingRejectionReason
              ? [signingRejectionReason]
              : decisionReasons.length > 0 ? decisionReasons : undefined,
            scoreBreakdown: structuredDecision?.breakdown,
          });
          updatedScoutingCases = resolved.scoutingCases;
          updatedReportDeliveries = resolved.reportDeliveries;
          updatedClubDecisions = resolved.clubDecisions;
          resolvedClubDecision = resolved.decision;
          // Update placement report as rejected
          updatedPlacementReports[report.id] = {
            ...report,
            clubResponse: "rejected",
            decisionId: resolved.decision?.id,
          };

          placementMessages.push({
            id: `placement-rejected-${report.id}`,
            week: stateWithScheduleApplied.currentWeek,
            season: stateWithScheduleApplied.currentSeason,
            type: "event" as const,
            title: `Placement Declined: ${youth.player.firstName} ${youth.player.lastName}`,
            body: `${club.name} declined your placement recommendation for ${youth.player.firstName} ${youth.player.lastName}. ${signingRejectionReason ?? (decisionReasonText || "Consider building more observations or targeting a different club.")}`,
            read: false,
            actionRequired: false,
            relatedId: youth.player.id,
            relatedEntityType: "player" as const,
          });
        }
        if (resolvedClubDecision && sourceReport) {
          const memoryResult = recordStakeholderMemory(
            updatedConsequenceState,
            createAcademyClubDecisionMemory({
              decision: resolvedClubDecision,
              report: sourceReport,
              scoutId: currentScoutForPlacement.id,
            }),
          );
          if (memoryResult.success) updatedConsequenceState = memoryResult.state;
        }
      };

      // Clubs reply first. The family considers all live terms together on the original decision date.
      for (const report of pendingReports.filter(report => !report.offer).sort((a, b) => a.id.localeCompare(b.id))) {
        resolveProposal(report);
      }
      const offered = Object.values(updatedPlacementReports).filter(report => report.clubResponse === "pending" && report.offer?.status === "open")
        .sort((a, b) => a.id.localeCompare(b.id));
      const familyDecisions = decidePlacementOffers(stateWithScheduleApplied, offered, seasonLength);
      for (const report of offered) resolveProposal(report, familyDecisions.get(report.id));

      stateWithScheduleApplied = {
        ...withLifecycleWorld(stateWithScheduleApplied, placementLifecycle),
        reports: preparedReports,
        placementReports: updatedPlacementReports,
        unsignedYouth: updatedUnsignedYouth,
        alumniRecords: updatedAlumniRecords,
        scoutingCases: updatedScoutingCases,
        reportDeliveries: updatedReportDeliveries,
        clubDecisions: updatedClubDecisions,
        consequenceState: updatedConsequenceState,
        scout: updatedScout,
        youthRecruitmentBriefs: updatedRecruitmentBriefs,
        recommendationReviews: updatedRecommendationReviews,
        finances: updatedFinances,
        inbox: [...updatedInbox, ...placementMessages],
      };
    }
  }
  return applyPlacementSupportCommitments(advancePlacementAftercare(stateWithScheduleApplied, gameState.schedule));
}
