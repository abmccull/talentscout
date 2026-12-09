import type { Activity, GameState, PlannedEyeTest } from "../core/types";
import { createRNG } from "../rng";
import { getPlayerScoutingCountry } from "../world/regionalPresence";
import { normalizeCountryKey } from "@/lib/country";
import { resolvePlayerEntity } from "@/lib/playerResolution";

type Booking = NonNullable<Activity["eyeTestFollowUp"]>;
export const RETURN_MATCHES = {
  smallSided: "Small-sided practice game",
  fullPitch: "Full-pitch practice match",
} satisfies Record<NonNullable<Booking["match"]>, string>;

export const WATCH_POSITIONS = {
  touchline: "Along the touchline",
  goalEnd: "Behind the goal",
} satisfies Record<NonNullable<Booking["viewpoint"]>, string>;

export function suggestedReturnMatch(condition: Booking["condition"]): NonNullable<Booking["match"]> {
  return condition === "underPressure" ? "smallSided" : "fullPitch";
}

/** Choose a different named prospect already available in the planner, then a real alternative footage session. */
export function getReturnWatchAlternative(activities: readonly Activity[], playerId: string):
  (Pick<Activity, "type" | "slots" | "description" | "excludeFromFootage"> & { targetId: string }) | undefined {
  for (const activity of activities) {
    if (activity.type !== "followUpSession" || activity.slots !== 1) continue;
    const prospect = activity.targetPool?.find(target => target.id !== playerId);
    if (prospect) return { type: activity.type, slots: 1, targetId: prospect.id, description: "Watch " + prospect.name };
    if (activity.targetId && activity.targetId !== playerId)
      return { type: activity.type, slots: 1, targetId: activity.targetId, description: activity.description };
  }
  const footage = activities.find(activity => activity.type === "watchVideo" && activity.slots === 1);
  const source = footage?.targetPool?.find(target => target.id === "video-school");
  if (footage && source) return { type: footage.type, slots: 1, targetId: source.id, excludeFromFootage: playerId,
    description: "Scout another player in school match footage" };
}

/** All observers at the same local game share the play, regardless of viewpoint or question. */
export function localReturnMatchSource(plan: PlannedEyeTest, season: number, week: number) {
  return ["return-game", season, week, plan.playerId, plan.match ?? suggestedReturnMatch(plan.condition),
    plan.opponent?.clubId ?? "local-bibs"].join(":");
}

export function getReturnMatchOpponents(state: GameState, playerId: string, markId?: string,
  currentWitness?: { clip?: import("./eyeTestPossessions").EyeTestClip; previousOpponent?: string }) {
  const opponents: Partial<Record<keyof typeof RETURN_MATCHES, NonNullable<PlannedEyeTest["opponent"]>>> = {};
  const country = getPlayerScoutingCountry(state, playerId);
  if (!country) return opponents;
  const ownClub = resolvePlayerEntity(state, playerId)?.player.clubId;
  const clubs = Object.values(state.clubs).filter(club => club.id !== ownClub
    && normalizeCountryKey(state.leagues[club.leagueId]?.country) === country
    && [...club.academyPlayerIds ?? [], ...club.playerIds].some(id => {
      const player = state.players[id];
      return player?.clubId === club.id && !player.injured && player.position !== "GK";
    }));
  const prior = markId ? findEyeTestSourceMark(state, playerId, markId) : undefined;
  const previousClubs = new Set(prior ? prior.opposingIds.map(id => state.players[id]?.clubId) : []);
  if (!prior && markId && currentWitness?.clip) {
    const side = currentWitness.clip.actors.find(actor => actor.id === playerId)?.side;
    for (const actor of currentWitness.clip.actors) if (side && actor.side !== side) previousClubs.add(state.players[actor.id]?.clubId);
  }
  if (currentWitness?.previousOpponent) previousClubs.add(currentWitness.previousOpponent);
  if (prior?.entry.eyeTestFollowUp?.opponent) previousClubs.add(prior.entry.eyeTestFollowUp.opponent.clubId);
  const fresh = clubs.filter(club => !previousClubs.has(club.id));
  // Rotate the local hosts as the calendar moves. A tight game invites pressure;
  // the wider game seeks an opponent that tends to hold its defensive shape.
  const draw = createRNG([state.seed, state.currentSeason, state.currentWeek, playerId, "return-opponents"].join("/"));
  const ranked = draw.shuffle((fresh.length ? fresh : clubs).sort((a,b) => a.id.localeCompare(b.id))).sort((a,b) =>
    (b.tacticalStyle?.pressingIntensity ?? 10) - (a.tacticalStyle?.pressingIntensity ?? 10));
  if (!ranked.length) return opponents;
  const band = Math.min(4, Math.max(1, Math.floor(ranked.length / 3)));
  const front = draw.pick(ranked.slice(0, band));
  const deep = draw.pick(ranked.slice(-band));
  for (const [match, club] of [["smallSided", front], ["fullPitch", deep]] as const) {
    opponents[match] = { clubId: club.id, name: club.name, pressingIntensity: club.tacticalStyle?.pressingIntensity ?? 10 };
  }
  return opponents;
}

export function validReturnWatch(booking: Booking) {
  return Object.hasOwn(FOLLOW_UP_CONDITIONS, booking.condition)
    && (booking.match === undefined || Object.hasOwn(RETURN_MATCHES, booking.match))
    && (booking.viewpoint === undefined || Object.hasOwn(WATCH_POSITIONS, booking.viewpoint));
}

export const FOLLOW_UP_CONDITIONS = {
  underPressure: "Against pressure",
  withoutBall: "Away from the ball",
  repeatEffort: "During a repeated effort",
  open: "In another passage",
} satisfies Record<NonNullable<Activity["eyeTestFollowUp"]>["condition"], string>;

export function findEyeTestSourceMark(state: GameState, playerId: string, markId: string) {
  for (const entry of Object.values(state.reflectionJournal ?? {})) {
    const mark = entry.eyeTestMarks?.find(item => item.id === markId && item.playerId === playerId && !item.contextual);
    if (mark) {
      const clip = entry.eyeTestClips?.find(film => film.id === mark.clipId);
      const side = clip?.actors.find(actor => actor.id === playerId)?.side;
      const opposingIds = clip && side ? clip.actors.filter(actor => actor.side !== side).map(actor => actor.id) : [];
      return { entry, mark, clip, opposingIds };
    }
  }
}
