import { fieldworkWritesEnabled } from "@/lib/fieldworkRollout";
import { recordFollowUpReading, recordOwnerFollowUps } from "@/engine/observation/followUpQuestions";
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
import type { NonScoringShot } from "@/engine/match/causalFixture";
import { generateMatchPhases } from "@/engine/match/phases";
import { rolePassageAnswers } from "@/engine/match/rolePassages";
import { hasOfficialFocusEvidence } from "@/engine/match/officialPassages";
import { isFieldArea, type FieldArea } from "@/engine/fieldwork/areas";
import { officialLineup, witnessOfficialSpell } from "@/engine/match/officialFieldwork";
import { validOfficialReading, type OfficialScoutReading, type OfficialFieldworkProgress } from "@/engine/match/officialFieldworkTypes";
import { recentFieldworkProblems, recordFieldworkExposure } from "@/engine/fieldwork/history";
import type { GameStoreState } from "../gameStoreTypes";
import { getAttendableFixture } from "@/engine/world/fixtures";
import { continentalVisitRestriction, CONTINENTAL_MATCH_DAY } from "@/engine/world/continentalCompetition";
import { extractMatchStats } from "@/engine/match/ratings";
import { allowsReservationFocus, ownerReturnFixtureDay } from "@/engine/observation/returnWatchDecision";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { processFocusedObservations } from "@/engine/match/focus";
import { computeScoutingBreakthroughBonus } from "@/engine/scout/perception";
import { getActiveToolBonuses } from "@/engine/tools/unlockables";
import { ownsRecordingKit } from "@/engine/finance/colleagueFilm";
import { officialRecordingJournal } from "@/engine/match/officialFieldworkJournal";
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
  type Active = NonNullable<GameStoreState["activeMatch"]>;
  function watchState(match: Active): NonNullable<GameState["activeFixtureWatch"]> {
    const { fixtureId, currentPhase, focusSelections, fieldwork } = match;
    const resolutionRules = match.officialResult?.resolutionRules;
    return {
      fixtureId, currentPhase, focusSelections,
      ...(fieldwork && { fieldwork }),
      ...(resolutionRules && { resolutionRules }),
      ...(match.commentaryOnly && { commentaryOnly: true, commentaryTargetId: match.commentaryTargetId ?? null }),
    };
  }
  function commit(game: GameState, match: Active, open = false) {
    const current = get();
    const next = { ...game, activeObservationSession: current.activeSession, activeFixtureWatch: watchState(match) };
    set({ activeMatch: match, gameState: next, ...(open && {currentScreen: "match" as const}) });
    if (persistenceEnabled) queueGameplayAutosave(next, set, match.fieldwork ? current.gameState ?? undefined : undefined);
  }
  function reveal(game: GameState, match: Active, prior: OfficialFieldworkProgress, subjectId: string | null, open = false) {
    const i = match.currentPhase;
    const recent = subjectId ? [] : recentFieldworkProblems(game, undefined, match.fixtureId);
    const seenHere = prior.spells.flatMap(spell => spell.accounts.flatMap(fact => fact.problemId ? [fact.problemId] : []));
    const spell = witnessOfficialSpell(match.fixtureId, i, match.phases[i], subjectId, game.players, new Set(recent), prior.nextArea, seenHere);
    const fieldwork = {...prior, nextSubjectId: subjectId, spells:[...prior.spells, spell]};
    let next = recordFieldworkExposure(game,{sourceId:match.fixtureId});
    for (const account of spell.accounts) {
      if (account.problemId) next = recordFieldworkExposure(next, {sourceId:match.fixtureId,
        problemId:account.problemId, subjectIds:account.people.map(person => person.id)});
    }
    commit(next, {...match, fieldwork}, open);
  }
  function chooseMatchVantage(playerId: string | null, lens: LensType = "general", area?: FieldArea) {
    const {gameState,activeMatch} = get();
    if (!gameState || !activeMatch) return;
    if (activeMatch.commentaryOnly) {
      const lineup=officialLineup(activeMatch.homeStarterIds ?? [],activeMatch.awayStarterIds ?? [],activeMatch.phases,activeMatch.currentPhase);
      if (area || (playerId && !lineup.home.has(playerId) && !lineup.away.has(playerId))) return;
      if (activeMatch.commentaryTargetId !== playerId) commit(gameState,{...activeMatch,commentaryTargetId:playerId});
      return;
    }
    if (!activeMatch.fieldwork) return;
    const lineup = officialLineup(activeMatch.homeStarterIds ?? [],activeMatch.awayStarterIds ?? [],activeMatch.phases,activeMatch.currentPhase);
    if (playerId && !lineup.home.has(playerId) && !lineup.away.has(playerId)) return;
    if (area !== undefined && (!isFieldArea(area) || playerId !== null)) return;
    const previous = activeMatch.focusSelections.find(s => s.playerId === playerId);
    if (!activeMatch.fieldwork.waitingFor && activeMatch.fieldwork.nextArea === area && activeMatch.fieldwork.nextSubjectId === playerId && (!playerId || previous?.lens === lens)) return;
    const focusSelections = playerId ? [...activeMatch.focusSelections.filter(s => s.playerId !== playerId),
      {playerId, lens, phases:previous?.phases ?? []}].slice(-3) : activeMatch.focusSelections;
    const next = playerId ? revealGamePortraits(gameState, [playerId], "observed") : gameState;
    commit(next, {...activeMatch, focusSelections, fieldwork:{...activeMatch.fieldwork,waitingFor:undefined,nextSubjectId:playerId,nextArea:area}});
    if (playerId) {
      useTutorialStore.getState().checkAutoAdvance("playerFocused");
      useTutorialStore.getState().completeMilestone("focusedPlayer");
    }
  }
  return {
    chooseMatchVantage,
    interpretMatchMark: (sourceId:string, reading:OfficialScoutReading) => {
      const {gameState,activeMatch} = get();
      const fw = activeMatch?.fieldwork;
      if (!gameState || !activeMatch || !fw?.marks.includes(sourceId) || !validOfficialReading(reading)) return;
      const normalized = {reaction:reading.reaction,note:reading.note.trim(),nextTest:reading.nextTest.trim()};
      const old = fw.readings?.[sourceId];
      if (old?.reaction === normalized.reaction && old.note === normalized.note && old.nextTest === normalized.nextTest) return;
      const readings={...fw.readings,[sourceId]:normalized};
      const facts=fw.spells.flatMap(s => s.accounts).filter(a => fw.marks.includes(a.id));
      if (facts.find(a => a.id === sourceId)?.publicSheet) {
        commit(gameState, {...activeMatch,fieldwork:{...fw,readings}});
        return;
      }
      const subject=facts.find(a => a.id === sourceId)?.playerId;
      const id="fieldmark/" + activeMatch.fixtureId + "/" + subject;
      const file=gameState.observations[id];
      if (!file) return;
      const notes=facts.filter(a => !a.publicSheet && a.playerId === subject).flatMap(a => {
        const value=readings[a.id];
        return [a.minute + "′ · " + a.playerName + " · " + a.detail,...(value?.note ? ["Your reading · " + value.note] : []),
          ...(value?.nextTest ? ["Next visit · " + value.nextTest] : [])];
      });
      commit({...gameState,observations:{...gameState.observations,[id]:{...file,notes}}},
        {...activeMatch,fieldwork:{...fw,readings}});
    },
    undoMatchMark: (sourceId: string) => {
      const {gameState, activeMatch}=get();
      const fw=activeMatch?.fieldwork;
      if (!gameState || !activeMatch || !fw?.marks.includes(sourceId)) return;
      const accounts=fw.spells.flatMap(spell => spell.accounts.map(fact => ({fact,phase:spell.index})));
      const fact=accounts.find(a => a.fact.id === sourceId)?.fact;
      if (!fact) return;
      if (fact.publicSheet) {
        if (Object.values(gameState.reports).some(r => r.publicMatchSheet?.some(entry => entry.factId === sourceId))) return;
        const readings={...fw.readings};
        delete readings[sourceId];
        commit(gameState,{...activeMatch,fieldwork:{...fw,marks:fw.marks.filter(id=>id!==sourceId),readings}});
        return;
      }
      const id="fieldmark/" + activeMatch.fixtureId + "/" + fact.playerId;
      if (Object.values(gameState.reports).some(r => r.evidenceObservationIds?.includes(id))) return;
      const marks=fw.marks.filter(mark => mark !== sourceId);
      const readings={...fw.readings};
      delete readings[sourceId];
      const others=accounts.filter(row => marks.includes(row.fact.id) && !row.fact.publicSheet && row.fact.playerId === fact.playerId);
      const observations={...gameState.observations};
      if (!others.length) delete observations[id];
      else if (observations[id]) {
        const notes=others.flatMap(({fact:f}) => {
          const read=readings[f.id];
          return [f.minute + "′ · " + f.playerName + " · " + f.detail,...(read?.note ? ["Your reading · " + read.note] : []),
            ...(read?.nextTest ? ["Next visit · " + read.nextTest] : [])];
        });
        const role=others.filter(({fact:f})=>f.vantage==="actor").flatMap(({fact:f,phase})=>{
          const e=activeMatch.phases[phase]?.events[f.eventIndex];
          return e?.rolePassage && e.minute===f.minute && e.playerId===f.playerId && e.rolePassage.fieldwork?.problemId===f.problemId ? [e.rolePassage] : [];
        }).at(-1);
        observations[id]={...observations[id],fieldworkMarkIds:others.map(o=>o.fact.id),notes,rolePassage:role};
      }
      commit({...gameState,observations},{...activeMatch,fieldwork:{...fw,marks,readings}});
    },
    markMatchAccount: (sourceId: string) => {
      const {gameState, activeMatch} = get();
      const fw = activeMatch?.fieldwork;
      if (!activeMatch || !gameState || !fw || fw.marks.includes(sourceId)) return;
      // A review may file an already witnessed account. The model rejects future and hidden vantages.
      const account = fw.spells.flatMap(s => s.accounts).find(a => a.id === sourceId);
      if (!account) return;
      if (account.publicSheet) {
        commit(gameState,{...activeMatch,fieldwork:{...fw,marks:[...fw.marks,sourceId]}});
        return;
      }
      const id = "fieldmark/" + activeMatch.fixtureId + "/" + account.playerId;
      const existing = gameState.observations[id];
      const spell = fw.spells.find(s => s.accounts.some(a => a.id === sourceId))!;
      const source = activeMatch.phases[spell.index]?.events[account.eventIndex];
      const specific = account.vantage === "actor" && source?.playerId === account.playerId && source.minute === account.minute
        && source.rolePassage?.fieldwork?.problemId === account.problemId ? source.rolePassage : undefined;
      const observation = applyRegionalPresenceToObservation(gameState, {
        id, playerId:account.playerId, scoutId:gameState.scout.id, week:gameState.currentWeek, season:gameState.currentSeason,
        context:"liveMatch", matchId:activeMatch.fixtureId, watchSourceId:activeMatch.fixtureId, attributeReadings:[],
        fieldworkMarkIds:[...(existing?.fieldworkMarkIds ?? []),sourceId],
        notes:[...(existing?.notes ?? []),account.minute + "′ · " + account.playerName + " · " + account.detail], flaggedMoments:[],
        ...(specific || existing?.rolePassage ? {rolePassage:specific ?? existing?.rolePassage} : {}),
      });
      const next = {...gameState, observations:{...gameState.observations,[id]:observation}};
      commit(next, {...activeMatch,fieldwork:{...fw,marks:[...fw.marks,sourceId]}});
    },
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
      if (alreadyScheduled.watchQuestionPlayerId === watchQuestionPlayerId && alreadyScheduled.attendPersonally) return true;
      const activities = gameState.schedule.activities.map(a => a?.type === "attendMatch" && a.targetId === fixtureId
        ? {...a,watchQuestionPlayerId,attendPersonally:true as const} : a);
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
      attendPersonally: true,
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
    if (gameState.finances?.ordinaryFixtureBookings?.some(b => b.eventId === fixtureId && b.mode !== "coAttend")) return;
    if (get().activeMatch && get().activeMatch!.fixtureId !== fixtureId) return;

    if (!gameState.clubs[fixture.homeClubId] || !gameState.clubs[fixture.awayClubId]) return;
    const openShots: NonScoringShot[] = [];
    const official = resolveOfficialFixture(gameState, fixture, { recordOpenShot: shot => openShots.push(shot) });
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
      official: { ...official.officialEvents, scorers: official.scorers ?? [], ratings: official.playerRatings,
        ...(official.resolutionRules && { openShots }) },
    });

    const resume = gameState.activeFixtureWatch?.fixtureId === fixtureId ? gameState.activeFixtureWatch : undefined;
    const currentPhase = Math.max(0, Math.min(phases.length - 1, Math.trunc(resume?.currentPhase ?? 0)));
    const call = gameState.finances?.seniorScoutingCall;
    const booked = gameState.schedule.activities.find(a => a?.type === "attendMatch" && a.targetId === fixtureId);
    const requested = booked?.watchQuestionPlayerId ?? (call && !call.closed && booked &&
      (booked.seniorCallId === call.id || seniorCallId === call.id) && call.fixtureIds.includes(fixtureId) ? call.playerId : undefined);
    const selected = requested && [...homePlayers,...awayPlayers].some(p => p.id === requested) ? requested : null;
    const focusSelections = resume?.focusSelections ?? (selected ? [{playerId:selected, lens:"general" as const, phases:[0]}] : []);
    const match: Active = {fixtureId, officialResult:official, matchPositions,
      homeStarterIds:homePlayers.map(p => p.id), awayStarterIds:awayPlayers.map(p => p.id), phases,currentPhase,focusSelections};
    if (resume?.commentaryOnly || (!resume?.fieldwork && !fieldworkWritesEnabled())) {
      commit(gameState,{...match,commentaryOnly:true,commentaryTargetId:resume?.commentaryOnly ? resume.commentaryTargetId ?? null : selected},true);
      return;
    }
    if (resume) {
      const recovered = resume.fieldwork ?? {version:1 as const, fixtureId, recovered:true as const,
        nextSubjectId:resume.focusSelections.at(-1)?.playerId ?? null, marks:[],
        spells:[{index:currentPhase,start:phases[currentPhase].minute,end:phases[currentPhase].endMinute ?? phases[currentPhase].minute,subjectId:null,accounts:[]}]};
      commit(gameState,{...match, fieldwork:recovered},true);
      return;
    }
    reveal(gameState, match, {version:1,fixtureId,nextSubjectId:selected,spells:[],marks:[],
      ...(ownsRecordingKit(gameState) && {recordedForStaff:true}), ...(requested && !selected && {waitingFor:requested})},selected,true);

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
    if (activeMatch.fieldwork) {
      const requested = activeMatch.fieldwork.nextSubjectId ?? activeMatch.fieldwork.waitingFor;
      const lineup = officialLineup(activeMatch.homeStarterIds ?? [], activeMatch.awayStarterIds ?? [],
        activeMatch.phases, activeMatch.currentPhase);
      const subjectId = requested && (lineup.home.has(requested) || lineup.away.has(requested)) ? requested : null;
      const focusSelections = activeMatch.focusSelections.map(f => f.playerId === subjectId && !f.phases.includes(currentPhase)
        ? {...f, phases:[...f.phases,currentPhase]} : f);
      if (subjectId && !focusSelections.some(f => f.playerId === subjectId)) {
        if (focusSelections.length === 3) focusSelections.shift();
        focusSelections.push({playerId:subjectId,lens:"general",phases:[currentPhase]});
      }
      const prior = subjectId && activeMatch.fieldwork.waitingFor ? {...activeMatch.fieldwork,waitingFor:undefined} : activeMatch.fieldwork;
      reveal(gameState,{...activeMatch, currentPhase, focusSelections},prior,subjectId);
      return;
    }
    if (activeMatch.commentaryOnly) {
      const subjectId=activeMatch.commentaryTargetId;
      const lineup=officialLineup(activeMatch.homeStarterIds ?? [],activeMatch.awayStarterIds ?? [],activeMatch.phases,activeMatch.currentPhase);
      if (!subjectId || (!lineup.home.has(subjectId) && !lineup.away.has(subjectId))) {
        commit(gameState,{...activeMatch,currentPhase,commentaryTargetId:null});
        return;
      }
      const existing=activeMatch.focusSelections.find(s=>s.playerId===subjectId);
      const focus={playerId:subjectId,lens:existing?.lens ?? "general" as const,phases:[...(existing?.phases ?? []),currentPhase]};
      commit(gameState,{...activeMatch,currentPhase,focusSelections:[...activeMatch.focusSelections.filter(s=>s.playerId!==subjectId),focus]});
      return;
    }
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
    set({ activeMatch: next, gameState: { ...gameState, activeFixtureWatch: watchState(next) } });
  },

  setFocus: (playerId: string, lens: LensType) => {
    const { activeMatch } = get();
    if (!activeMatch || (activeMatch.officialResult && !activeMatch.officialResult.playerRatings[playerId])) return;
    if (activeMatch.fieldwork || activeMatch.commentaryOnly) { chooseMatchVantage(playerId,lens); return; }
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
      const nextState = { ...revealed, activeFixtureWatch: watchState(current.activeMatch) };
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

    const fw = activeMatch.fieldwork;
    const files = new Map<string, {playerId:string; lens:LensType; phases:number[]}>();
    for (const spell of fw?.spells ?? []) {
      if (!spell.subjectId || !spell.accounts.some(a => a.playerId === spell.subjectId && a.vantage !== "wide")) continue;
      const previous = files.get(spell.subjectId);
      if (previous) previous.phases.push(spell.index);
      else files.set(spell.subjectId, {playerId:spell.subjectId, lens:activeMatch.focusSelections.find(f => f.playerId === spell.subjectId)?.lens ?? "general", phases:[spell.index]});
    }
    const focused = fw ? [...files.values()] : activeMatch.focusSelections;
    // Build personal estimates only from events the committed perspective actually admitted.
    const seenPhases = fw ? activeMatch.phases.map((phase,index) => {
      const spell = fw.spells.find(s => s.index === index);
      const events = (spell?.accounts ?? []).filter(a => a.vantage === "actor" && a.playerId === spell?.subjectId)
        .flatMap(a => {
          const source = phase.events[a.eventIndex];
          // A recompiled or changed historical row must never become new evidence behind an older citation.
          if (!source || source.minute !== a.minute || source.playerId !== a.playerId
            || source.rolePassage?.fieldwork?.problemId !== a.problemId) return [];
          return [{...source,description:a.minute + "′ · " + a.playerName + " · " + a.detail}];
        });
      return {...phase, events, involvedPlayerIds:[...new Set(events.map(e => e.playerId))],
        observableAttributes:[...new Set(events.flatMap(e => e.attributesRevealed))]};
    }) : activeMatch.commentaryOnly ? activeMatch.phases.map((phase,index) => {
      const watched=activeMatch.focusSelections.filter(s=>s.phases.includes(index)).map(s=>s.playerId);
      const events=phase.events.filter(e => watched.includes(e.playerId) && e.rolePassage && !e.rolePassage.fieldwork);
      return {...phase,events,involvedPlayerIds:events.map(e=>e.playerId),observableAttributes:events.flatMap(e=>e.attributesRevealed)};
    }) : activeMatch.phases;
    const venueCountry = getObservationVenueCountry(gameState, activeMatch.fixtureId);
    const regionalAccuracy = getObservationRegionalAccuracy(gameState.scout, venueCountry, gameState.regionalKnowledge);
    for (const focus of focused) {
      if (activeMatch.officialResult && !focus.phases.some(index => {
        const phase = seenPhases[index];
        return index <= activeMatch.currentPhase && phase && hasOfficialFocusEvidence(phase, focus.playerId);
      })) continue;
      const player = updatedPlayers[focus.playerId];
      if (!player) continue;
      const existingObs = Object.values(gameState.observations).filter(
        (o) => o.playerId === focus.playerId && o.matchId !== activeMatch.fixtureId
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
        seenPhases,
        { ...focus, phases: observedPhases },
        "liveMatch",
        existingObs,
        regionalAccuracy,
      );
      observation.week = gameState.currentWeek;
      observation.season = gameState.currentSeason;
      observation.matchId = activeMatch.fixtureId;
      const observedEvents = observedPhases.flatMap(i => seenPhases[i]?.events ?? []);
      const remit = gameState.followUpQuestions?.[player.id]?.question;
      const roleEvents = observedEvents.filter(e => e.playerId === player.id && e.rolePassage);
      const roleEvent = roleEvents.find(e => remit && rolePassageAnswers(e.rolePassage!,remit)) ?? roleEvents[0];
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
            seenPhases[index].events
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

      // Multiple marks and a sustained personal watch are one physical visit for confidence and reporting.
      const markedFile = gameState.observations["fieldmark/" + activeMatch.fixtureId + "/" + player.id];
      if (markedFile) {
        observation.id = markedFile.id;
        observation.fieldworkMarkIds = markedFile.fieldworkMarkIds;
        observation.watchSourceId = activeMatch.fixtureId;
        observation.notes = [...new Set([...markedFile.notes, ...observation.notes])];
        const markedRole = markedFile.rolePassage;
        if (markedRole && (!observation.rolePassage || !remit || rolePassageAnswers(markedRole,remit))) observation.rolePassage = markedRole;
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
      const focus = focused.find(f => f.playerId === id);
      const witnessed = (focus?.phases ?? []).filter(i => i >= 0 && i <= activeMatch.currentPhase)
        .flatMap(i => seenPhases[i]?.events ?? []);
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
        Object.values(newObservations).filter(o => o.matchId === activeMatch.fixtureId).map(o => o.playerId),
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

    if (activeMatch.fieldwork) {
      const {version,fixtureId,spells,marks,recordedForStaff,readings} = activeMatch.fieldwork;
      updatedGameState = {...updatedGameState, fixtures:{...updatedGameState.fixtures,
        [fixtureId]:{...updatedFixture,fieldworkAccount:{version,fixtureId,spells,marks,recordedForStaff,readings}}}};
      if (recordedForStaff && marks.length) {
        const entry=officialRecordingJournal(updatedGameState,activeMatch.fieldwork);
        if (entry.eyeTestMarks?.length) updatedGameState={...updatedGameState,reflectionJournal:{...updatedGameState.reflectionJournal,[entry.id]:entry}};
      }
    }
    updatedGameState = {
      ...updatedGameState,
      matchRatings: { ...updatedGameState.matchRatings, [fixture.id]: attendedRatings },
    };

    const prior = fw?.marks.length ? {...gameState, observations:Object.fromEntries(Object.entries(gameState.observations)
      .filter(([,o]) => o.matchId !== activeMatch.fixtureId))} : gameState;
    updatedGameState = recordOwnerFollowUps(prior, updatedGameState);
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
        focusedPlayerIds: [...new Set(Object.values(newObservations).filter(o => o.matchId === fixture.id).map(o => o.playerId))],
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
      queueGameplayAutosave(snapshotPersistedGameState(updatedGameState, committed.activeSession), set, activeMatch.fieldwork ? gameState : undefined);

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
