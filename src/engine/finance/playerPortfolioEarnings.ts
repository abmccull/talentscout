import type { FinancialRecord, GameState, PlacementFeeRecord } from "../core/types";

type Transaction = FinancialRecord["transactions"][number];
export type PortfolioSellOnStatus = "conditional" | "away" | "ended" | "unverified" | "none";

export interface PortfolioPlacementEarnings {
  recordId: string;
  clubId: string;
  week: number;
  season: number;
  placementFee: number;
  sellOnReceipts: number;
  /** Fraction of a qualifying onward transfer, as registered at signing. */
  sellOnRate: number;
  /** Ceiling on a qualifying receipt under the recorded terms. */
  sellOnCap: number;
  sellOnStatus: PortfolioSellOnStatus;
}

export interface PlayerPortfolioEarnings {
  playerId: string;
  placementFees: number;
  sellOnReceipts: number;
  totalEarned: number;
  placements: PortfolioPlacementEarnings[];
}

export interface PortfolioEarnings {
  players: PlayerPortfolioEarnings[];
  /** Retained first-placement bonus receipts carry no player ID. */
  unallocatedWelcomeBonus: number;
  /** Historical sell-on income whose individual placement cannot be identified. */
  unallocatedSellOnReceipts: number;
}

function positive(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/** Hypothetical proceeds of this sale price. Reading an estimate never settles a transfer. */
export function estimateResaleProceeds(
  placement: PortfolioPlacementEarnings,
  hypotheticalTransferFee: number,
): number {
  if (placement.sellOnStatus !== "conditional" || !positive(hypotheticalTransferFee)) return 0;
  return Math.min(placement.sellOnCap, Math.round(hypotheticalTransferFee * placement.sellOnRate));
}

function linkedDestination(tx: Transaction, record: PlacementFeeRecord): string | undefined {
  const prefix = `sell-on:${record.id}:${record.playerId}:`;
  const date = `:s${tx.season}w${tx.week}`;
  if (!tx.referenceId?.startsWith(prefix) || !tx.referenceId.endsWith(date)) return undefined;
  const endpoints = tx.referenceId.slice(prefix.length, -date.length);
  for (const source of [record.clubId, "unknown-source"]) {
    if (!endpoints.startsWith(source + ":")) continue;
    const destination = endpoints.slice(source.length + 1);
    if (destination && destination !== record.clubId) return destination;
  }
  return undefined;
}

function validTerms(record: PlacementFeeRecord): boolean {
  return record.hasSellOnClause === true && positive(record.sellOnPercentage) > 0
    && record.sellOnPercentage <= 1 && positive(record.earnedFee) > 0;
}

function clauseStatus(
  state: GameState, playerId: string, record: PlacementFeeRecord, retired: Set<string>,
  loanParents: Map<string, string>,
): PortfolioSellOnStatus {
  if (record.hasSellOnClause === false) return "none";
  if (!validTerms(record)) return "unverified";
  if (retired.has(playerId) || state.retiredPlayers?.[playerId]) return "ended";
  const player = state.players?.[playerId];
  if (player) {
    const registeredOwner = player.contractClubId ?? player.loanParentClubId ?? loanParents.get(playerId);
    if (player.onLoan && !registeredOwner) return "unverified";
    const owner = registeredOwner ?? player.clubId;
    if (owner === "") return "away";
    if (!owner) return "unverified";
    return owner === record.clubId ? "conditional" : "away";
  }
  // Alumni and unsigned-youth records can outlive the player's original contract.
  const alumnus = state.alumniRecords?.find(row => row.playerId === playerId && row.placedClubId === record.clubId);
  if (alumnus?.currentStatus === "released" || alumnus?.currentStatus === "transferred") return "away";
  return "unverified";
}

/** Attribute cash only through settlement IDs. Market values, birthdays, club bonuses
 * and sporting milestones do not change money previously earned by the agency. */
export function selectPlayerPortfolioEarnings(state: GameState): PortfolioEarnings {
  const finances = state.finances;
  const players = new Map<string, PlayerPortfolioEarnings>();
  function playerRow(id: string): PlayerPortfolioEarnings {
    const playerId = state.unsignedYouth?.[id]?.player?.id ?? id;
    let row = players.get(playerId);
    if (!row) {
      row = { playerId, placementFees: 0, sellOnReceipts: 0, totalEarned: 0, placements: [] };
      players.set(playerId, row);
    }
    return row;
  }
  for (const alumnus of state.alumniRecords ?? []) {
    if (alumnus.playerId) playerRow(alumnus.playerId);
  }

  const receipts = new Map<string, Transaction>();
  const sales: Transaction[] = [];
  let unallocatedWelcomeBonus = 0;
  let postedSellOns = 0;
  for (const tx of finances?.transactions ?? []) {
    const id = tx.referenceId;
    if (!id || !positive(tx.amount) || tx.kind === "openingBalance" || receipts.has(id)) continue;
    receipts.set(id, tx);
    if (id === `welcome:first-placement:s${tx.season}w${tx.week}`) unallocatedWelcomeBonus += tx.amount;
    if (id.startsWith("sell-on:")) {
      postedSellOns += tx.amount;
      sales.push(tx);
    }
  }

  const records = new Map<string, PlacementFeeRecord>();
  for (const record of finances?.placementFeeRecords ?? []) {
    if (record?.id && record.playerId && record.clubId && !records.has(record.id)) records.set(record.id, record);
  }
  const actualSellOns = new Map<string, number>();
  let attributedSellOns = 0;
  for (const sale of sales) {
    // Both IDs can contain colons, so match the actual identities rather than
    // splitting the reference into a guessed player/club pair. Ambiguity stays unassigned.
    let matched: PlacementFeeRecord | undefined;
    for (const record of records.values()) {
      const destination = linkedDestination(sale, record);
      if (!destination) continue;
      if (matched) {
        matched = undefined;
        break;
      }
      matched = record;
    }
    if (!matched) continue;
    const id = matched.id;
    actualSellOns.set(id, (actualSellOns.get(id) ?? 0) + sale.amount);
    attributedSellOns += sale.amount;
  }

  const retired = new Set(state.retiredPlayerIds ?? []);
  for (const event of state.playerMovementHistory ?? []) {
    if (event.type === "retirement" || event.type === "footballExit") retired.add(event.playerId);
  }
  for (const alumnus of state.alumniRecords ?? []) {
    if (alumnus.currentStatus === "retired") retired.add(alumnus.playerId);
  }
  const loanParents = new Map<string, string>();
  for (const loan of state.activeLoans ?? []) {
    if (loan.status === "active" && loan.parentClubId) loanParents.set(loan.playerId, loan.parentClubId);
  }
  for (const record of records.values()) {
    const row = playerRow(record.playerId);
    const receipt = record.id.startsWith("pf_") ? receipts.get(record.id.slice(3)) : undefined;
    const posted = receipt && (!receipt.category || receipt.category === "placement")
      && (!receipt.counterpartyId || receipt.counterpartyId === record.clubId)
      && receipt.week === record.week && receipt.season === record.season;
    // The fee book survives truncation of the rolling transaction list.
    const placementFee = posted ? receipt.amount : positive(record.earnedFee);
    const sellOnReceipts = actualSellOns.get(record.id) ?? 0;
    const sellOnStatus = clauseStatus(state, row.playerId, record, retired, loanParents);
    const hasTerms = validTerms(record);
    row.placements.push({
      recordId: record.id, clubId: record.clubId, week: record.week, season: record.season,
      placementFee, sellOnReceipts, sellOnStatus,
      sellOnRate: hasTerms ? record.sellOnPercentage : 0,
      sellOnCap: hasTerms ? Math.max(1_000, 2 * record.earnedFee) : 0,
    });
    row.placementFees += placementFee;
    row.sellOnReceipts += sellOnReceipts;
    row.totalEarned = row.placementFees + row.sellOnReceipts;
  }
  let contractedResaleCash = 0;
  for (const agreement of finances?.agencyPlacementAgreements ?? []) {
    const row = playerRow(agreement.playerId);
    let placementFee = 0;
    let sellOnReceipts = 0;
    for (const clause of agreement.clauses) {
      const received = positive(clause.paidAmount);
      if (clause.kind === "firstResale") sellOnReceipts += received;
      else placementFee += received;
    }
    // The agreement view owns its conditional terms. A legacy repeatable right
    // must never be inferred from one of these first-sale-only contracts.
    row.placements.push({ recordId: agreement.id, clubId: agreement.clubId,
      season: agreement.signed.season, week: agreement.signed.week, placementFee, sellOnReceipts,
      sellOnRate: 0, sellOnCap: 0, sellOnStatus: "none" });
    contractedResaleCash += sellOnReceipts;
    row.placementFees += placementFee;
    row.sellOnReceipts += sellOnReceipts;
    row.totalEarned = row.placementFees + row.sellOnReceipts;
  }
  for (const row of players.values()) {
    row.placements.sort((a, b) => b.season - a.season || b.week - a.week || a.recordId.localeCompare(b.recordId));
  }
  return {
    players: [...players.values()], unallocatedWelcomeBonus,
    unallocatedSellOnReceipts: Math.max(postedSellOns, positive(finances?.sellOnRevenue) - contractedResaleCash) - attributedSellOns,
  };
}
