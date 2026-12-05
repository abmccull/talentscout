import type { Fixture, GameState, PlayerMatchRating } from "../core/types";
import type { SimulatedFixture } from "../core/weekly/types";
import type { ProspectBackingCase } from "../core/types/prospectBacking";
import { gameDateOrdinal } from "../core/gameDate";
import { getFixtureSeason } from "../world/fixtures";

type SeasonMinutes = NonNullable<ProspectBackingCase["archivedPlayingTime"]>[number];
type TeamSheet = { fixture: Fixture; season: number; ratings: Record<string,PlayerMatchRating> };

function sheets(fixtures: GameState["fixtures"], ratings: GameState["matchRatings"]) {
  const result: TeamSheet[] = [];
  for (const [id,lineup] of Object.entries(ratings ?? {})) {
    const fixture = fixtures[id], season = fixture && getFixtureSeason(fixture);
    if (fixture?.played && fixture.id === id && season) result.push({ fixture, season, ratings: lineup });
  }
  return result;
}

function countSeason(rows: TeamSheet[], state: GameState, item: ProspectBackingCase, season: number): SeasonMinutes | undefined {
  const opened = gameDateOrdinal(item.opened), today = gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek });
  let result: SeasonMinutes | undefined;
  for (const row of rows) {
    if (row.season !== season) continue;
    const { fixture } = row;
    const rating = row.ratings[item.playerId];
    const minutes = rating?.minutesPlayed;
    if (!rating || rating.playerId !== item.playerId || rating.fixtureId !== fixture.id ||
        typeof minutes !== "number" || !Number.isSafeInteger(minutes) || minutes <= 0 || minutes > 120 ||
        (rating.fixtureSide !== "home" && rating.fixtureSide !== "away")) continue;
    const at = gameDateOrdinal({ season, week: fixture.week });
    // A team sheet dated in the week of refusal cannot prove which event came first.
    if (at <= opened || at > today) continue;
    const clubId = rating.fixtureSide === "home" ? fixture.homeClubId : fixture.awayClubId;
    const last = { fixtureId: fixture.id, week: fixture.week, clubId, clubName: state.clubs[clubId]?.name ?? "Unidentified club", minutes };
    if (!result) result = { season, appearances: 0, minutes: 0, last };
    result.appearances += 1;
    result.minutes += minutes;
    if (last.week > result.last.week || (last.week === result.last.week && fixture.id > (result.last.fixtureId ?? ""))) result.last = last;
  }
  return result;
}

/** Preserve the completed season once before the normal rollover discards official match ratings. */
export function archiveBackingMinutes(state: GameState, before: GameState, final: readonly SimulatedFixture[] = []): GameState {
  if (state.currentSeason <= before.currentSeason || !state.prospectBacking) return state;
  const season = before.currentSeason;
  const pending = Object.values(state.prospectBacking).filter(c => c.opened.season <= season && !c.archivedPlayingTime?.some(x => x.season === season));
  if (!pending.length) return state;
  // The last tick may replay a fixture already watched. One keyed team sheet represents each match.
  const fixtures = { ...before.fixtures }, ratings = { ...before.matchRatings };
  for (const fixture of final) {
    fixtures[fixture.id] = fixture;
    if (fixture.playerRatings) ratings[fixture.id] = fixture.playerRatings;
  }
  const rows = sheets(fixtures,ratings).filter(s => s.season === season);
  let book = state.prospectBacking;
  for (const item of pending) {
    const observed = countSeason(rows,state,item,season);
    if (!observed) continue;
    if (book === state.prospectBacking) book = { ...book };
    book[item.id] = { ...item, archivedPlayingTime: [...(item.archivedPlayingTime ?? []),observed] };
  }
  return book === state.prospectBacking ? state : { ...state, prospectBacking: book };
}

export function backingPlayingTime(state: GameState,item: ProspectBackingCase) {
  const rows = sheets(state.fixtures,state.matchRatings);
  const seasons = new Map((item.archivedPlayingTime ?? []).map(s => [s.season,s]));
  for (const season of new Set(rows.map(s => s.season))) {
    if (seasons.has(season)) continue;
    const observed = countSeason(rows,state,item,season);
    if (observed) seasons.set(season,observed);
  }
  const played = [...seasons.values()].sort((a,b) => b.season - a.season);
  const latest = played[0];
  return { appearances: played.reduce((sum,s) => sum+s.appearances,0), minutes: played.reduce((sum,s) => sum+s.minutes,0),
    lastAppearance: latest && { season: latest.season, week: latest.last.week, club: latest.last.clubName, minutes: latest.last.minutes } };
}
