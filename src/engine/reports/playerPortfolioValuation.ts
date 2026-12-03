import type { Club, GameState, PlayerMovementEvent, ScoutReport } from "@/engine/core/types";
import { isGameDateAtOrAfter } from "@/engine/core/gameDate";
import { readArchivedMovements } from "@/engine/world/archivedMovements";
import type { PlayerMovementArchiveSummary } from "@/engine/world/worldHistoryTypes";

type DateStamp = { season: number; week: number };
type FiledQuote = Pick<ScoutReport, "id" | "playerId" | "scoutId" | "submittedSeason" | "submittedWeek" | "revision" | "estimatedValue" | "estimatedValueRange">;
type ValuationSource = Pick<GameState, "currentSeason" | "currentWeek" | "worldHistory"> & {
  scout: { id: string };
  reports: Readonly<Record<string, FiledQuote>>;
  clubs: Readonly<Record<string, Pick<Club, "name">>>;
  unsignedYouth?: Readonly<Record<string, { player: { id: string } }>>;
  playerMovementHistory?: readonly PlayerMovementEvent[];
};

export interface PortfolioEstimate extends DateStamp {
  reportId: string;
  /** The scout's filed central estimate. It need not bisect the filed range. */
  midpoint: number;
  range?: [number, number];
}

type RegistrationChange = Exclude<PlayerMovementEvent["type"], "contractRenewal" | "retirement" | "footballExit">;

export interface PortfolioMovement extends DateStamp {
  id: string;
  type: RegistrationChange;
  fromClubId?: string;
  fromClubName?: string;
  toClubId?: string;
  toClubName?: string;
  /** Club-to-club consideration, including loan fees. Undefined if not applicable or unrecorded. */
  fee?: number;
}

export interface PlayerPortfolioValuation {
  estimates: PortfolioEstimate[];
  latestEstimate?: PortfolioEstimate;
  movements: PortfolioMovement[];
}

function isRetainedDate(date: DateStamp, now: DateStamp): boolean {
  return Number.isSafeInteger(date.season) && date.season > 0
    && Number.isSafeInteger(date.week) && date.week > 0 && isGameDateAtOrAfter(now, date);
}

function newestFirst(left: DateStamp, right: DateStamp): number {
  return right.season - left.season || right.week - left.week;
}

function registrationChange(type: PlayerMovementEvent["type"]): type is RegistrationChange {
  return type === "permanentTransfer" || type === "loanBuyOption" || type === "youthSigning"
    || type === "freeAgentSigning" || type === "loanStart" || type === "loanReturn"
    || type === "loanRecall" || type === "release";
}

function movementFee(type: RegistrationChange, recorded?: number): number | undefined {
  // The lifecycle's generic fee on an unattached signing can be the player's signing bonus.
  if (type === "freeAgentSigning" || type === "youthSigning") return 0;
  if (type !== "permanentTransfer" && type !== "loanBuyOption" && type !== "loanStart") return undefined;
  return recorded !== undefined && Number.isFinite(recorded) && recorded >= 0 ? recorded : undefined;
}

/** Read the facts retained for this player, without reading a simulated player price or ability. */
export function getPlayerPortfolioValuation(state: ValuationSource, playerId: string, sinceSeason = 1): PlayerPortfolioValuation {
  const now = { season: state.currentSeason, week: state.currentWeek };
  const canonicalId = (id: string) => state.unsignedYouth?.[id]?.player.id ?? id;
  const subjectId = canonicalId(playerId);
  const estimates = Object.values(state.reports ?? {})
    .filter(report => report.submittedSeason >= sinceSeason && canonicalId(report.playerId) === subjectId && report.scoutId === state.scout.id && report.id
      && isRetainedDate({ season: report.submittedSeason, week: report.submittedWeek }, now)
      && Number.isFinite(report.estimatedValue) && report.estimatedValue > 0)
    .sort((left, right) => right.submittedSeason - left.submittedSeason || right.submittedWeek - left.submittedWeek
      || (right.revision ?? 0) - (left.revision ?? 0) || left.id.localeCompare(right.id))
    .map((report): PortfolioEstimate => {
      const range = report.estimatedValueRange;
      const midpoint = report.estimatedValue;
      const hasRange = Array.isArray(range) && range.length === 2
        && Number.isFinite(range[0]) && range[0] >= 0 && range[0] <= midpoint
        && Number.isFinite(range[1]) && range[1] >= midpoint;
      return { reportId: report.id, season: report.submittedSeason, week: report.submittedWeek, midpoint,
        ...(hasRange ? { range: [range[0], range[1]] } : {}) };
    });

  const retained = new Map<string, PortfolioMovement>();
  const addMovement = (event: PlayerMovementArchiveSummary, season: number) => {
    if (season < sinceSeason || canonicalId(event.playerId) !== subjectId || !event.id || !registrationChange(event.type)
      || !isRetainedDate({ season, week: event.week }, now)) return;
    const prior = retained.get(event.id);
    const sameEvent = prior?.type === event.type && prior.week === event.week && prior.season === season ? prior : undefined;
    const fromClubId = event.fromClubId || sameEvent?.fromClubId;
    const toClubId = event.toClubId || sameEvent?.toClubId;
    const fee = movementFee(event.type, event.fee ?? sameEvent?.fee);
    retained.set(event.id, {
      id: event.id, season, week: event.week, type: event.type,
      ...(fromClubId ? { fromClubId, fromClubName: state.clubs[fromClubId]?.name } : {}),
      ...(toClubId ? { toClubId, toClubName: state.clubs[toClubId]?.name } : {}),
      ...(fee !== undefined ? { fee } : {}),
    });
  };
  for (const season of state.worldHistory?.seasons ?? []) {
    if (season.season < sinceSeason || season.season > now.season) continue;
    for (const event of readArchivedMovements(season)) addMovement(event, season.season);
  }
  for (const event of state.playerMovementHistory ?? []) addMovement(event, event.season);
  // Canonical IDs carry the ledger sequence; numeric order preserves transfers within the same week.
  const movements = [...retained.values()].sort((left, right) =>
    newestFirst(left, right) || right.id.localeCompare(left.id, "en", { numeric: true }));
  return { estimates, latestEstimate: estimates[0], movements };
}
