import { careerFilmVersion } from "@/engine/observation/filmRecordingVersion";
import { recordFollowUpReading, recordOwnerFollowUps } from "@/engine/observation/followUpQuestions";
import { resolveActivityGround } from "@/engine/world/observationBooking";
import { buildOfficialFilmSheet } from "@/engine/observation/officialFilmSheet";
import { recordOfficialHighlights } from "@/engine/observation/eyeTestPossessions";
import { filmPlayer } from "@/engine/observation/filmPlayer";
import type { GetState, SetState } from "./types";
import { revealGamePortraits } from "@/engine/players/portraits/gameIntegration";
import { queueGameplayAutosave, snapshotPersistedGameState } from "./persistGameplayAutosave";
import type { GameScreen } from "../gameStoreTypes";
import type {
  Activity,
  Fixture,
  GameState,
  InboxMessage,
  MatchEventType,
  Player,
} from "@/engine/core/types";
import type { LensType } from "@/engine/observation/types";
import {
  ACTIVITY_SLOT_COSTS,
  canAddActivity,
} from "@/engine/core/calendar";
import { resolveOfficialFixture } from "@/engine/core/gameLoop";
import { createRNG } from "@/engine/rng";
import { generateMatchPhases } from "@/engine/match/phases";
import { hasOfficialFocusEvidence } from "@/engine/match/officialPassages";
import { getAttendableFixture } from "@/engine/world/fixtures";
import { continentalVisitRestriction, CONTINENTAL_MATCH_DAY } from "@/engine/world/continentalCompetition";
import { extractMatchStats } from "@/engine/match/ratings";
import { allowsReservationFocus, ownerReturnFixtureDay } from "@/engine/observation/returnWatchDecision";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { processFocusedObservations } from "@/engine/match/focus";
import { computeScoutingBreakthroughBonus } from "@/engine/scout/perception";
import { getActiveToolBonuses } from "@/engine/tools/unlockables";
import { getActiveEquipmentBonuses } from "@/engine/finance";
import { checkTraitReveal } from "@/engine/players/traitReveal";
import { applyRegionalPresenceToObservation, getObservationVenueCountry } from "@/engine/world/regionalPresence";
import { getObservationRegionalAccuracy } from "@/engine/world/regions";
import { validateAnomalyFromObservation } from "@/engine/data";
import { useTutorialStore } from "@/stores/tutorialStore";

/** The team sheet applies to this match only; the registered player retains their usual position. */
function onTeamSheet(player: Player, positions?: Record<string, Player["position"]>): Player {
  const position = positions?.[player.id];
  return position ? { ...player, position } : player;
}

export function createMatchActions(get: GetState, set: SetState, persistenceEnabled = true) {
  return {
    // Match Lifecycle (scheduleMatch, startMatch, advancePhase, setFocus, endMatch)

  scheduleMatch: (fixtureId: string, seniorCallId?: string, watchQuestionPlayerId?: string) => {
    const { gameState } = get();
    if (!gameState) return false;
    // Youth scouts cannot attend first-team matches
    if (gameState.scout.primarySpecialization === "youth") return false;

    const fixture = getAttendableFixture(gameState, fixtureId);
    if (!fixture || continentalVisitRestriction(gameState, fixture, CONTINENTAL_MATCH_DAY)) return false;
    if (watchQuestionPlayerId && (!gameState.followUpQuestions?.[watchQuestionPlayerId]
      || ![fixture.homeClubId, fixture.awayClubId].includes(gameState.players[watchQuestionPlayerId]?.clubId))) return false;
    const call = gameState.finances?.seniorScoutingCall;
    if (seniorCallId && (!call || call.id !== seniorCallId || call.closed || !call.fixtureIds.includes(fixture.id))) return false;

    if (seniorCallId && watchQuestionPlayerId && (call?.playerId !== watchQuestionPlayerId || call.nominationId)) return false;

    // Guard: already scheduled
    const alreadyScheduled = gameState.schedule.activities.find(
      (a) => a !== null && a.type === "attendMatch" && a.targetId === fixtureId,
    );
    if (alreadyScheduled) {
      if (!watchQuestionPlayerId || isWeekPlanningLocked(gameState) || get().weekSimulation || get().activeMatch
        || !allowsReservationFocus(gameState, alreadyScheduled, watchQuestionPlayerId)
        || ownerReturnFixtureDay(gameState,fixtureId) === undefined) return false;
      if (alreadyScheduled.watchQuestionPlayerId === watchQuestionPlayerId) return true;
      const activities = gameState.schedule.activities.map(a => a?.type === "attendMatch" && a.targetId === fixtureId
        ? {...a,watchQuestionPlayerId} : a);
      const next = {...gameState,schedule:{...gameState.schedule,activities}};
      set({gameState:next});
      if (persistenceEnabled) queueGameplayAutosave(snapshotPersistedGameState(next),set);
      return true;
    }

    const slotCost = ACTIVITY_SLOT_COSTS.attendMatch;
    const homeClub = gameState.clubs[fixture.homeClubId];
    const awayClub = gameState.clubs[fixture.awayClubId];
    const activity: Activity = {
      type: "attendMatch",
      slots: slotCost,
      ...(seniorCallId && { seniorCallId }),
      ...(watchQuestionPlayerId && { watchQuestionPlayerId }),
      targetId: fixture.id,
      description: `Scout: ${homeClub?.shortName ?? "?"} vs ${awayClub?.shortName ?? "?"}`,
    };

    // Find first available consecutive slot window
    const returnDay = watchQuestionPlayerId ? ownerReturnFixtureDay(gameState,fixture.id) : undefined;
    if (watchQuestionPlayerId && returnDay === undefined) return false;
    const kickoffDays = returnDay !== undefined ? [returnDay] : fixture.continentalHostCountry ? [CONTINENTAL_MATCH_DAY] : Array.from({ length: 8 - slotCost }, (_, day) => day);
    for (const dayIndex of kickoffDays) {
      if (canAddActivity(gameState.schedule, activity, dayIndex)) {
        get().scheduleActivity(activity, dayIndex);
        return !!get().gameState?.schedule.activities.some(a => a?.type === "attendMatch" && a.targetId === fixture.id);
      }
    }

    return false; // no room
  },

  // Match
  startMatch: (fixtureId: string, seniorCallId?: string) => {
    const { gameState } = get();
    if (!gameState) return;
    // Youth scouts cannot attend first-team league matches
    if (gameState.scout.primarySpecialization === "youth") return;
    const fixture = getAttendableFixture(gameState, fixtureId);
    if (!fixture || continentalVisitRestriction(gameState, fixture, CONTINENTAL_MATCH_DAY)) return;
    if (gameState.finances?.ordinaryFixtureBookings?.some(b => b.eventId === fixtureId)) return;

    if (!gameState.clubs[fixture.homeClubId] || !gameState.clubs[fixture.awayClubId]) return;
    const official = resolveOfficialFixture(gameState, fixture);
    const matchPositions: Record<string, Player["position"]> = {};
    const sides = {
      home: { starters: [] as Player[], bench: [] as Player[] },
      away: { starters: [] as Player[], bench: [] as Player[] },
    };
    for (const rating of Object.values(official.playerRatings)) {
      const player = gameState.players[rating.playerId];
      if (rating.fixturePosition) matchPositions[player.id] = rating.fixturePosition;
      const side = sides[rating.fixtureSide!];
      (rating.started ? side.starters : side.bench).push(onTeamSheet(player, matchPositions));
    }
    const { starters: homePlayers, bench: homeBench } = sides.home;
    const { starters: awayPlayers, bench: awayBench } = sides.away;
    const rng = createRNG(`${gameState.seed}-match-${fixtureId}`);
    const phases = generateMatchPhases(rng, {
      fixture, homePlayers, awayPlayers, homeBench, awayBench, weather: official.weather,
      official: { ...official.officialEvents, scorers: official.scorers ?? [], ratings: official.playerRatings },
    });

    const resume = gameState.activeFixtureWatch?.fixtureId === fixtureId ? gameState.activeFixtureWatch : undefined;
    const currentPhase = Math.max(0, Math.min(phases.length - 1, Math.trunc(resume?.currentPhase ?? 0)));
    const focusSelections = resume?.focusSelections ?? [];
    set({
      activeMatch: {
        fixtureId, officialResult: official, matchPositions,
        homeStarterIds: homePlayers.map(p => p.id), awayStarterIds: awayPlayers.map(p => p.id),
        phases, currentPhase, focusSelections,
      },
      gameState: { ...gameState, activeFixtureWatch: { fixtureId, currentPhase, focusSelections } },
      currentScreen: "match",
    });
    if (resume) return;

    const call = gameState.finances?.seniorScoutingCall;
    const booked = gameState.schedule.activities.find(a => a?.type === "attendMatch" && a.targetId === fixtureId);
    if (booked?.watchQuestionPlayerId && gameState.followUpQuestions?.[booked.watchQuestionPlayerId]
      && [...homePlayers, ...awayPlayers].some(p => p.id === booked.watchQuestionPlayerId)) get().setFocus(booked.watchQuestionPlayerId, "general");
    if (call && !call.closed && booked && (booked.seniorCallId === call.id || seniorCallId === call.id) && call.fixtureIds.includes(fixtureId) &&
        [...homePlayers, ...awayPlayers].some(p => p.id === call.playerId)) get().setFocus(call.playerId, "general");

    // Trigger first-match tutorial if the scout has never attended a match
    if (gameState.playedFixtures.length === 0) {
      useTutorialStore.getState().startSequence("firstMatch");
    }
    useTutorialStore.getState().completeMilestone("attendedMatch");
  },

  advancePhase: () => {
    const { activeMatch, gameState } = get();
    if (!activeMatch || !gameState || activeMatch.currentPhase >= activeMatch.phases.length - 1) return;
    const currentPhase = activeMatch.currentPhase + 1;
    const phase = activeMatch.phases[currentPhase];
    const focusSelections = activeMatch.focusSelections.map(focus =>
      activeMatch.officialResult && hasOfficialFocusEvidence(phase, focus.playerId) && !focus.phases.includes(currentPhase)
        ? { ...focus, phases: [...focus.phases, currentPhase] } : focus);
    const returnSubject = gameState.schedule.activities.find(activity =>
      activity?.type === "attendMatch" && activity.targetId === activeMatch.fixtureId)?.watchQuestionPlayerId;
    if (returnSubject && gameState.followUpQuestions?.[returnSubject] && focusSelections.length < 3
      && !focusSelections.some(f => f.playerId === returnSubject)
      && phase.events.some(event => event.substituteId === returnSubject)) {
      focusSelections.push({ playerId: returnSubject, lens: "general", phases: [currentPhase] });
    }
    const next = { ...activeMatch, currentPhase, focusSelections };
    set({ activeMatch: next, gameState: { ...gameState, activeFixtureWatch: {
      fixtureId: next.fixtureId, currentPhase: next.currentPhase, focusSelections: next.focusSelections,
    } } });
  },

  setFocus: (playerId: string, lens: LensType) => {
    const { activeMatch } = get();
    if (!activeMatch || (activeMatch.officialResult && !activeMatch.officialResult.playerRatings[playerId])) return;
    const existing = activeMatch.focusSelections.find((f) => f.playerId === playerId);
    if (existing) {
      set({
        activeMatch: {
          ...activeMatch,
          focusSelections: activeMatch.focusSelections.map((f) =>
            f.playerId === playerId
              ? {
                  ...f,
                  lens,
                  // Guard against duplicate phase indices (Fix #59)
                  phases: f.phases.includes(activeMatch.currentPhase)
                    ? f.phases
                    : [...f.phases, activeMatch.currentPhase],
                }
              : f
          ),
        },
      });
    } else {
      if (activeMatch.focusSelections.length >= 3) return; // Max 3 focus players
      set({
        activeMatch: {
          ...activeMatch,
          focusSelections: [
            ...activeMatch.focusSelections,
            { playerId, phases: [activeMatch.currentPhase], lens },
          ],
        },
      });
    }
    // Focus is the first photograph boundary for the legacy match experience.
    // Do not spend a finite catalog on every unselected starting player.
    const current = get();
    if (current.gameState && current.activeMatch) {
      const revealed = revealGamePortraits(current.gameState, [playerId], "observed");
      const { fixtureId, currentPhase, focusSelections } = current.activeMatch;
      const nextState = { ...revealed, activeFixtureWatch: { fixtureId, currentPhase, focusSelections } };
      set({ gameState: nextState });
      if (persistenceEnabled && revealed !== current.gameState)
        queueGameplayAutosave(snapshotPersistedGameState(nextState, current.activeSession), set);
    }
    // Tutorial auto-advance: step expects "playerFocused"
    useTutorialStore.getState().checkAutoAdvance("playerFocused");
    useTutorialStore.getState().completeMilestone("focusedPlayer");
  },

  endMatch: () => {
    const { activeMatch, gameState } = get();
    if (!activeMatch || !gameState) return;

    const rng = createRNG(`${gameState.seed}-observe-${activeMatch.fixtureId}`);
    const newObservations = { ...gameState.observations };
    const breakthroughMessages: InboxMessage[] = [];
    const updatedPlayers = { ...gameState.players };
    const traitDiscoveries: Array<{ playerName: string; trait: string }> = [];

    // Issue 5a+6: Compute tool and equipment bonuses for observation confidence
    const toolBonuses = getActiveToolBonuses(gameState.unlockedTools);
    const equipBonuses = gameState.finances?.equipment
      ? getActiveEquipmentBonuses(gameState.finances.equipment.loadout)
      : undefined;
    const equipBonus = equipBonuses?.observationConfidence ?? 0;

    const venueCountry = getObservationVenueCountry(gameState, activeMatch.fixtureId);
    const regionalAccuracy = getObservationRegionalAccuracy(gameState.scout, venueCountry, gameState.regionalKnowledge);
    for (const focus of activeMatch.focusSelections) {
      if (activeMatch.officialResult && !focus.phases.some(index => {
        const phase = activeMatch.phases[index];
        return index <= activeMatch.currentPhase && phase && hasOfficialFocusEvidence(phase, focus.playerId);
      })) continue;
      const player = updatedPlayers[focus.playerId];
      if (!player) continue;
      const existingObs = Object.values(gameState.observations).filter(
        (o) => o.playerId === focus.playerId
      );

      // Check for breakthrough BEFORE creating the observation
      const { isBreakthrough } = computeScoutingBreakthroughBonus(
        existingObs,
        focus.playerId,
        "liveMatch",
        focus.lens,
      );

      const observedPhases = focus.phases.filter(index => index >= 0 && index <= activeMatch.currentPhase);
      const observation = processFocusedObservations(
        rng,
        player,
        gameState.scout,
        activeMatch.phases,
        { ...focus, phases: observedPhases },
        "liveMatch",
        existingObs,
        regionalAccuracy,
      );
      observation.week = gameState.currentWeek;
      observation.season = gameState.currentSeason;
      observation.matchId = activeMatch.fixtureId;
      const roleEvent = observedPhases.flatMap(i => activeMatch.phases[i]?.events ?? []).find(e => e.playerId === player.id && e.rolePassage);
      if (roleEvent?.rolePassage) {
        observation.rolePassage = roleEvent.rolePassage;
        observation.notes.push(roleEvent.description);
      }

      // Generate breakthrough inbox message
      if (isBreakthrough) {
        breakthroughMessages.push({
          id: `breakthrough_${player.id}_s${gameState.currentSeason}w${gameState.currentWeek}`,
          week: gameState.currentWeek,
          season: gameState.currentSeason,
          type: "feedback",
          title: `Breakthrough: ${player.firstName} ${player.lastName}`,
          body: `By observing ${player.firstName} ${player.lastName} across multiple settings, you've gained deeper insight into their true ability. Your confidence in this player's assessment has broken through to a new level.`,
          read: false,
          actionRequired: false,
          relatedId: player.id,
        });
      }

      // Apply tool confidence bonus + equipment observation bonus to readings
      const confBoost = (toolBonuses.confidenceBonus ?? 0) + equipBonus;
      if (confBoost > 0) {
        observation.attributeReadings = observation.attributeReadings.map((r) => ({
          ...r,
          confidence: Math.min(1, r.confidence + confBoost),
        }));
      }

      // Behavioral trait reveal: check each event type in the phase for trait discovery
      const playerTraits = player.playerTraits ?? [];
      const revealed = new Set(player.playerTraitsRevealed ?? []);
      const unrevealed = playerTraits.filter((t) => !revealed.has(t));
      if (unrevealed.length > 0) {
        const eventTypes = new Set(
          observedPhases.flatMap(index =>
            activeMatch.phases[index].events
              .filter((e) => e.playerId === player.id)
              .map((e) => e.type)
          )
        );
        for (const eventType of eventTypes) {
          const traitResult = checkTraitReveal(rng, player, eventType as MatchEventType, gameState.scout);
          if (traitResult) {
            observation.revealedPlayerTrait = traitResult;
            revealed.add(traitResult);
            updatedPlayers[player.id] = {
              ...player,
              playerTraitsRevealed: [...revealed],
            };
            traitDiscoveries.push({
              playerName: `${player.firstName} ${player.lastName}`,
              trait: traitResult.replace(/([A-Z])/g, " $1").trim(),
            });
            break; // max one trait per observation
          }
        }
      }

      const presenceAdjustedObservation = applyRegionalPresenceToObservation(
        gameState,
        observation,
      );
      newObservations[presenceAdjustedObservation.id] = presenceAdjustedObservation;
    }

    const fixture = gameState.fixtures[activeMatch.fixtureId];
    if (!fixture || fixture.played) {
      set({ activeMatch: null, lastMatchResult: null, currentScreen: "dashboard" });
      return;
    }
    const homeClub = gameState.clubs[fixture.homeClubId];
    const awayClub = gameState.clubs[fixture.awayClubId];
    if (!homeClub || !awayClub) {
      set({ activeMatch: null, lastMatchResult: null, currentScreen: "dashboard" });
      return;
    }
    const official = activeMatch.officialResult ?? resolveOfficialFixture(gameState, fixture);
    const { playerRatings, homeGoals, awayGoals, officialEvents, ...matchFacts } = official;
    const matchCards = officialEvents.cards;
    // Attendance unlocks first-hand evidence. Both desks receive the same grades and stats.
    const attendedRatings = Object.fromEntries(Object.entries(playerRatings).map(([id, rating]) => {
      const focus = activeMatch.focusSelections.find(f => f.playerId === id);
      const witnessed = (focus?.phases ?? []).filter(i => i >= 0 && i <= activeMatch.currentPhase)
        .flatMap(i => activeMatch.phases[i]?.events ?? []);
      return [id, { ...rating, source: "attended" as const,
        witnessedStats: extractMatchStats(id, witnessed, rating.fixtureSide === "home" ? awayGoals : homeGoals) }];
    }));
    const updatedFixture: Fixture = {
      ...matchFacts, homeGoals, awayGoals, officialEvents, pendingWeeklyAccounting: true,
    };

    // Mark this fixture as interactively played so advanceWeek() won't re-queue it
    const alreadyPlayed = gameState.playedFixtures.includes(activeMatch.fixtureId);
    const updatedPlayedFixtures = alreadyPlayed
      ? gameState.playedFixtures
      : [...gameState.playedFixtures, activeMatch.fixtureId];

    let updatedGameState: GameState = {
      ...gameState,
      players: updatedPlayers,
      observations: newObservations,
      fixtures: { ...gameState.fixtures, [fixture.id]: updatedFixture },
      playedFixtures: updatedPlayedFixtures,
      activeFixtureWatch: undefined,
      inbox: [...gameState.inbox, ...breakthroughMessages],
    };

    // --- Data anomaly validation ---
    // When a data scout attends a match where a flagged player is observed,
    // validate/refute the anomaly using the live observations.
    let anyAnomalyValidated = false;
    if (
      gameState.scout.primarySpecialization === "data" &&
      gameState.anomalyFlags.length > 0
    ) {
      const uninvestigated = gameState.anomalyFlags.filter((a) => !a.investigated);
      const observedPlayerIds = new Set(
        activeMatch.focusSelections.map((f) => f.playerId),
      );

      let updatedAnomalyFlags = [...gameState.anomalyFlags];

      for (const anomaly of uninvestigated) {
        if (!observedPlayerIds.has(anomaly.playerId)) continue;

        const playerObs = Object.values(newObservations).filter(
          (o) => o.playerId === anomaly.playerId,
        );
        const player = gameState.players[anomaly.playerId];
        if (!player) continue;

        const result = validateAnomalyFromObservation(anomaly, player, playerObs);

        updatedAnomalyFlags = updatedAnomalyFlags.map((a) =>
          a.id === anomaly.id ? result.updatedAnomaly : a,
        );

        if (result.validated) anyAnomalyValidated = true;
      }

      updatedGameState = { ...updatedGameState, anomalyFlags: updatedAnomalyFlags };
    }

    // Determine where to navigate when the user dismisses the summary screen.
    // If this match was launched from the advanceWeek() gate (i.e., it was a
    // scheduled attendMatch activity), return to the calendar so the user can
    // click "Advance Week" again and either play the next pending match or
    // proceed with the week. Otherwise go to the dashboard as before.
    const wasScheduled = gameState.schedule.activities.some(
      (a) => a?.type === "attendMatch" && a.targetId === activeMatch.fixtureId,
    );
    const continueScreen: GameScreen = wasScheduled ? "calendar" : "dashboard";

    const booking = gameState.schedule.activities.find(a => a?.targetId === fixture.id && a.type === "attendMatch");
    const ground = booking?.observationGround ?? resolveActivityGround(gameState,
      { type: "attendMatch", targetId: fixture.id, description: "", slots: 1 });
    if (ground) {
      const sheet = buildOfficialFilmSheet(updatedFixture, attendedRatings, activeMatch.homeStarterIds ?? [], activeMatch.awayStarterIds ?? [], gameState.players);
      const cast = Object.keys(playerRatings).map(id => filmPlayer(onTeamSheet(gameState.players[id], activeMatch.matchPositions), gameState.clubs));
      const knownIds = new Set([...activeMatch.focusSelections.map(s => s.playerId), ...(gameState.watchlist ?? []),
        ...Object.values(newObservations).map(o => o.playerId), ...Object.values(gameState.reports ?? {}).map(r => r.playerId)]);
      const film = recordOfficialHighlights(sheet, ground, cast, knownIds, careerFilmVersion(gameState), gameState.playerPortraits);
      if (film.length) updatedGameState = { ...updatedGameState,
        fixtures: { ...updatedGameState.fixtures, [fixture.id]: { ...updatedFixture, attendedFilm: film } } };
    }

    updatedGameState = {
      ...updatedGameState,
      matchRatings: { ...updatedGameState.matchRatings, [fixture.id]: attendedRatings },
    };

    updatedGameState = recordOwnerFollowUps(gameState, updatedGameState);
    const subjectId = gameState.schedule.activities.find(a => a?.type === "attendMatch" && a.targetId === fixture.id)?.watchQuestionPlayerId;
    const open = subjectId && gameState.followUpQuestions?.[subjectId];
    if (subjectId && open) {
      // Recording a real observation above takes precedence. The receipt helper ignores duplicate fixture sources.
      updatedGameState = recordFollowUpReading(updatedGameState, subjectId, open.question, {
        sourceId: fixture.id, footballSourceId: fixture.id,
        season: gameState.currentSeason, week: gameState.currentWeek, observer: "You",
        place: homeClub.shortName + " v " + awayClub.shortName,
        detail: attendedRatings[subjectId]?.minutesPlayed
          ? "The player appeared. You recorded no passage that answered the question."
          : "The player did not play.",
      });
    }
    set({
      gameState: updatedGameState,
      activeMatch: null,
      lastMatchResult: {
        fixtureId: activeMatch.fixtureId,
        focusedPlayerIds: activeMatch.focusSelections.map((f) => f.playerId),
        homeGoals,
        awayGoals,
        continueScreen,
        traitDiscoveries: traitDiscoveries.length > 0 ? traitDiscoveries : undefined,
        playerRatings: attendedRatings,
        cardEvents: matchCards.length > 0 ? matchCards : undefined,
      },
      currentScreen: "matchSummary",
    });
    const committed = get();
    if (persistenceEnabled && committed.gameState === updatedGameState)
      queueGameplayAutosave(snapshotPersistedGameState(updatedGameState, committed.activeSession), set);

    useTutorialStore.getState().completeMilestone("completedMatch");

    // Regional aha moment: first match in a region where the scout has familiarity >= 20
    if (
      gameState.scout.primarySpecialization === "regional" &&
      !useTutorialStore.getState().completedSequences.has("ahaMoment:regional")
    ) {
      const fixtureLeague = gameState.leagues[fixture.leagueId];
      if (fixtureLeague) {
        const matchCountry = fixtureLeague.country;
        const hasRegionalFamiliarity = Object.values(gameState.subRegions).some(
          (sr) => sr.country === matchCountry && sr.familiarity >= 20,
        );
        if (hasRegionalFamiliarity) {
          useTutorialStore.getState().queueSequence("ahaMoment:regional");
        }
      }
    }

    // Data aha: first anomaly validated via live observation
    if (
      anyAnomalyValidated &&
      !useTutorialStore.getState().completedSequences.has("ahaMoment:data")
    ) {
      useTutorialStore.getState().queueSequence("ahaMoment:data");
    }
  },
  };
}
