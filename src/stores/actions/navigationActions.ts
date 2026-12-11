/**
 * Navigation & UI state actions extracted from gameStore.
 *
 * Handles screen navigation, selection state, comparison panel,
 * dismiss actions, and other lightweight UI-only actions.
 */
import { revealGamePortraits } from "@/engine/players/portraits/portraitRuntime";
import { queueGameplayAutosave, snapshotPersistedGameState } from "./persistGameplayAutosave";
import type { GetState, SetState } from "./types";
import type { GameScreen, PendingCalendarActivity } from "../gameStoreTypes";
import type { InboxMessage, Contact, HiddenIntel, GameState, WatchlistTag, Position, ShadowSquadRole } from "@/engine/core/types";
import { WATCHLIST_TAGS } from "@/engine/core/types";
import { acknowledgeProspectReturn, snapshotProspectPass } from "@/engine/reports/prospectReturns";
import { recordPrivateRating } from "@/lib/privateProspectRatings";
import type { PrivateRatingInput } from "@/types/privateProspectRating";
import { updateWatchlistMembership } from "@/lib/watchlistMembership";
import type { DashboardActionTarget } from "@/engine/dashboard/types";
import { createRNG } from "@/engine/rng";
import { getScoutHomeCountry } from "@/engine/world/travel";
import { getHiddenAttributeIntel } from "@/engine/network/contacts";
import { updateRichPresence } from "@/lib/steam/richPresence";
import {
  getResolvedContactIntel,
  knownScoutingIds,
  resolvePlayerEntity,
} from "@/lib/playerResolution";
import { useTutorialStore } from "@/stores/tutorialStore";
import { isGameScreenAllowedForBuild, resolveGameScreenForBuild } from "../gameScreenScope";
import {
  acknowledgeCareerMoment,
  suppressCareerMoment,
  suppressPendingCareerMoments,
} from "@/engine/career/careerMoments";

export function createNavigationActions(get: GetState, set: SetState) {
  const openScreen = (screen: GameScreen, requestedCareerMomentId?: string) => {
    const { gameState: gs, currentScreen, playerProfileOrigin } = get();
    const resolvedScreen = resolveGameScreenForBuild(screen, Boolean(gs));
    const prospectWorkspace = currentScreen === "watchlist" || currentScreen === "scoutedArchive"
      || currentScreen === "playerComparison" || currentScreen === "alumniDashboard";
    set({
      currentScreen: resolvedScreen,
      ...(resolvedScreen !== "reportHistory" && { requestedReportId: null }),
      justFiledReportId: null,
      ...(resolvedScreen !== "career" && { requestedClientWork: null, requestedCareerMomentId: null }),
      ...(resolvedScreen === "career" && requestedCareerMomentId && {
        requestedClientWork: null,
        requestedCareerMomentId,
      }),
      ...(resolvedScreen !== "scoutedArchive" && { requestedProspectView: "all" as const }),
      ...(resolvedScreen !== "alumniDashboard" && resolvedScreen !== "playerProfile" && { portfolioReturnView: null }),
      playerProfileOrigin: resolvedScreen !== "playerProfile" ? null
        : currentScreen === "playerProfile" ? playerProfileOrigin : prospectWorkspace ? currentScreen : null,
    });
    const activeMatch = get().activeMatch;
    let matchFixture: string | undefined;
    if (resolvedScreen === "match" && activeMatch && gs) {
      const fixture = gs.fixtures[activeMatch.fixtureId];
      if (fixture) {
        const home = gs.clubs[fixture.homeClubId]?.name ?? fixture.homeClubId;
        const away = gs.clubs[fixture.awayClubId]?.name ?? fixture.awayClubId;
        matchFixture = `${home} vs ${away}`;
      }
    }
    updateRichPresence(resolvedScreen, {
      currentCountry: gs?.countries?.[0],
      currentSeason: gs?.currentSeason,
      currentWeek: gs?.currentWeek,
      matchFixture,
      activeScenarioId: gs?.activeScenarioId,
    });

    if (gs) {
      const tut = useTutorialStore.getState();
      tut.recordScreenVisit(resolvedScreen, gs.guidedSessionRequested !== false);
      if (resolvedScreen === "dashboard") tut.completeMilestone("viewedDashboard");
      if (resolvedScreen === "calendar") tut.completeMilestone("openedCalendar");
    }
  };

  const calendarFocusLabel = (
    target: Extract<DashboardActionTarget, { screen: "calendar" }>,
  ): string => {
    const gameState = get().gameState;
    if (target.contactId) {
      const contactName = gameState?.contacts[target.contactId]?.name ?? "contact";
      return `Review planner for ${contactName}`;
    }
    if (target.playerId) {
      const player = gameState?.players[target.playerId] ?? gameState?.retiredPlayers?.[target.playerId];
      const playerName = player ? `${player.firstName} ${player.lastName}` : "player";
      return `Review planner for ${playerName}`;
    }
    return "Review planner";
  };

  const openDashboardTarget = (target: DashboardActionTarget) => {
    const focusCalendarActivity = target.screen === "calendar" && (target.playerId || target.contactId)
      ? {
          type: target.focusActivityType ?? (target.contactId ? "networkMeeting" : "followUpSession"),
          targetId: target.contactId ?? target.playerId!,
          label: calendarFocusLabel(target),
        }
      : null;

    set({
      pendingCalendarActivity: focusCalendarActivity,
      pendingNetworkContactId: target.screen === "network" ? target.contactId ?? null : null,
      pendingRivalOpportunityId: target.screen === "rivals" ? target.opportunityId ?? null : null,
      pendingInternationalCountry: target.screen === "internationalView" ? target.countryId ?? null : null,
    });

    if ("playerId" in target && target.playerId) {
      get().selectPlayer(target.playerId);
    }

    openScreen(target.screen);
  };

  const saveWatchlistEdit = (state: GameState) => {
    set({ gameState: state });
    queueGameplayAutosave(snapshotPersistedGameState(state, get().activeSession), set);
  };
  const trackedPlayer = (id: string) => {
    const state = get().gameState;
    if (!state) return null;
    const entity = resolvePlayerEntity(state, id);
    if (!entity || !state.watchlist.some((stored) =>
      stored === entity.playerId || stored === entity.unsignedYouth?.id)) return null;
    return { state, id: entity.playerId };
  };

  return {
    setScreen: (screen: GameScreen) => {
      openScreen(screen);
    },
    openDashboardTarget,

    dismissWeekSummary: () => {
      const continueScreen = get().lastWeekSummary?.continueScreen;
      set({ lastWeekSummary: null });
      if (continueScreen) {
        get().setScreen(continueScreen);
      }
    },
    dismissBatchSummary: () => set({ batchSummary: null }),

    setSelectedScenario: (id: string | null) => set({ selectedScenarioId: id }),
    dismissScenarioOutcome: () => set({
      scenarioOutcome: null,
      scenarioOutcomeScenarioId: null,
      scenarioProgress: null,
    }),
    dismissCelebration: () => set({ pendingCelebration: null }),
    acknowledgeCareerMoment: (momentId: string) => {
      const { gameState } = get();
      if (!gameState) return;
      set({
        gameState: {
          ...gameState,
          careerMoments: acknowledgeCareerMoment(
            gameState.careerMoments,
            momentId,
            { week: gameState.currentWeek, season: gameState.currentSeason },
          ),
        },
      });
    },
    suppressCareerMoments: (reason?: string) => {
      const { gameState } = get();
      if (!gameState?.careerMoments?.pending.length) return;
      set({
        gameState: {
          ...gameState,
          careerMoments: suppressPendingCareerMoments(
            gameState.careerMoments,
            { week: gameState.currentWeek, season: gameState.currentSeason },
            reason,
          ),
        },
      });
    },
    suppressCareerMoment: (momentId: string, reason?: string) => {
      const { gameState } = get();
      if (!gameState) return;
      set({
        gameState: {
          ...gameState,
          careerMoments: suppressCareerMoment(
            gameState.careerMoments,
            momentId,
            { week: gameState.currentWeek, season: gameState.currentSeason },
            reason,
          ),
        },
      });
    },
    dismissSeasonAwards: () => {
      const { gameState } = get();
      if (!gameState?.seasonAwardsData) return;
      set({
        gameState: {
          ...gameState,
          seasonAwardsData: undefined,
        },
      });
    },

    setPendingFixtureClubFilter: (filter: string | null) => set({ pendingFixtureClubFilter: filter }),
    setPendingCalendarActivity: (pending: PendingCalendarActivity | null) => set({ pendingCalendarActivity: pending }),
    setPendingNetworkContactId: (contactId: string | null) => set({ pendingNetworkContactId: contactId }),
    setPendingRivalOpportunityId: (opportunityId: string | null) => set({ pendingRivalOpportunityId: opportunityId }),
    setPendingInternationalCountry: (country: string | null) => set({ pendingInternationalCountry: country }),

    addToComparison: (reportId: string) => {
      const current = get().comparisonReportIds;
      if (current.includes(reportId) || current.length >= 3) return;
      set({ comparisonReportIds: [...current, reportId] });
    },
    removeFromComparison: (reportId: string) => {
      set({ comparisonReportIds: get().comparisonReportIds.filter((id) => id !== reportId) });
    },
    clearComparison: () => {
      set({ comparisonReportIds: [] });
    },

    selectPlayer: (playerId: string | null) => {
      const current = get();
      const nextState = playerId && current.gameState
        ? revealGamePortraits(current.gameState, [playerId], "selected")
        : current.gameState;
      set({ selectedPlayerId: playerId, gameState: nextState });
      if (nextState && nextState !== current.gameState) {
        queueGameplayAutosave(snapshotPersistedGameState(nextState, current.activeSession), set);
      }
    },
    openProspectBook: (view: "all" | "unassessed" | "lastVisit") => {
      set({ requestedProspectView: view });
      openScreen("scoutedArchive");
    },
    openCareerClientWork: (offerId?: string, playerId?: string) => {
      const state = get().gameState;
      if (!state || state.scout.primarySpecialization !== "youth" || state.scout.careerPath === "club") return;
      set({ requestedClientWork: { offerId, playerId }, requestedCareerMomentId: null });
      openScreen("career");
    },
    openCareerMomentArchive: (momentId: string) => {
      const state = get().gameState;
      if (!state?.careerMoments?.pending.some((moment) => moment.id === momentId)) return;
      get().acknowledgeCareerMoment(momentId);
      openScreen("career", state.scout.primarySpecialization === "youth" ? momentId : undefined);
    },
    clearCareerMomentArchiveRequest: () => set({ requestedCareerMomentId: null }),
    openFiledReport: (reportId: string) => {
      const state = get().gameState;
      if (!state || state.reports[reportId]?.scoutId !== state.scout.id) return;
      set({ requestedReportId: reportId });
      get().setScreen("reportHistory");
      if (get().currentScreen !== "reportHistory") set({ requestedReportId: null });
    },

    selectFixture: (fixtureId: string | null) => set({ selectedFixtureId: fixtureId }),

    tapNetworkForPlayer: (playerId: string) => {
      const state = get();
      if (!state.gameState) return null;
      const resolvedPlayer = resolvePlayerEntity(state.gameState, playerId);
      if (!resolvedPlayer || resolvedPlayer.isRetired) return null;

      const player = resolvedPlayer.player;
      const canonicalPlayerId = resolvedPlayer.playerId;

      const contacts = Object.values(state.gameState.contacts);
      if (contacts.length === 0) return null;

      const rng = createRNG(
        `${state.gameState.seed}-tapnet-${playerId}-${state.gameState.currentWeek}`,
      );

      let updatedIntel = { ...(state.gameState.contactIntel ?? {}) };
      const existingIntel = getResolvedContactIntel(state.gameState, canonicalPlayerId);
      let found = false;
      let usedContactId: string | null = null;
      let usedContactName: string | undefined;
      let resultTitle = "";
      let resultBody = "";
      const messages: InboxMessage[] = [];

      for (const contact of contacts) {
        const intel = getHiddenAttributeIntel(
          rng,
          contact,
          canonicalPlayerId,
          player,
          undefined,
          { week: state.gameState.currentWeek, season: state.gameState.currentSeason },
        );
        if (intel) {
          // Avoid duplicate intel for the same attribute
          const alreadyHas = existingIntel.some((e) => e.attribute === intel.attribute);
          if (!alreadyHas) {
            updatedIntel = {
              ...updatedIntel,
              [canonicalPlayerId]: [...(updatedIntel[canonicalPlayerId] ?? []), intel],
            };
            found = true;
            usedContactId = contact.id;
            usedContactName = contact.name;
            resultTitle = `Network Intel: ${player.firstName} ${player.lastName}`;
            resultBody = `Your contact ${contact.name} shared intel on ${player.firstName} ${player.lastName}: "${intel.hint}"`;
            messages.push({
              id: `tapnet-${canonicalPlayerId}-${contact.id}-w${state.gameState.currentWeek}`,
              week: state.gameState.currentWeek,
              season: state.gameState.currentSeason,
              type: "feedback" as const,
              title: resultTitle,
              body: resultBody,
              read: true, // Mark read — user sees it inline
              actionRequired: false,
              relatedId: canonicalPlayerId,
              relatedEntityType: "player" as const,
            });
            break; // One intel per tap
          }
        }
      }

      if (!found) {
        resultTitle = `Network Intel: ${player.firstName} ${player.lastName}`;
        resultBody = `You reached out to your contacts about ${player.firstName} ${player.lastName}, but nobody had new information to share right now. Try again after building stronger relationships.`;
        messages.push({
          id: `tapnet-noresult-${canonicalPlayerId}-w${state.gameState.currentWeek}`,
          week: state.gameState.currentWeek,
          season: state.gameState.currentSeason,
          type: "feedback" as const,
          title: resultTitle,
          body: resultBody,
          read: true,
          actionRequired: false,
        });
      }

      // --- Cost: fatigue +3 and relationship decay -2 on the used contact ---
      const updatedScout = {
        ...state.gameState.scout,
        fatigue: Math.min(100, state.gameState.scout.fatigue + 3),
      };
      const updatedContacts = { ...state.gameState.contacts };
      if (usedContactId && updatedContacts[usedContactId]) {
        const c = updatedContacts[usedContactId];
        updatedContacts[usedContactId] = {
          ...c,
          relationship: Math.max(0, c.relationship - 2),
          lastInteractionAt: {
            season: state.gameState.currentSeason,
            week: state.gameState.currentWeek,
          },
        };
      }

      set({
        gameState: {
          ...state.gameState,
          scout: updatedScout,
          contacts: updatedContacts,
          contactIntel: updatedIntel,
          inbox: [...state.gameState.inbox, ...messages],
        },
      });

      return { title: resultTitle, body: resultBody, contactName: usedContactName };
    },

    clearPlayerComparison: () => set({ comparisonPlayerIds: [] }),
    savePrivateProspectRating: (id: string, input: PrivateRatingInput) => {
      const state = get().gameState;
      if (!state) return false;
      const next = recordPrivateRating(state, id, input);
      if (!next) return false;
      if (next !== state) saveWatchlistEdit(next);
      return true;
    },
    setProspectDisposition: (id: string, disposition: "track" | "pass") => {
      const state = get().gameState;
      if (!state || (disposition !== "track" && disposition !== "pass")) return;
      const player = resolvePlayerEntity(state, id);
      if (!player) return;
      const known = knownScoutingIds(state);
      if (!known.has(player.playerId) && !known.has(player.unsignedYouth?.id ?? "")) return;
      const track = disposition === "track";
      const watched = state.watchlist.some(key => key === player.playerId || key === player.unsignedYouth?.id);
      const tag: WatchlistTag = track ? "track" : "passedForNow";
      if (watched === track && state.watchlistTags?.[player.playerId] === tag) return;
      const updated = updateWatchlistMembership(state, player, track);
      const changed = { ...updated, watchlistTags: { ...updated.watchlistTags, [player.playerId]: tag } };
      saveWatchlistEdit(track ? changed : snapshotProspectPass(changed, player.playerId));
    },
    resolveProspectReturn: (playerId: string, signalId: string, choice: "track" | "stand") => {
      const state = get().gameState;
      if (!state || get().weekSimulation || (choice !== "track" && choice !== "stand")) return;
      const next = acknowledgeProspectReturn(state, playerId, signalId, choice);
      if (next === state) return;
      const player = resolvePlayerEntity(next, playerId);
      if (!player || player.isRetired) return;
      if (choice === "stand") return saveWatchlistEdit(next);
      const tracked = updateWatchlistMembership(next, player, true);
      saveWatchlistEdit({ ...tracked, watchlistTags: { ...tracked.watchlistTags, [playerId]: "track" } });
    },
    toggleComparisonPlayer: (id: string) => {
      const { gameState, comparisonPlayerIds } = get();
      if (!gameState) return;
      const entity = resolvePlayerEntity(gameState, id);
      if (!entity) return;
      if (comparisonPlayerIds.includes(entity.playerId)) {
        set({ comparisonPlayerIds: comparisonPlayerIds.filter((item) => item !== entity.playerId) });
        return;
      }
      const known = knownScoutingIds(gameState);
      if (comparisonPlayerIds.length < 3 && (known.has(entity.playerId) || known.has(entity.unsignedYouth?.id ?? ""))) {
        set({ comparisonPlayerIds: [...comparisonPlayerIds, entity.playerId] });
      }
    },
    setWatchlistTag: (id: string, tag: WatchlistTag | null) => {
      const tracked = trackedPlayer(id);
      if (!tracked || (tag !== null && !WATCHLIST_TAGS.includes(tag))) return;
      const tags = { ...tracked.state.watchlistTags };
      if ((tags[tracked.id] ?? null) === tag) return;
      if (tag) tags[tracked.id] = tag;
      else delete tags[tracked.id];
      const changed = { ...tracked.state, watchlistTags: tags };
      saveWatchlistEdit(tag === "passedForNow" ? snapshotProspectPass(changed, tracked.id) : changed);
    },
    setWatchlistNote: (id: string, text: string) => {
      const tracked = trackedPlayer(id);
      if (!tracked) return;
      const note = text.trim().slice(0, 2000);
      const notes = { ...tracked.state.watchlistNotes };
      if ((notes[tracked.id] ?? "") === note) return;
      if (note) notes[tracked.id] = note;
      else delete notes[tracked.id];
      saveWatchlistEdit({ ...tracked.state, watchlistNotes: notes });
    },
    setShadowSquadPlayer: (position: Position, role: ShadowSquadRole, id: string | null) => {
      const state = get().gameState;
      if (!state) return;
      const player = id ? resolvePlayerEntity(state, id) : null;
      if (id && (!player || !trackedPlayer(id) || player.player.position !== position
        || player.isRetired)) return;
      const choices = { ...state.shadowSquad?.[position] };
      if ((choices[role] ?? null) === (player?.playerId ?? null)) return;
      if (player) {
        const otherRole = role === "cover" ? "firstChoice" : "cover";
        if (choices[otherRole] === player.playerId) delete choices[otherRole];
        choices[role] = player.playerId;
      } else {
        delete choices[role];
      }
      const shadowSquad = { ...state.shadowSquad };
      if (choices.firstChoice || choices.cover) shadowSquad[position] = choices;
      else delete shadowSquad[position];
      saveWatchlistEdit({ ...state, shadowSquad });
    },
    toggleWatchlist: (playerId: string) => {
      const { gameState } = get();
      if (!gameState) return;
      const entity = resolvePlayerEntity(gameState, playerId);
      if (!entity) return;
      const canonicalPlayerId = entity.playerId;
      const matches = (id: string) => id === canonicalPlayerId || id === entity.unsignedYouth?.id;
      const idx = gameState.watchlist.findIndex(matches);
      if (idx < 0 && !isGameScreenAllowedForBuild("playerDatabase")) {
        const known = knownScoutingIds(gameState);
        const youth = entity.unsignedYouth;
        const localLead = youth && youth.country === getScoutHomeCountry(gameState.scout) && youth.visibility >= 30;
        if (!known.has(canonicalPlayerId) && !known.has(youth?.id ?? "") && !localLead) return;
      }
      const nextState = updateWatchlistMembership(gameState, entity, idx < 0);
      set({ gameState: nextState });
      queueGameplayAutosave(snapshotPersistedGameState(nextState, get().activeSession), set);
    },
  };
}
