import type { AlumniNationalSelection, Fixture, Player, PlayerMatchRating } from "@/engine/core/types";
import { countryKeyFromNationality, isShippedCountryKey } from "@/lib/country";

// Four senior squad announcements in each 52-week season.
const SELECTION_WEEKS = new Set([8, 16, 28, 40]);
const SQUAD_PLACES = { goalkeeper: 3, defender: 8, midfielder: 7, forward: 5 } as const;
type SquadGroup = keyof typeof SQUAD_PLACES;
const POSITION_GROUP: Record<Player["position"], SquadGroup> = {
  GK: "goalkeeper", CB: "defender", LB: "defender", RB: "defender",
  CDM: "midfielder", CM: "midfielder", CAM: "midfielder", LW: "forward", RW: "forward", ST: "forward",
};

/** Select from the entire eligible senior pool in each relevant nation, including other scouts' players. */
export function selectSeniorSquads(
  players: Record<string, Player>, retired: ReadonlySet<string>, trackedIds: ReadonlySet<string>,
  fixtures: Record<string, Fixture>, ratings: Record<string, Record<string, PlayerMatchRating>>,
  week: number, season: number,
): Map<string, AlumniNationalSelection> {
  const selected = new Map<string, AlumniNationalSelection>();
  if (!SELECTION_WEEKS.has(week)) return selected;
  const nations = new Set([...trackedIds].map((id) => countryKeyFromNationality(players[id]?.nationality)).filter(isShippedCountryKey));
  if (nations.size === 0) return selected;
  const candidates = new Map<string, { player: Player; nation: string; appearances: number; minutes: number; weightedRatings: number }>();
  for (const player of Object.values(players)) {
    if (retired.has(player.id) || !player.clubId || player.injured || player.injuryWeeksRemaining > 0
      || !Number.isFinite(player.currentAbility) || player.currentAbility < 145 || !POSITION_GROUP[player.position]) continue;
    const nation = countryKeyFromNationality(player.nationality);
    if (nation && nations.has(nation)) candidates.set(player.id, { player, nation, appearances: 0, minutes: 0, weightedRatings: 0 });
  }
  for (const [fixtureId, ledger] of Object.entries(ratings)) {
    const fixture = fixtures[fixtureId];
    if (!fixture?.played || fixture.id !== fixtureId || fixture.season !== season
      || !Number.isInteger(fixture.week) || fixture.week < 1 || fixture.week > week) continue;
    for (const [id, rating] of Object.entries(ledger)) {
      const candidate = candidates.get(id);
      const minutes = rating.minutesPlayed;
      if (!candidate || rating.fixtureId !== fixtureId || rating.playerId !== id
        || minutes === undefined || !Number.isFinite(minutes) || minutes <= 0 || minutes > 120
        || !Number.isFinite(rating.rating) || rating.rating < 1 || rating.rating > 10) continue;
      candidate.appearances++;
      candidate.minutes += minutes;
      candidate.weightedRatings += minutes * rating.rating;
    }
  }
  const ranked = [...candidates.values()]
    .filter((c) => c.appearances >= 6 && c.minutes >= 540 && c.weightedRatings / c.minutes >= 7)
    .map((c) => ({ ...c, group: POSITION_GROUP[c.player.position], averageRating: c.weightedRatings / c.minutes,
      score: c.player.currentAbility / 2 + 10 * c.weightedRatings / c.minutes + Math.min(c.minutes, 1800) / 180 }))
    .sort((a, b) => b.score - a.score || b.minutes - a.minutes || a.player.id.localeCompare(b.player.id));
  const filled = new Map<string, number>();
  for (const candidate of ranked) {
    const key = candidate.nation + "/" + candidate.group;
    const place = (filled.get(key) ?? 0) + 1;
    if (place > SQUAD_PLACES[candidate.group]) continue;
    filled.set(key, place);
    selected.set(candidate.player.id, {
      country: candidate.nation, position: candidate.player.position, squadPlaceInGroup: place,
      appearances: candidate.appearances, minutes: candidate.minutes, averageRating: Number(candidate.averageRating.toFixed(2)),
    });
  }
  return selected;
}
