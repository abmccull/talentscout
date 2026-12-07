import type { GameState, LeagueAward } from "./types";
import { readArchivedMovements } from "../world/archivedMovements";
import { readArchivedPlayerSeason } from "../world/archivedSeasonSnapshots";
import { readSeasonRating, seasonRatingYear } from "../players/seasonRatings";
import { collectSeasonPerformances } from "../world/worldHistory";
import type { PlayerMovementArchiveSummary, PlayerSeasonPerformance } from "../world/worldHistoryTypes";

type Performance = Pick<PlayerSeasonPerformance, "goals" | "appearances" | "averageRating">;
const MIN_RATED_APPEARANCES = 6;

function isMeasured(row: Performance | undefined): row is Performance {
  return row !== undefined && Number.isSafeInteger(row.appearances) && row.appearances > 0
    && Number.isSafeInteger(row.goals) && row.goals >= 0
    && Number.isFinite(row.averageRating) && row.averageRating >= 0 && row.averageRating <= 10;
}

export function generateRecordedLeagueAwards(state: GameState, season: number, youthMaxAge: number): LeagueAward[] {
  const players = { ...state.retiredPlayers, ...state.players };
  const archive = state.worldHistory?.seasons.find(row => row.season === season);
  const historicRows = (archive?.players ?? []).map(readArchivedPlayerSeason);
  const historicPlayers = new Map(historicRows.map(row => [row.playerId, row]));
  const playerName = (id: string) => {
    const player = players[id] ?? historicPlayers.get(id);
    return player?.firstName && player.lastName ? `${player.firstName} ${player.lastName}` : undefined;
  };
  const seasonAge = (id: string) => historicPlayers.get(id)?.age
    ?? players[id].age - (state.players[id] ? Math.max(0, state.currentSeason - season) : 0);

  // All roster players keep season totals, including players outside the bounded public archive.
  // Only a still-live season can use raw fixtures, since old fixtures may already have been pruned.
  const performances = new Map<string, Performance>();
  for (const player of Object.values(players)) {
    const row = readSeasonRating(player.seasonRatings?.find(record => seasonRatingYear(record) === season));
    if (row) performances.set(player.id, { ...row, averageRating: row.avgRating });
  }
  for (const row of historicRows) {
    if (isMeasured(row.performance)) performances.set(row.playerId, row.performance);
  }
  if (state.currentSeason === season) {
    for (const [id, row] of collectSeasonPerformances({ fixtures: state.fixtures ?? {}, matchRatings: state.matchRatings ?? {} }, season)) {
      performances.set(id, row);
    }
  }
  const candidates = [...performances].filter(([id, row]) => playerName(id) && isMeasured(row));
  const byRating = ([a, left]: [string, Performance], [b, right]: [string, Performance]) =>
    right.averageRating - left.averageRating || right.appearances - left.appearances || a.localeCompare(b);

  const awards: LeagueAward[] = [];
  const scorer = candidates.filter(([, row]) => row.goals > 0)
    .sort((a, b) => b[1].goals - a[1].goals || byRating(a, b))[0];
  if (scorer) {
    const [id, row] = scorer;
    awards.push({ id: "golden-boot", name: "Season Scoring Leader", relatedPlayerId: id,
      description: "Most recorded goals this season.",
      stat: `${playerName(id)} — ${row.goals} ${row.goals === 1 ? "goal" : "goals"}`, evidenceSource: "recordedSeasonFacts" });
  }

  const young = candidates.filter(([id, row]) => row.appearances >= MIN_RATED_APPEARANCES
    && seasonAge(id) >= 0 && seasonAge(id) <= youthMaxAge).sort(byRating)[0];
  if (young) {
    const [id, row] = young;
    awards.push({ id: "best-young-player", name: "Best Young Player", relatedPlayerId: id,
      description: `Highest recorded average rating among players aged ${youthMaxAge} or under with at least ${MIN_RATED_APPEARANCES} appearances.`,
      stat: `${playerName(id)} (${seasonAge(id)}) — ${row.averageRating.toFixed(1)} average rating, ${row.appearances} appearances`,
      evidenceSource: "recordedSeasonFacts" });
  }

  const movements = new Map<string, PlayerMovementArchiveSummary>();
  if (archive) for (const row of readArchivedMovements(archive)) movements.set(row.id, row);
  for (const row of state.playerMovementHistory ?? []) {
    if (row.season === season) movements.set(row.id, row);
  }
  const transfer = [...movements.values()].filter(row => (row.type === "permanentTransfer" || row.type === "loanBuyOption")
    && row.fromClubId && row.toClubId && row.fromClubId !== row.toClubId && playerName(row.playerId)
    && typeof row.fee === "number" && Number.isFinite(row.fee) && row.fee > 0)
    .sort((a, b) => b.fee! - a.fee! || a.id.localeCompare(b.id))[0];
  if (transfer) {
    const fee = transfer.fee!.toLocaleString("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });
    awards.push({ id: "biggest-transfer", name: "Biggest Transfer", relatedPlayerId: transfer.playerId,
      description: "Largest recorded fee paid for a permanent transfer this season.",
      stat: `${playerName(transfer.playerId)} — ${state.clubs[transfer.toClubId!]?.name ?? "New club"} (${fee})`,
      evidenceSource: "recordedSeasonFacts" });
  }

  // Older saves can contain partial seasonRatings. Require the previous immutable
  // season snapshot before claiming an improvement.
  const prior = new Map(state.worldHistory?.seasons.find(row => row.season === season - 1)?.players
    .map(readArchivedPlayerSeason).map(row => [row.playerId, row.performance]));
  const discoveries = state.discoveryRecords.filter(row => row.discoveredSeason === season)
    .flatMap(({ playerId }) => {
      const current = performances.get(playerId), previous = prior.get(playerId);
      if (!playerName(playerId) || !isMeasured(current) || !isMeasured(previous)
        || current.appearances < MIN_RATED_APPEARANCES || previous.appearances < MIN_RATED_APPEARANCES) return [];
      const improvement = Math.round((current.averageRating - previous.averageRating) * 10) / 10;
      return improvement > 0 ? [{ playerId, current, previous, improvement }] : [];
    }).sort((a, b) => b.improvement - a.improvement || b.current.averageRating - a.current.averageRating
      || a.playerId.localeCompare(b.playerId));
  const breakthrough = discoveries[0];
  if (breakthrough) {
    const { playerId, current, previous, improvement } = breakthrough;
    awards.push({ id: "breakthrough-discovery", name: "Breakthrough Discovery", relatedPlayerId: playerId,
      description: "Largest recorded season-to-season rating improvement among your discoveries this season.",
      stat: `${playerName(playerId)} — ${previous.averageRating.toFixed(1)} to ${current.averageRating.toFixed(1)} average rating (+${improvement.toFixed(1)})`,
      evidenceSource: "recordedSeasonFacts" });
  }
  return awards;
}
