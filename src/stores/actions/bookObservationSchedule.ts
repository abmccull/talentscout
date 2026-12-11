import type { Activity, GameState, Player, UnsignedYouth, WeekSchedule } from "@/engine/core/types";
import type { GroundSnapshot } from "@/engine/world/observationGrounds";
import { createLoanSelectionPriorityIndex } from "@/engine/world/loans";
import { positionGroup } from "@/engine/match/simulatedEvents";
import { selectStartingXI } from "@/engine/match/selectStartingXI";
import { createRNG } from "@/engine/rng";
import { withActivityGround } from "@/engine/world/observationBooking";
import { getGroundClubId } from "@/engine/world/observationGrounds";
import { normalizeCountryKey } from "@/lib/country";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { findEyeTestSourceMark, getReturnMatchOpponents, suggestedReturnMatch } from "@/engine/observation/eyeTestFollowUp";
import { bookFieldVisitNames } from "./fieldVisitRoster";
import { buildTournamentPitchPlan } from "@/engine/fieldwork/tournament";
import { alreadyHandedOff } from "@/engine/finance/fieldFixtureHandoff";
import { clubForOfficialFixture } from "@/engine/world/continentalCompetition";
import { isSchoolMatchProspect } from "@/engine/world/schoolMatch";

function returnTeam(players: readonly Player[], places: number, needsKeeper: boolean) {
  const keeper = needsKeeper ? players.find(player => player.position === "GK") : undefined;
  const outfield = players.filter(player => player.position !== "GK").slice(0, places - Number(needsKeeper));
  return keeper ? [...outfield, keeper] : outfield;
}

function bookReturnTeams(state: GameState, activity: Activity) {
  const booking = activity.eyeTestFollowUp;
  const ground = activity.observationGround;
  if ((!booking && !activity.fieldVisitReturn) || !ground || !activity.targetId) return;
  const target = resolvePlayerEntity(state, activity.targetId)?.player;
  if (!target) return;
  const source = booking && findEyeTestSourceMark(state, target.id, booking.markId);
  if (booking && !source) return;
  const match = booking ? booking.match ?? suggestedReturnMatch(booking.condition) : activity.fieldVisitReturn!.match;
  const priorVisitId = activity.fieldworkPlanId ?? activity.fieldVisitReturn?.sourceSessionId;
  const priorVisit = priorVisitId ? state.reflectionJournal?.[priorVisitId]?.eyeTestFollowUp : undefined;
  const opponent = getReturnMatchOpponents(state, target.id, booking?.markId, {
    previousOpponent: priorVisit?.playerId === target.id ? priorVisit.opponent?.clubId : undefined,
  })[match];
  if (!opponent) return;
  const awayClub = state.clubs[opponent.clubId];
  const oldOpponents = new Set(source?.opposingIds);
  const rng = createRNG([state.seed, ground.pitchId, ground.season, ground.week, ground.day, opponent.clubId].join("/"));
  const clubPlayers = (clubId: string) => {
    const club = state.clubs[clubId];
    return club ? [...new Set([...(club.academyPlayerIds ?? []), ...club.playerIds])]
      .map(id => state.players[id]).filter(player => player?.clubId === clubId && !player.injured) : [];
  };
  const byAge = (a: Player, b: Player) => Math.abs(a.age - target.age) - Math.abs(b.age - target.age);
  const away = rng.shuffle(clubPlayers(awayClub.id)).sort((a, b) =>
    Number(oldOpponents.has(a.id)) - Number(oldOpponents.has(b.id)) || byAge(a, b));
  const peers = Object.values(state.unsignedYouth).filter(youth => !youth.retired && !youth.placed
    && !youth.player.injured && normalizeCountryKey(youth.country) === ground.country
    && youth.player.clubId !== awayClub.id).map(youth => youth.player);
  const home = [target, ...rng.shuffle(clubPlayers(target.clubId)).sort(byAge), ...rng.shuffle(peers).sort(byAge)];
  const uniqueHome = [...new Map(home.map(player => [player.id, player])).values()];
  const needsKeeper = ground.setting !== "street" && ground.playersPerSide >= 4;
  const roster = [...returnTeam(uniqueHome, ground.playersPerSide, needsKeeper), ...returnTeam(away, ground.playersPerSide, needsKeeper)];
  return { groundRoster: roster.map(player => player.id), returnOpponent: opponent };
}

/** A local school plays one visiting catchment. Revisiting its pitch can bring back the same home players. */
function schoolMatchEntrants(state: GameState, ground: GroundSnapshot, youth: UnsignedYouth[]) {
  const home = ground.subRegionId;
  const visiting = [...new Set(youth.map(player => player.regionId))].filter(region => region !== home).sort();
  const fixture = createRNG([state.seed, ground.groundId, ground.season, ground.week, "school-opponent"].join("/"));
  const away = visiting.length ? fixture.pick(visiting) : undefined;
  const team = (region: string | undefined) => {
    if (!region) return [];
    // A school has a stable group within its catchment. The matchday squad rotates with availability.
    const places = ground.playersPerSide + 3;
    const roster = youth.filter(y => y.regionId === region);
    const group = createRNG([state.seed, ground.groundId, region, ground.season, "school-squad"].join("/"))
      .shuffle(roster).slice(0, places);
    return fixture.shuffle(group).slice(0, ground.playersPerSide);
  };
  return [...team(home), ...team(away)];
}

function settlePlayers(state: GameState, activity: Activity, alreadyPlaying?: ReadonlySet<string>): Pick<Activity, "groundRoster" | "hostIntroductions"> {
  const ground = activity.observationGround!;
  const fixture = activity.targetId ? state.fixtures?.[activity.targetId] : undefined;
  if (fixture) {
    const recorded = Object.keys(state.matchRatings?.[fixture.id] ?? {});
    if (recorded.length) return { groundRoster: recorded };
    if (fixture.played) return { groundRoster: [] };
    const loanPriorities = createLoanSelectionPriorityIndex(state.activeLoans ?? []);
    const groundRoster = [fixture.homeClubId, fixture.awayClubId].flatMap(id => {
      const club = state.clubs?.[id];
      return club ? selectStartingXI(clubForOfficialFixture(club, fixture, state.continentalCompetitions),
        state.players, state.disciplinaryRecords, loanPriorities, state.managerProfiles?.[id]).map(p => p.id) : [];
    });
    return { groundRoster };
  }

  const competition = activity.targetId ? state.youthTournaments?.[activity.targetId] : undefined;
  const countries = new Set((competition?.participantCountries ?? [ground.country]).map(normalizeCountryKey));
  const rng = createRNG([state.seed, ground.pitchId, ground.season, ground.week, ground.day, competition?.id ?? activity.type].join(":"));
  const youth = Object.values(state.unsignedYouth ?? {}).filter(y => !y.retired && !y.placed
    && (!competition || (!y.player.injured && (!competition.ageGroup || y.player.age <= competition.ageGroup)))
    && !alreadyPlaying?.has(y.player.id)
    && (!activity.staffReferralWatch || !y.player.injured)
    && countries.has(normalizeCountryKey(y.country))
    && y.sourceLeagueId === competition?.sourceLeagueId && (!y.sourceLeagueId || y.generatedSeason === ground.season)
    && (activity.type !== "schoolMatch" || isSchoolMatchProspect(y))
    && (activity.type !== "streetFootball" || (y.player.age >= 14 && y.player.age <= 17 && y.visibility < 50))
    && (activity.type !== "academyTrialDay" || Boolean(activity.employerTrialBriefId) || y.buzzLevel > 30)
  ).sort((a, b) => a.id.localeCompare(b.id));
  const local = youth.filter(y => y.regionId === ground.subRegionId);
  const visitors = youth.filter(y => y.regionId !== ground.subRegionId);
  const entrants = competition ? rng.shuffle(youth) : activity.type === "schoolMatch" && !activity.targetId
    ? schoolMatchEntrants(state, ground, youth) : [...rng.shuffle(local), ...rng.shuffle(visitors)];
  const targetedClub = activity.targetId && state.clubs?.[activity.targetId];
  const clubId = activity.employerTrialBriefId ? state.scout.currentClubId : targetedClub ? targetedClub.id : getGroundClubId(ground);
  const host = clubId && state.clubs?.[clubId];
  const clubPlayers = host && (ground.setting === "academy" || ground.setting === "training")
    ? rng.shuffle((ground.setting === "training" ? host.playerIds : host.academyPlayerIds ?? []).filter(id => state.players?.[id] && !state.players[id].injured)) : [];
  const target = activity.targetId && (state.unsignedYouth?.[activity.targetId]?.player.id
    ?? (state.players?.[activity.targetId] || youth.some(y => y.player.id === activity.targetId) ? activity.targetId : undefined));
  // Preserve room for local youth invited to train alongside the host squad.
  const ordered = [...new Set([...(target ? [target] : []), ...clubPlayers.slice(0, ground.playersPerSide),
    ...entrants.map(y => y.player.id), ...clubPlayers])];
  const playsInGoal = new Set([...clubPlayers.filter(id => state.players?.[id]?.position === "GK"),
    ...entrants.filter(y => y.player.position === "GK").map(y => y.player.id)]);
  const keeperSlots = ground.setting === "street" || ground.playersPerSide < 4 ? 0 : 2;
  const keepers = ordered.filter(id => playsInGoal.has(id)).slice(0, keeperSlots);
  const outfield = ordered.filter(id => !playsInGoal.has(id)).slice(0, ground.playersPerSide * 2 - keeperSlots);
  const groundRoster = [...keepers, ...outfield];
  if (!["trainingVisit", "academyVisit", "academyTrialDay"].includes(activity.type)) return { groundRoster };

  // The host can introduce registered players and invited trialists on this pitch.
  const present = new Set(groundRoster);
  const eligible = [
    ...clubPlayers.filter(id => present.has(id)).map(id => state.players[id]),
    ...entrants.filter(y => present.has(y.player.id)).map(y => y.player),
  ];
  const first = eligible.find(p => p.position !== "GK") ?? eligible[0];
  if (!first) return { groundRoster };
  const others = eligible.filter(p => p.id !== first.id);
  const second = others.find(p => p.position !== "GK" && positionGroup(p.position) !== positionGroup(first.position))
    ?? others.find(p => p.position !== first.position) ?? others[0];
  return { groundRoster, hostIntroductions: second ? [first.id, second.id] : [first.id] };
}

/** A delegate sees the same venue and matchday sheet as the owner's visit on that date. */
function bookDatedSheet(state: GameState, dated: Activity): Activity {
  const ground = dated.observationGround;
  if (!ground) return dated;
  const edition = dated.targetId && state.youthTournaments?.[dated.targetId];
  if (edition && ground.setting === "tournament") {
    const plan = buildTournamentPitchPlan(ground, edition,
      (pitch, used) => settlePlayers(state, { ...dated, observationGround: pitch }, used).groundRoster ?? [],
      (pitch, entrants) => bookFieldVisitNames(state, { ...dated, observationGround: pitch, groundRoster: entrants }) ?? []);
    if (plan) return { ...dated, tournamentPitches: plan, groundRoster: plan.pitches[0].participantIds,
      identifiableYouthIds: plan.pitches[0].identifiableIds };
  }
  // A fresh day never inherits the prior group-stage timetable if the competition is now at its final.
  const booking = { ...dated, ...(bookReturnTeams(state, dated) ?? settlePlayers(state, dated)) };
  delete booking.tournamentPitches;
  return booking;
}

export function bookDelegateTeamSheet(state: GameState, activity: Activity, day: number): Activity {
  // Handing an existing appointment to a colleague keeps the already booked football and entrants.
  if (activity === state.schedule.activities[day] && activity.observationGround && activity.groundRoster) return activity;
  const dated = withActivityGround(state, activity, day);
  return bookDatedSheet(state, dated);
}

/** Settle every occupied day once at booking. A later scout focus or equipment change cannot replace the players. */
export function dateScheduleGrounds(state: GameState, schedule: WeekSchedule): WeekSchedule {
  const chosen = new Map<string, Activity>();
  const activities = schedule.activities.map((activity, day) => {
    if (!activity || activity === state.schedule.activities[day]) return activity;
    if (activity.targetId && state.finances?.ordinaryFixtureBookings?.some(b => b.eventId === activity.targetId && b.mode !== "coAttend")) return null;
    const first = activity.instanceId && chosen.get(activity.instanceId);
    const dated = withActivityGround(state, first || withActivityGround(state, activity), day);
    if (!dated.observationGround) return activity;
    if (first && first.fieldFixtureSourceId) {
      return { ...dated, groundRoster: first.groundRoster, identifiableYouthIds: first.identifiableYouthIds,
        fieldFixtureSourceId: first.fieldFixtureSourceId };
    }
    const booking = bookDatedSheet(state, dated);
    if (activity.type === "schoolMatch" && !activity.targetId && !booking.groundRoster?.length) return null;
    const identifiableYouthIds = booking.tournamentPitches?.pitches[0].identifiableIds ?? bookFieldVisitNames(state, booking);
    const confirmed: Activity = identifiableYouthIds ? { ...booking, identifiableYouthIds } : booking;
    if ((activity.type === "schoolMatch" && !activity.targetId) || activity.staffReferralWatch) {
      confirmed.fieldFixtureSourceId = ["ground", state.seed, dated.observationGround.pitchId,
        state.currentSeason, state.currentWeek, day, activity.type].join(":");
    }
    if (activity.instanceId && !first) chosen.set(activity.instanceId, confirmed);
    return confirmed;
  });
  return alreadyHandedOff(state, { ...schedule, activities });
}
