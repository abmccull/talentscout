import { canRunEmployerTrial } from "@/engine/youth/employerVacancy";
import { isCurrentOwnerCommissionSlot } from "@/engine/finance/clientCoverage";
import { canAttendBookedStaffReferral } from "@/engine/finance/staffReferralWatch";
import type { VenueDayModifiers } from "./weeklyActivityModifiers";
import type {
  Activity,
  GameState,
  GutFeeling,
  InboxMessage,
  Observation,
  ObservationContext,
  Scout,
  TournamentEvent,
  UnsignedYouth,
  WeekSimulationState,
} from "@/engine/core/types";
import { processCompletedWeek, getScheduledActivityInstances } from "@/engine/core/calendar";
import {
  getActiveEquipmentBonuses,
  getContextualEquipmentBonuses,
} from "@/engine/finance";
import { createRNG, type RNG } from "@/engine/rng";
import { getPerceivedAbility } from "@/engine/scout/perceivedAbility";
import {
  deriveRegionalPresence,
  getScoutHomeCountry as getScoutHome,
} from "@/engine/world";
import {
  resolveScoutPerkModifiers,
  type PerkModifiers,
} from "@/engine/specializations/perks";
import {
  discoverTournamentsPassive,
  formatGutFeelingWithPA,
  rollGutFeeling,
} from "@/engine/youth";
import { applyProfessionalCaseOpportunityActivity } from "@/engine/youth/professionalCaseOpportunities";
import {
  applyYouthVenueVisit,
  getYouthVenuePool,
  mapVenueTypeToContext,
  processParentCoachMeeting,
} from "@/engine/youth/venues";
import { recordDiscovery } from "@/engine/career";
import { buildScoutQualityDataForState } from "./weeklySimulationSupport";
import type { ActivityQualityResult } from "@/engine/core/activityQuality";
import { produceWeeklyPlayerObservation, produceWeeklyVenueObservation } from "./weeklyObservationProducer";
import { getActiveToolBonuses } from "@/engine/tools/unlockables";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { recordFieldVisit } from "./fieldVisitRoster";
import { resolveUnsignedYouth } from "@/lib/playerResolution";

type CompletedWeekResult = ReturnType<typeof processCompletedWeek>;
type EquipmentBonuses = ReturnType<typeof getActiveEquipmentBonuses>;

export function createWonderkidRadarAlert(input: {
  perkModifiers: Pick<PerkModifiers, "canDetectWonderkids">;
  youth: UnsignedYouth;
  observations: Observation[];
  week: number;
  season: number;
}): InboxMessage | null {
  const { perkModifiers, youth, observations, week, season } = input;
  const perceivedAbility = getPerceivedAbility(observations, youth.player.id);
  if (
    !perkModifiers.canDetectWonderkids
    || youth.player.age > 16
    || perceivedAbility === null
    || perceivedAbility.paHigh < 4
    || perceivedAbility.paConfidence < 0.25
  ) {
    return null;
  }

  return {
    id: `wk-radar-${youth.player.id}-s${season}-w${week}`,
    week,
    season,
    type: "news",
    title: `High-Upside Signal: ${youth.player.firstName} ${youth.player.lastName}`,
    body: `Your radar picked up a promising pattern around ${youth.player.firstName} ${youth.player.lastName} (age ${youth.player.age}, ${youth.player.position}). This is an uncertain signal, not a hidden rating - schedule a follow-up before committing.`,
    read: false,
    actionRequired: false,
    relatedId: youth.player.id,
    relatedEntityType: "player",
  };
}

export interface WeeklyYouthObservationInput {
  venueDays?: ReadonlyMap<number, VenueDayModifiers>;
  sourceState: GameState;
  state: GameState;
  weekResult: CompletedWeekResult;
  equipmentBonuses?: EquipmentBonuses;
  qualityByType: ReadonlyMap<Activity["type"], ActivityQualityResult>;
  scout: Scout;
  effectiveScoutCountry: string;
  rng: RNG;
  discoveries: NonNullable<GameState["discoveryRecords"]>;
  messages: readonly InboxMessage[];
  observations: GameState["observations"];
  playersDiscovered: number;
  observationsGenerated: number;
  playerEvidence: (playerId: string) => Observation[];
  recordObservation: (observation: Observation) => void;
  hasNewObservations: () => boolean;
  discoveryModifier: (activityType: Activity["type"]) => number;
  focusDepth: (activityType: Activity["type"]) => number;
  focusPlayers: (activityType: Activity["type"]) => string[];
  prioritizeYouth: (pool: UnsignedYouth[], activityType: Activity["type"]) => UnsignedYouth[];
  weekSimulation: WeekSimulationState | null;
  completedInteractiveIds: ReadonlySet<string>;
  completedLiveActivityTypes: ReadonlySet<Activity["type"]>;
  tierLabels: Readonly<Record<string, string>>;
}
export interface WeeklyYouthObservationResult {
  state: GameState;
  discoveries: NonNullable<GameState["discoveryRecords"]>;
  messages: InboxMessage[];
  playersDiscovered: number;
  observationsGenerated: number;
}

export function processWeeklyYouthObservationActivities(
  input: WeeklyYouthObservationInput,
): WeeklyYouthObservationResult {
  const gameState = input.sourceState;
  let stateWithScheduleApplied = input.state;
  const {
    weekResult,
    scout: currentScout,
    effectiveScoutCountry,
    playerEvidence,
    recordObservation,
    hasNewObservations,
    completedInteractiveIds,
  } = input;
  const qualityMap = input.qualityByType;
  const actObsRng = input.rng;
  const actDiscoveries = [...input.discoveries];
  const actObsMessages = [...input.messages];
  const updatedObservations = input.observations;
  let weekPlayersDiscovered = input.playersDiscovered;
  let weekObservationsGenerated = input.observationsGenerated;
  const choiceDiscoveryMod = input.discoveryModifier;
  const focusDepth = input.focusDepth;
  const focusPlayers = input.focusPlayers;
  const prioritizeFocusedYouth = input.prioritizeYouth;
  const simChoices = input.weekSimulation;
  const TIER_LABELS = input.tierLabels;

  const updatedUnsignedYouthObs = { ...stateWithScheduleApplied.unsignedYouth };
  const simYouthResults = simChoices?.youthVenueResults;
  const scheduled = getScheduledActivityInstances(stateWithScheduleApplied.schedule);
  const { currentWeek: week, currentSeason: season } = stateWithScheduleApplied;
  const resolveTargetYouth = (target: string) => resolveUnsignedYouth({ unsignedYouth: updatedUnsignedYouthObs }, target);

  // ── Passive tournament discovery ─────────────────────────────────────
  {
    const discoveryRng = createRNG(
      `${gameState.seed}-discovery-w${gameState.currentWeek}-s${gameState.currentSeason}`,
    );
    const scoutCountry = getScoutHome(stateWithScheduleApplied.scout);
    const { updatedTournaments, discovered } = discoverTournamentsPassive(
      discoveryRng,
      stateWithScheduleApplied.youthTournaments ?? {},
      stateWithScheduleApplied.subRegions,
      stateWithScheduleApplied.currentWeek,
      scoutCountry,
    );
    stateWithScheduleApplied = {
      ...stateWithScheduleApplied,
      youthTournaments: updatedTournaments,
    };
    for (const t of discovered) {
      actObsMessages.push({
        id: `tournament-discovered-${t.id}`,
        week: stateWithScheduleApplied.currentWeek,
        season: stateWithScheduleApplied.currentSeason,
        type: "event" as const,
        title: `Tournament Discovered: ${t.name}`,
        body: `You've heard about ${t.name}, a ${t.prestige} youth tournament in ${t.country}. It runs from week ${t.startWeek} to ${t.endWeek}. Schedule a visit to scout the talent on show.`,
        read: false,
        actionRequired: false,
      });
    }
  }

  // ── Gut feeling setup for youth observations ──────────────────────
  const youthPerkModifiers = resolveScoutPerkModifiers(
    stateWithScheduleApplied.scout,
  );
  const newGutFeelings: GutFeeling[] = [];
  const gutEquipBonuses = input.equipmentBonuses ?? (stateWithScheduleApplied.finances?.equipment
    ? getActiveEquipmentBonuses(stateWithScheduleApplied.finances.equipment.loadout)
    : undefined);
  const gutPerkMods = {
    gutFeelingMultiplier: youthPerkModifiers.gutFeelingMultiplier,
    gutFeelingMaxAge: youthPerkModifiers.gutFeelingMaxAge,
    paEstimate: youthPerkModifiers.hasPAEstimate,
  };
  const highUpsideAlertsSent = new Set<string>();

  const extraCandidates = getActiveToolBonuses(stateWithScheduleApplied.unlockedTools).extraYouthCandidates ?? 0;
  const equipmentDiscoveryBonus = gutEquipBonuses?.youthDiscoveryBonus ?? 0;
  const updateHunchAndRadar = (youth: UnsignedYouth, context: ObservationContext) => {
    const feeling = rollGutFeeling(actObsRng, currentScout, youth, context, gutPerkMods, gutEquipBonuses?.gutFeelingBonus ?? 0);
    if (feeling) {
      feeling.week = week;
      feeling.season = season;
      if (youthPerkModifiers.hasPAEstimate) {
        feeling.narrative = formatGutFeelingWithPA(feeling, youth, gutPerkMods, gutEquipBonuses?.paEstimateAccuracy ?? 0);
      }
      newGutFeelings.push(feeling);
    }
    if (highUpsideAlertsSent.has(youth.player.id)) return;
    const alert = createWonderkidRadarAlert({
      perkModifiers: youthPerkModifiers, youth, observations: playerEvidence(youth.player.id), week, season,
    });
    if (alert) {
      highUpsideAlertsSent.add(youth.player.id);
      actObsMessages.push(alert);
    }
  };

  const discoverYouth = (youth: UnsignedYouth) => {
    if (actDiscoveries.some((entry) => entry.playerId === youth.player.id)) return;
    actDiscoveries.push(recordDiscovery(youth.player, currentScout, week, season));
    weekPlayersDiscovered++;
  };

  const attendTournament = (tournament: TournamentEvent) => {
    if (tournament.attended) return;
    // Deduct travel cost for international tournaments (first attendance)
    // Equipment travelCostReduction bonus reduces the cost
    if (tournament?.travelCost && stateWithScheduleApplied.finances) {
      const travelContextBonuses = stateWithScheduleApplied.finances.equipment
        ? getContextualEquipmentBonuses(
            stateWithScheduleApplied.finances.equipment.loadout,
            {
              scoutHomeCountry: getScoutHome(currentScout),
              country: tournament.country,
            },
          )
        : undefined;
      const travelCostReductionRate = travelContextBonuses?.travelCostReduction ?? 0;
      const tournamentPresence = deriveRegionalPresence(
        stateWithScheduleApplied,
        tournament.country,
      );
      const reducedTravelCost = Math.round(
        tournament.travelCost
          * tournamentPresence.effects.travelCostMultiplier
          * (1 - travelCostReductionRate),
      );
      stateWithScheduleApplied = {
        ...stateWithScheduleApplied,
        finances: {
          ...stateWithScheduleApplied.finances,
          balance: stateWithScheduleApplied.finances.balance - reducedTravelCost,
          transactions: [
            ...stateWithScheduleApplied.finances.transactions,
            {
              week: stateWithScheduleApplied.currentWeek,
              season: stateWithScheduleApplied.currentSeason,
              amount: -reducedTravelCost,
              description: `Travel + accommodation: ${tournament.name} (${tournamentPresence.accessTier} regional route)`,
            },
          ],
        },
      };
    }

    // Deduct organization cost for agency showcase
    if (tournament?.organizationCost && stateWithScheduleApplied.finances) {
      stateWithScheduleApplied = {
        ...stateWithScheduleApplied,
        finances: {
          ...stateWithScheduleApplied.finances,
          balance: stateWithScheduleApplied.finances.balance - tournament.organizationCost,
          transactions: [
            ...stateWithScheduleApplied.finances.transactions,
            {
              week: stateWithScheduleApplied.currentWeek,
              season: stateWithScheduleApplied.currentSeason,
              amount: -tournament.organizationCost,
              description: tournament.sourceLeagueId ? `Local circuit admission: ${tournament.name}` : `Organization cost: ${tournament.name}`,
            },
          ],
        },
      };
    }

    stateWithScheduleApplied = {
      ...stateWithScheduleApplied,
      youthTournaments: { ...stateWithScheduleApplied.youthTournaments, [tournament.id]: { ...tournament, attended: true } },
    };
  };

  const venues = {
    schoolMatch: [weekResult.schoolMatchesExecuted, "School Match"],
    grassrootsTournament: [weekResult.grassrootsTournamentsExecuted, "Grassroots Tournament"],
    streetFootball: [weekResult.streetFootballExecuted, "Street Football"],
    academyTrialDay: [weekResult.academyTrialDaysExecuted, "Academy Trial Day"],
    youthFestival: [weekResult.youthFestivalsExecuted, "Youth Festival"],
    agencyShowcase: [weekResult.agencyShowcasesExecuted, "Agency Showcase"],
  } as const;
  type Venue = keyof typeof venues;
  const isVenue = (type: Activity["type"]): type is Venue => Object.prototype.hasOwnProperty.call(venues, type);
  const focusApplied = new Set<Venue>();
  const modifierApplied = new Set<Venue>();
  const previews = Object.values(simYouthResults?.newObservations ?? {});
  const liveEvidence = Object.values(gameState.observations).filter((item) => item.week === week && item.season === season && item.sourceSessionId);
  for (const { activity, slotIndexes } of scheduled) {
    if (!isVenue(activity.type) || !venues[activity.type][0]) continue;
    if (!canRunEmployerTrial(stateWithScheduleApplied, activity)) continue;
    const type = activity.type;
    const venue = type === "agencyShowcase" ? "youthFestival" : type;
    const context = mapVenueTypeToContext(venue);
    const tournament = activity.targetId ? stateWithScheduleApplied.youthTournaments?.[activity.targetId] : undefined;
    if (tournament) attendTournament(tournament);

    for (const day of slotIndexes) {
      const key = getInteractiveActivityCompletionKey(activity, day);
      const dailyActivity = gameState.schedule.activities[day];
      const place = dailyActivity?.observationGround;
      const venueName = tournament?.name ?? place?.groundName ?? venues[type][1];
      stateWithScheduleApplied = recordFieldVisit(stateWithScheduleApplied, dailyActivity, day);
      if (completedInteractiveIds.has(key)) {
        for (const observation of liveEvidence.filter((item) => item.activityInstanceId === key)) {
          const youth = resolveTargetYouth(observation.playerId);
          if (youth) {
            discoverYouth(youth);
            updateHunchAndRadar(youth, context);
          }
        }
        continue;
      }

      const qr = qualityMap.get(type);
      const wasPreviewed = simYouthResults && type !== "agencyShowcase";
      const previewByPlayer = new Map(previews.filter((obs) => obs.activityInstanceId === key)
        .map((obs) => [obs.playerId, obs]));
      const decision = input.venueDays?.get(day);
      const modifier = input.venueDays ? (decision?.discovery ?? 0)
        : (modifierApplied.has(type) ? 0 : choiceDiscoveryMod(type));
      modifierApplied.add(type);
      const fallbackModifier = (qr?.discoveryModifier ?? 0) + modifier;
      const needsAdditionalCandidates = !wasPreviewed || modifier > 0;
      const pool = needsAdditionalCandidates ? getYouthVenuePool(
        actObsRng, venue, updatedUnsignedYouthObs, currentScout, undefined, activity.employerTrialBriefId ? activity.targetId : undefined,
        equipmentDiscoveryBonus, week, tournament,
        buildScoutQualityDataForState(stateWithScheduleApplied, tournament?.country ?? effectiveScoutCountry),
        extraCandidates + Math.max(0, wasPreviewed ? modifier : fallbackModifier),
        gameState.schedule.activities[day]?.groundRoster,
        dailyActivity?.identifiableYouthIds,
      ) : [];
      const previewPool = Array.from(previewByPlayer.keys()).flatMap((id) => {
        const youth = resolveTargetYouth(id);
        return youth && !youth.placed && !youth.retired ? [youth] : [];
      });
      const candidates = wasPreviewed
        ? [...previewPool, ...pool.filter((y) => !previewByPlayer.has(y.player.id))]
        : pool;
      const count = wasPreviewed ? previewPool.length + modifier : pool.length + Math.min(0, fallbackModifier);
      const finalPool = prioritizeFocusedYouth(candidates, type).slice(0, Math.max(wasPreviewed && !previewPool.length ? 0 : 1, count));
      const tierLabel = qr ? TIER_LABELS[qr.tier] ?? qr.tier : "";
      for (const [index, candidate] of finalPool.entries()) {
        const youth = updatedUnsignedYouthObs[candidate.id];
        const preview = previewByPlayer.get(youth.player.id);
        const visit = preview && simYouthResults?.visitEffects?.[preview.id];
        const existingObservations = playerEvidence(youth.player.id);
        const reusePreview = preview && visit && visit.priorEvidenceCount === existingObservations.length
          && visit.priorPreviewIds.every((id) => existingObservations.some((row) => row.id === id));
        const result = reusePreview
          ? { observation: preview, updatedYouth: applyYouthVenueVisit(youth, currentScout.id, context,
              visit.buzzIncrease, visit.visibilityIncrease, preview.revealedPersonalityTrait) }
          : produceWeeklyVenueObservation({
              state: stateWithScheduleApplied, rng: actObsRng, scout: currentScout, youth, context, tournament,
              activityType: type, activityInstanceId: key, existingObservations,
              watchSourceId: dailyActivity?.fieldFixtureSourceId,
            });
        const observation = result.observation;
        recordObservation(observation);
        updatedUnsignedYouthObs[youth.id] = result.updatedYouth;
        weekObservationsGenerated++;
        discoverYouth(youth);
        updateHunchAndRadar(youth, context);
        const name = [youth.player.firstName, youth.player.lastName].join(" ");
        const top = [...observation.attributeReadings].sort((a, b) => b.perceivedValue - a.perceivedValue).slice(0, 3)
          .map((reading) => `${reading.attribute} ${reading.perceivedValue}`).join(", ");
        const narrative = index === 0 && qr ? qr.narrative + "\n\n" : "";
        actObsMessages.push({
          id: `venue-${week}-${key}-${youth.player.id}`, week, season,
          type: "feedback", title: `${venueName}${tierLabel ? " (" + tierLabel + ")" : ""}: ${name}`,
          body: `${narrative}You watched ${name}, age ${youth.player.age}, at ${venueName}. ${observation.attributeReadings.length} attributes assessed.${top ? " Notable: " + top + "." : ""}`,
          read: false, actionRequired: false, relatedId: youth.player.id, relatedEntityType: "player",
        });
      }
      if (!input.venueDays && focusApplied.has(type)) continue;
      focusApplied.add(type);
      const targets = input.venueDays ? decision?.focusedPlayers ?? [] : focusPlayers(type);
      const depth = input.venueDays ? decision?.focusDepth ?? 0 : focusDepth(type);
      const focused = targets.flatMap((id) => {
        const youth = resolveTargetYouth(id);
        return youth && !youth.placed && !youth.retired
          && (!dailyActivity?.groundRoster || dailyActivity.groundRoster.includes(youth.player.id)) ? [youth.id] : [];
      });
      for (let repeat = 0; focused.length && repeat < depth; repeat++) {
        const youth = updatedUnsignedYouthObs[focused[repeat % focused.length]];
        const result = produceWeeklyVenueObservation({
          state: stateWithScheduleApplied, rng: actObsRng, scout: currentScout, youth, context: "followUpSession",
          activityType: type, activityInstanceId: key, extraAttributes: 2, existingObservations: playerEvidence(youth.player.id),
          watchSourceId: dailyActivity?.fieldFixtureSourceId,
        });
        recordObservation(result.observation);
        updatedUnsignedYouthObs[youth.id] = result.updatedYouth;
        weekObservationsGenerated++;
        updateHunchAndRadar(youth, "followUpSession");
      }
    }
  }

  for (const { activity, dayIndex } of scheduled) {
    const key = getInteractiveActivityCompletionKey(activity, dayIndex);
    if (!activity.targetId || completedInteractiveIds.has(key)) continue;
    if (!isCurrentOwnerCommissionSlot(gameState, activity, dayIndex)) continue;
    if (!canAttendBookedStaffReferral(gameState, activity)) continue;
    if (activity.eyeTestFollowUp) {
      actObsMessages.push({
        id: `untested-watch-${season}-${week}-${key}`, week, season, type: "feedback",
        title: "Follow-up condition still open",
        body: "The scheduled visit finished. You kept no firsthand frames to test your original question.",
        relatedId: activity.targetId, relatedEntityType: "player", actionRequired: false, read: false,
      });
    }
    const youth = resolveTargetYouth(activity.targetId);
    if (!youth || youth.placed || youth.retired) {
      const player = stateWithScheduleApplied.players[activity.targetId];
      if (player && activity.type === "followUpSession" && weekResult.followUpSessionsExecuted > 0) {
        recordObservation(produceWeeklyPlayerObservation({
          state: stateWithScheduleApplied, rng: actObsRng, scout: currentScout, player,
          context: "followUpSession", activityInstanceId: key, watchSourceId: activity.fieldFixtureSourceId,
          existingObservations: playerEvidence(player.id),
        }));
        weekObservationsGenerated++;
      }
      continue;
    }
    const name = [youth.player.firstName, youth.player.lastName].join(" ");
    if (activity.type === "followUpSession" && weekResult.followUpSessionsExecuted > 0) {
      const result = produceWeeklyVenueObservation({
        state: stateWithScheduleApplied, rng: actObsRng, scout: currentScout, youth, context: "followUpSession",
        activityInstanceId: key, watchSourceId: activity.fieldFixtureSourceId, existingObservations: playerEvidence(youth.player.id),
      });
      recordObservation(result.observation);
      updatedUnsignedYouthObs[youth.id] = result.updatedYouth;
      weekObservationsGenerated++;
      updateHunchAndRadar(youth, "followUpSession");
      const quality = qualityMap.get("followUpSession");
      actObsMessages.push({
        id: `obs-followup-${key}-${week}`, week, season, type: "feedback", title: `Follow-Up Session: ${name}`,
        body: `${quality ? quality.narrative + "\n\n" : ""}You revisited ${name} and assessed ${result.observation.attributeReadings.length} attributes.`,
        read: false, actionRequired: false, relatedId: youth.player.id, relatedEntityType: "player",
      });
    }
    if (activity.type === "parentCoachMeeting" && weekResult.parentCoachMeetingsExecuted > 0) {
      const recentLines = [...stateWithScheduleApplied.inbox.slice(-80), ...actObsMessages]
        .filter(message => message.id.startsWith("obs-parentcoach-"))
        .slice(-12).flatMap(message => message.body.split("\n"));
      const meeting = processParentCoachMeeting(actObsRng, currentScout, youth, { week, season }, undefined, recentLines);
      updatedUnsignedYouthObs[youth.id] = meeting.updatedYouth;
      stateWithScheduleApplied = { ...stateWithScheduleApplied, contactIntel: {
        ...stateWithScheduleApplied.contactIntel,
        [youth.player.id]: [...(stateWithScheduleApplied.contactIntel[youth.player.id] ?? []), ...meeting.contactIntel],
      } };
      actObsMessages.push({
        id: `obs-parentcoach-${key}-${week}`, week, season, type: "feedback", title: `Parent/Coach Meeting: ${name}`,
        body: [...meeting.hiddenIntel, ...meeting.characterNotes].join("\n"),
        read: false, actionRequired: false, relatedId: youth.player.id, relatedEntityType: "player",
      });
    }
  }

  // Apply updated unsigned youth back to state
  stateWithScheduleApplied = {
    ...stateWithScheduleApplied,
    unsignedYouth: updatedUnsignedYouthObs,
  };

  if (actObsMessages.length > 0 || hasNewObservations()) {
    stateWithScheduleApplied = {
      ...stateWithScheduleApplied,
      observations: updatedObservations,
      discoveryRecords: actDiscoveries,
      inbox: [...stateWithScheduleApplied.inbox, ...actObsMessages],
    };
  }

  // Merge any gut feelings generated during youth observations
  if (newGutFeelings.length > 0) {
    stateWithScheduleApplied = {
      ...stateWithScheduleApplied,
      gutFeelings: [...stateWithScheduleApplied.gutFeelings, ...newGutFeelings],
    };
  }

  const completedTargetedActivities = getScheduledActivityInstances(stateWithScheduleApplied.schedule)
    .filter(({ activity, dayIndex }) => isCurrentOwnerCommissionSlot(gameState, activity, dayIndex))
    .map((entry) => entry.activity)
    .filter((activity) =>
      Boolean(activity.targetId) && (
        (activity.type === "followUpSession" && weekResult.followUpSessionsExecuted > 0)
        || (activity.type === "parentCoachMeeting" && weekResult.parentCoachMeetingsExecuted > 0)
        || (activity.type === "writePlacementReport" && weekResult.writePlacementReportsExecuted > 0)
      ),
    );
  for (const activity of completedTargetedActivities) {
    if (!activity.targetId) continue;
    stateWithScheduleApplied = applyProfessionalCaseOpportunityActivity(
      stateWithScheduleApplied,
      activity.type,
      activity.targetId,
    );
  }

  return {
    state: stateWithScheduleApplied,
    discoveries: actDiscoveries,
    messages: actObsMessages,
    playersDiscovered: weekPlayersDiscovered,
    observationsGenerated: weekObservationsGenerated,
  };
}
