import type { Activity, GameState, WeekSchedule } from "@/engine/core/types";
import { createLoanSelectionPriorityIndex } from "@/engine/world/loans";
import { selectStartingXI } from "@/engine/core/gameLoop";
import { createRNG } from "@/engine/rng";
import { withActivityGround } from "@/engine/world/observationBooking";
import { getGroundClubId } from "@/engine/world/observationGrounds";
import { normalizeCountryKey } from "@/lib/country";

function settlePlayers(state: GameState, activity: Activity): string[] {
  const ground = activity.observationGround!;
  const fixture = activity.targetId ? state.fixtures?.[activity.targetId] : undefined;
  if (fixture) {
    const recorded = Object.keys(state.matchRatings?.[fixture.id] ?? {});
    if (recorded.length) return recorded;
    if (fixture.played) return [];
    const loanPriorities = createLoanSelectionPriorityIndex(state.activeLoans ?? []);
    return [fixture.homeClubId, fixture.awayClubId].flatMap(id => {
      const club = state.clubs?.[id];
      return club ? selectStartingXI(club, state.players, state.disciplinaryRecords, loanPriorities, state.managerProfiles?.[id]).map(p => p.id) : [];
    });
  }

  const competition = activity.targetId ? state.youthTournaments?.[activity.targetId] : undefined;
  const countries = new Set((competition?.participantCountries ?? [ground.country]).map(normalizeCountryKey));
  const rng = createRNG([state.seed, ground.pitchId, ground.season, ground.week, ground.day, competition?.id ?? activity.type].join(":"));
  const youth = Object.values(state.unsignedYouth ?? {}).filter(y => !y.retired && !y.placed
    && countries.has(normalizeCountryKey(y.country))
    && y.sourceLeagueId === competition?.sourceLeagueId && (!y.sourceLeagueId || y.generatedSeason === ground.season)
    && (activity.type !== "schoolMatch" || (y.player.age >= 14 && y.player.age <= 16 && y.visibility < 30))
    && (activity.type !== "streetFootball" || (y.player.age >= 14 && y.player.age <= 17 && y.visibility < 50))
    && (activity.type !== "academyTrialDay" || Boolean(activity.employerTrialBriefId) || y.buzzLevel > 30)
  ).sort((a, b) => a.id.localeCompare(b.id));
  const local = youth.filter(y => y.regionId === ground.subRegionId);
  const visitors = youth.filter(y => y.regionId !== ground.subRegionId);
  const entrants = competition ? rng.shuffle(youth) : [...rng.shuffle(local), ...rng.shuffle(visitors)];
  const clubId = activity.employerTrialBriefId ? state.scout.currentClubId : getGroundClubId(ground);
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
  return [...keepers, ...outfield];
}

/** Settle every occupied day once at booking. A later scout focus or equipment change cannot replace the players. */
export function dateScheduleGrounds(state: GameState, schedule: WeekSchedule): WeekSchedule {
  const chosen = new Map<string, Activity>();
  const activities = schedule.activities.map((activity, day) => {
    if (!activity || activity === state.schedule.activities[day]) return activity;
    const first = activity.instanceId && chosen.get(activity.instanceId);
    const dated = withActivityGround(state, first || withActivityGround(state, activity), day);
    if (!dated.observationGround) return activity;
    if (activity.instanceId && !first) chosen.set(activity.instanceId, dated);
    return { ...dated, groundRoster: settlePlayers(state, dated) };
  });
  return { ...schedule, activities };
}
