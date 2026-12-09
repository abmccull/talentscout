import type { GameState, Player, PlayerMatchRating } from "@/engine/core/types";
import { createRNG, type RNG } from "@/engine/rng";
import { isFixtureInSeason } from "@/engine/world/fixtures";
import { readArchivedMovements } from "@/engine/world/archivedMovements";
import { archivedPlayerSeasonId, readArchivedClubSeason, readArchivedPlayerSeason } from "@/engine/world/archivedSeasonSnapshots";
import { readSeasonRatings } from "@/engine/players/seasonRatings";

type CountedEvent = "goals" | "assists" | "shots" | "keyPasses" | "dribbles" | "tackles" | "interceptions" | "crosses" | "aerialDuelsWon";
export type PlayerMetric = CountedEvent | "rating" | "passing" | "duels" | "aerialDuels"
  | "minutes" | "appearances" | "age" | "position" | "contract" | "registration"
  | "leagueTrajectory" | "minutesByTier" | "ratingTrend" | "accuracy" | "validatedReports"
  | "progressivePasses" | "xG" | "shotsOnTarget" | "lastFee" | "clubGoalsFor" | "clubGoalsAgainst";

type LeagueSnapshot = { season: number; country: string; tier: number };
type AnalysisSubject = {
  player: Player;
  season: number;
  ratings: PlayerMatchRating[];
  leagues: LeagueSnapshot[];
  minutesByTier: Map<number, number>;
  filingAccuracy: number[];
  lastFee?: { season: number; week: number; amount: number };
  clubResults?: { played: number; scored: number; conceded: number };
};
export type AnalysisSource = Readonly<Record<string, AnalysisSubject>>;

/** Index only the subjects of this session. Youth and registered-player IDs may alias the same person. */
export function collectAnalysisSubjects(
  state: Pick<GameState, "currentSeason" | "fixtures" | "matchRatings">
    & Partial<Pick<GameState, "leagues" | "clubs" | "worldHistory" | "reports" | "scout" | "playerMovementHistory">>,
  profiles: Readonly<Record<string, Player>>,
): AnalysisSource {
  const subjects: Record<string, AnalysisSubject> = {};
  const byPlayerId = new Map<string, AnalysisSubject>();
  for (const [id, player] of Object.entries(profiles)) {
    const subject = byPlayerId.get(player.id) ?? { player, ratings: [], season: state.currentSeason,
      leagues: [], minutesByTier: new Map(), filingAccuracy: [] };
    byPlayerId.set(player.id, subject);
    subjects[id] = subject;
  }
  for (const [fixtureId, ledger] of Object.entries(state.matchRatings)) {
    const fixture = state.fixtures[fixtureId];
    if (!fixture || !isFixtureInSeason(fixture, state.currentSeason)) continue;
    const tier = state.leagues?.[fixture.leagueId]?.tier;
    for (const [id, rating] of Object.entries(ledger)) {
      const subject = byPlayerId.get(id);
      if (!subject) continue;
      subject.ratings.push(rating);
      if (tier !== undefined && rating.minutesPlayed !== undefined && rating.minutesPlayed > 0) {
        subject.minutesByTier.set(tier, (subject.minutesByTier.get(tier) ?? 0) + rating.minutesPlayed);
      }
    }
  }
  const clubResults = new Map<string, NonNullable<AnalysisSubject["clubResults"]>>();
  for (const { player } of byPlayerId.values()) {
    if (player.clubId) clubResults.set(player.clubId, { scored: 0, conceded: 0, played: 0 });
  }
  for (const fixture of Object.values(state.fixtures)) {
    if (!fixture.played || fixture.homeGoals === undefined || fixture.awayGoals === undefined
      || !isFixtureInSeason(fixture, state.currentSeason)) continue;
    for (const [id, scored, conceded] of [
      [fixture.homeClubId, fixture.homeGoals, fixture.awayGoals],
      [fixture.awayClubId, fixture.awayGoals, fixture.homeGoals],
    ] as const) {
      const result = clubResults.get(id);
      if (result) { result.scored += scored; result.conceded += conceded; result.played++; }
    }
  }
  const recordFee = (move: { playerId: string; type: string; fee?: number; week: number }, season: number) => {
    const subject = byPlayerId.get(move.playerId);
    if (!subject || (move.type !== "permanentTransfer" && move.type !== "loanBuyOption") || move.fee === undefined) return;
    if (!subject.lastFee || season > subject.lastFee.season || (season === subject.lastFee.season && move.week >= subject.lastFee.week)) {
      subject.lastFee = { season, week: move.week, amount: move.fee };
    }
  };
  for (const year of state.worldHistory?.seasons ?? []) {
    if (year.season >= state.currentSeason) continue;
    for (const move of readArchivedMovements(year)) recordFee(move, year.season);
    const clubs = new Map(year.clubs.map(readArchivedClubSeason).map((club) => [club.clubId, club]));
    const leagues = new Map(year.leagues.map((league) => [league.leagueId, league]));
    for (const stored of year.players) {
      const subject = byPlayerId.get(archivedPlayerSeasonId(stored));
      if (!subject) continue;
      const row = readArchivedPlayerSeason(stored);
      const club = row.registeredClubId && clubs.get(row.registeredClubId);
      const league = club && leagues.get(club.leagueId);
      if (league) subject.leagues.push({ season: year.season, country: league.country, tier: league.tier });
    }
  }
  for (const move of state.playerMovementHistory ?? []) recordFee(move, move.season);
  for (const subject of byPlayerId.values()) {
    subject.clubResults = clubResults.get(subject.player.clubId);
    const club = state.clubs?.[subject.player.clubId];
    const league = club && state.leagues?.[club.leagueId];
    if (league) subject.leagues.push({ season: state.currentSeason, tier: league.tier, country: league.country });
    subject.leagues.sort((left, right) => left.season - right.season);
  }
  for (const report of Object.values(state.reports ?? {})) {
    if ((state.scout && report.scoutId !== state.scout.id) || report.attributeAccuracyRating === undefined) continue;
    (byPlayerId.get(report.playerId) ?? subjects[report.playerId])?.filingAccuracy.push(report.attributeAccuracyRating);
  }
  return subjects;
}

const countedEvents = new Set<PlayerMetric>(["goals", "assists", "shots", "keyPasses", "dribbles", "tackles", "interceptions", "crosses", "aerialDuelsWon"]);
const round = (value: number) => Number(value.toFixed(2));
const average = (values: number[]) => round(values.reduce((sum, value) => sum + value, 0) / values.length);

/** Missing denominators remain explicit. Reopening a session cannot reroll a model estimate. */
export function measureAnalysisMetric(metric: PlayerMetric, subject: AnalysisSubject | undefined): number | string | { missing: string } {
  if (!subject) return { missing: "No recorded sample" };
  const { player, ratings, season } = subject;
  const played = ratings.filter((rating) => (rating.minutesPlayed ?? 0) > 0);
  const minutes = played.reduce((sum, rating) => sum + rating.minutesPlayed!, 0);
  const seasonRatings = readSeasonRatings(player);
  const record = seasonRatings.find((entry) => entry.season === season && entry.appearances > 0);
  if (countedEvents.has(metric)) {
    if (!minutes) return { missing: "No recorded minutes" };
    const event = metric as CountedEvent;
    // Attended matches record discrete events sparsely. Simulated matches only
    // model certain events for each position; an absent field there is unknown.
    const measured = played.filter((row) => (row.source === "attended" && !row.witnessedStats) || event === "goals" || event === "assists" || row.stats[event] !== undefined);
    if (!measured.length) return { missing: "No event coverage" };
    const total = measured.reduce((sum, row) => sum + (row.stats[event] ?? 0), 0);
    return round(total * 90 / measured.reduce((sum, row) => sum + row.minutesPlayed!, 0));
  }
  switch (metric) {
    case "age": return player.age;
    case "position": return player.position;
    case "contract": return player.contractExpiry ? Math.max(0, player.contractExpiry - season) : "Unsigned";
    case "registration": return player.onLoan ? "On loan" : player.clubId ? "Registered" : "Unsigned";
    case "lastFee": return subject.lastFee
      ? new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 }).format(subject.lastFee.amount)
      : { missing: "No published transfer fee" };
    case "clubGoalsFor":
    case "clubGoalsAgainst":
      if (!subject.clubResults?.played) return { missing: "No recorded club results" };
      return round((metric === "clubGoalsFor" ? subject.clubResults.scored : subject.clubResults.conceded) / subject.clubResults.played);
    case "appearances": return record?.appearances ?? ratings.filter((row) => row.minutesPlayed !== 0).length;
    case "minutes": return minutes || { missing: "No recorded minutes" };
    case "rating":
      if (record) return round(record.avgRating);
      return played.length ? average(played.map((row) => row.rating)) : { missing: "No rated appearances" };
    case "leagueTrajectory":
      if (subject.leagues.length < 2) return { missing: "Needs two recorded seasons" };
      return subject.leagues.map((row) => `S${row.season} ${row.country} tier ${row.tier}`).join(" → ");
    case "minutesByTier":
      if (!subject.minutesByTier.size) return { missing: "No league minutes recorded" };
      return [...subject.minutesByTier].sort(([a], [b]) => a - b)
        .map(([tier, total]) => `Tier ${tier} · ${total} min`).join(", ");
    case "ratingTrend": {
      const records = seasonRatings.filter((row) => row.appearances > 0)
        .sort((a, b) => a.season - b.season).slice(-2);
      if (records.length < 2) return { missing: "Needs two rated seasons" };
      return records.map((row) => `S${row.season} · ${round(row.avgRating)}`).join(" → ");
    }
    case "validatedReports": return subject.filingAccuracy.length;
    case "accuracy": return subject.filingAccuracy.length ? `${average(subject.filingAccuracy)}%` : { missing: "No validated reports" };
    case "progressivePasses": return { missing: "Pass start and end positions unavailable" };
    case "xG": return { missing: "Shot locations and chance quality unavailable" };
    case "shotsOnTarget": return { missing: "Shot outcomes unavailable" };
  }
  // Only these explicitly labelled estimates use an attribute model. Small samples widen the error.
  if (!minutes) return { missing: "No recorded minutes" };
  const a = player.attributes;
  const level = metric === "passing" ? a.passing * 0.65 + a.firstTouch * 0.35
    : metric === "aerialDuels" ? a.heading * 0.55 + a.jumping * 0.3 + a.strength * 0.15
    : a.tackling * 0.45 + a.strength * 0.3 + a.anticipation * 0.25;
  const estimate = metric === "passing" ? 55 + level * 2 : 22 + level * 2.7;
  const error = Math.max(0, 1 - minutes / 450) * 7;
  const offset = error ? createRNG(`analysis:${player.id}:${season}:${metric}`).nextFloat(-error, error) : 0;
  return `${Math.max(1, Math.min(99, Math.round(estimate + offset)))}%`;
}

/** Display-only access for callers that do not need evidence eligibility. */
export function readAnalysisMetric(metric: PlayerMetric, subject: AnalysisSubject | undefined, _rng?: RNG): string | number {
  const reading = measureAnalysisMetric(metric, subject);
  return typeof reading === "object" ? reading.missing : reading;
}
