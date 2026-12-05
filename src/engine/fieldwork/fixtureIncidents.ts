import type { MatchPlayerStats, MatchRolePassage, PlayerMatchRating, Position } from "../core/types";
import type { MatchAppearance } from "../match/simulatedEvents";
import type { RNG } from "../rng";
import { resolveFieldworkIncident } from "./incidents";
import { fieldworkWritesEnabled } from "@/lib/fieldworkRollout";
import type { FieldworkCatalogueVersion, FieldworkParticipant, FieldworkTeam } from "./footballTypes";

export interface FixtureFieldworkContext {
  home: FieldworkTeam;
  away: FieldworkTeam;
  occupiedMinutes: readonly number[];
  catalogueVersion?: FieldworkCatalogueVersion;
}

interface PitchParticipant extends FieldworkParticipant {
  entered: number;
  last: number;
}

/** Goals already count as shots; assists and goals conceded do not add another on-ball occasion here. */
export function fieldworkInvolvement(stats: MatchPlayerStats): number {
  return (stats.shots ?? 0) + (stats.keyPasses ?? 0) + (stats.crosses ?? 0) + (stats.dribbles ?? 0)
    + (stats.tackles ?? 0) + (stats.interceptions ?? 0) + (stats.aerialDuelsWon ?? 0) + (stats.saves ?? 0);
}

function roster(team: MatchAppearance[], playedSlots: Readonly<Record<string, Position>>) {
  const byId = new Map(team.map(appearance => [appearance.player.id, appearance.player]));
  return team.map(({ player, entered, left, dismissed, replaces }): PitchParticipant => ({
    id: player.id, position: playedSlots[player.id]
      ?? (replaces ? playedSlots[replaces] ?? byId.get(replaces)?.position : undefined) ?? player.position,
    naturalRole: player.naturalRole, traits: player.playerTraits, attributes: player.attributes,
    entered, last: left === 90 && !dismissed ? 90 : left - 1,
  }));
}

/** Additional world incidents have their own clock and random stream. The original recorded contests and result survive. */
export function recordFixtureFieldwork(
  rng: RNG, fixtureId: string, home: MatchAppearance[], away: MatchAppearance[],
  slots: Readonly<Record<string, Position>>, ratings: Record<string, PlayerMatchRating>, context: FixtureFieldworkContext,
) {
  if (!fieldworkWritesEnabled()) return;
  const unavailable = new Set(context.occupiedMinutes);
  for (const rating of Object.values(ratings)) {
    if (rating.rolePassage) unavailable.add(rating.rolePassage.minute);
  }
  const homeRoster = roster(home, slots);
  const awayRoster = roster(away, slots);
  for (const [ours, theirs, own, opposition] of [
    [homeRoster, awayRoster, context.home, context.away],
    [awayRoster, homeRoster, context.away, context.home],
  ] as const) {
    for (const actor of ours) {
      const duration = actor.last - actor.entered;
      // Even an unserved runner can be seen working. A busy contest gives the
      // scout more chances to see a decision, without turning counts into a dated action.
      const involvement = fieldworkInvolvement(ratings[actor.id].stats);
      const exposure = 0.60 + Math.min(6, involvement) * 0.05;
      if (duration < 1 || !rng.chance(exposure * duration / 90)) continue;
      const start = rng.nextInt(1, duration);
      let minute = actor.entered + start;
      while (unavailable.has(minute)) {
        minute = actor.entered + (minute - actor.entered) % duration + 1;
        if (minute === actor.entered + start) break;
      }
      if (unavailable.has(minute)) continue;
      const playing = (p: PitchParticipant) => p.entered < minute && minute <= p.last;
      const fieldwork = resolveFieldworkIncident({ sourceId: fixtureId, spell: minute, actor,
        partners: ours.filter(playing), opponents: theirs.filter(playing), own, opposition, catalogueVersion:context.catalogueVersion });
      if (!fieldwork) continue;
      const passage: MatchRolePassage = { minute, position: actor.position, route: 0, completed: fieldwork.resolution === 0, fieldwork };
      ratings[actor.id].fieldworkPassage = passage;
      unavailable.add(minute);
    }
  }
}
