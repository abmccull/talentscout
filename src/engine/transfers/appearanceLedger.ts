import type { GameState, Player, PlayerMatchRating } from "@/engine/core/types";

export type AppearanceLedgerState =
  Pick<GameState, "currentSeason" | "clubs">
  & Partial<Pick<GameState, "fixtures" | "matchRatings">>;

type FixtureRatings = Record<string, PlayerMatchRating>;

interface AppearanceLedgerCacheEntry {
  season: number;
  fixturesRef: AppearanceLedgerState["fixtures"];
  fixturesByClub: Map<string, FixtureRatings[]>;
}

const appearanceLedgerCache = new WeakMap<
  NonNullable<AppearanceLedgerState["matchRatings"]>,
  AppearanceLedgerCacheEntry
>();

function participated(rating: PlayerMatchRating | undefined): boolean {
  if (!rating) return false;
  return rating.minutesPlayed !== undefined ? rating.minutesPlayed > 0 : rating.started ?? true;
}

// Match ratings persist unchanged between weekly ticks. Normal fixtures key
// ratings by player ID. Imported records may instead identify a player in the
// entry itself, including more than once, so retain those counts explicitly.
const noncanonicalParticipants = new WeakMap<FixtureRatings, Map<string, number> | null>();

function fixtureAppearances(ratings: FixtureRatings, playerId: string): number {
  let counts = noncanonicalParticipants.get(ratings);
  if (counts === undefined) {
    counts = null;
    if (Object.keys(ratings).some(id => ratings[id]?.playerId !== id)) {
      counts = new Map<string, number>();
      for (const rating of Object.values(ratings)) {
        if (participated(rating)) counts.set(rating.playerId, (counts.get(rating.playerId) ?? 0) + 1);
      }
    }
    noncanonicalParticipants.set(ratings, counts);
  }
  if (counts) return counts.get(playerId) ?? 0;
  return Number(Object.hasOwn(ratings, playerId) && participated(ratings[playerId]));
}

function getClubFixtures(state: AppearanceLedgerState, clubId: string): readonly FixtureRatings[] {
  if (!state.matchRatings || !state.fixtures) return [];
  let ledger = appearanceLedgerCache.get(state.matchRatings);
  if (!ledger || ledger.season !== state.currentSeason || ledger.fixturesRef !== state.fixtures) {
    const fixturesByClub = new Map<string, FixtureRatings[]>();
    function add(id: string, ratings: FixtureRatings) {
      const fixtures = fixturesByClub.get(id);
      if (fixtures) fixtures.push(ratings);
      else fixturesByClub.set(id, [ratings]);
    }
    for (const [fixtureId, ratings] of Object.entries(state.matchRatings)) {
      const fixture = state.fixtures[fixtureId];
      if (!fixture?.played || fixture.season !== state.currentSeason) continue;
      add(fixture.homeClubId, ratings);
      add(fixture.awayClubId, ratings);
    }
    ledger = { season: state.currentSeason, fixturesRef: state.fixtures, fixturesByClub };
    appearanceLedgerCache.set(state.matchRatings, ledger);
  }
  return ledger.fixturesByClub.get(clubId) ?? [];
}

export function getCurrentSeasonAppearances(
  player: Pick<Player, "id">,
  clubId: string,
  state: AppearanceLedgerState,
): number {
  const club = state.clubs[clubId];
  if (!club || !(club.playerIds.includes(player.id) || club.loanedInPlayerIds?.includes(player.id))) return 0;
  let appearances = 0;
  for (const ratings of getClubFixtures(state, clubId)) {
    appearances += fixtureAppearances(ratings, player.id);
  }
  return appearances;
}
