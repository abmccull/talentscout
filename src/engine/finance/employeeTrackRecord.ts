import type { FinancialRecord, GameDate, GameState, PlayerMovementEvent, StaffFeeUnit, StaffScoutingWorkProduct } from "../core/types";
import { knownScoutingIds } from "@/lib/playerResolution";

type LedgerEntry = FinancialRecord["transactions"][number];

/** Apportion whole pounds by cumulative unit boundaries; any owner or untraceable
 * unit keeps its original share. Repeated submission of a unit cannot add cash. */
export function paidStaffShares(fee: number, total: number, units?: StaffFeeUnit[]): Pick<LedgerEntry, "employeeShares"> {
  if (!Number.isSafeInteger(fee) || fee <= 0 || !Number.isSafeInteger(total) || total < 1 || !units?.length) return {};
  const claimed = new Set<number>();
  const shares = new Map<string, NonNullable<LedgerEntry["employeeShares"]>[number]>();
  for (const { employeeId, sourceId, unit } of units) {
    if (!employeeId || !sourceId || !Number.isInteger(unit) || unit < 0 || unit >= total || claimed.has(unit)) continue;
    claimed.add(unit);
    const share = shares.get(employeeId) ?? { employeeId, amount: 0, sources: [], units: 0, totalUnits: total };
    share.amount += Math.floor((unit + 1) * fee / total) - Math.floor(unit * fee / total);
    share.units++;
    if (!share.sources.includes(sourceId)) share.sources.push(sourceId);
    shares.set(employeeId, share);
  }
  return shares.size ? { employeeShares: [...shares.values()] } : {};
}

export interface StaffHistoryEntry extends GameDate {
  id: string;
  label: string;
  cash?: number;
  reputation?: number;
}

/** Only a new regional discovery can establish the employee as the source.
 * An instruction to inspect a named player, or reviewing a familiar player again, cannot claim them. */
export function staffDiscoveryDate(
  state: GameState, product: StaffScoutingWorkProduct,
): GameDate | undefined {
  if (product.originatedOn) return product.originatedOn;
  if (product.fieldworkType !== "regionalSearch" || product.fixtureVisit?.firstAgencySighting === false) return;
  const id = product.playerId;
  const known = knownScoutingIds(state, false);
  const alreadyKnown = known.has(id) || (product.unsignedYouthId && known.has(product.unsignedYouthId))
    || state.finances?.staffWorkProducts.some(row => row.playerId === id && row.originatedOn);
  if (!alreadyKnown) return { week: state.currentWeek, season: state.currentSeason };
}

/** Exposure only follows client delivery. Waiting to sign off is the owner's responsibility. */
export function clientStandingAfterStaffDelivery(
  current: number, rawQuality: number, signedQuality: number,
): number {
  if (!Number.isFinite(current)) return current;
  const change = signedQuality >= 75 ? 0.5 : rawQuality < 55 ? -0.5 : 0;
  return Math.min(100, Math.max(0, current + change));
}

export function staffOriginAt(finances: FinancialRecord, playerId: string, cutoff: GameDate) {
  return finances.staffWorkProducts?.find(work => work.playerId === playerId && work.originatedOn
    && (work.originatedOn.season < cutoff.season
      || (work.originatedOn.season === cutoff.season && work.originatedOn.week <= cutoff.week)));
}

export function recordStaffYouthRegistration(finances: FinancialRecord, move: PlayerMovementEvent,
  pitched: GameDate, playerName: string, reputationChange: number): FinancialRecord {
  if (finances.careerPath !== "independent" || move.type !== "youthSigning") return finances;
  const origin = staffOriginAt(finances, move.playerId, pitched);
  if (!origin || origin.youthRegistration) return finances;
  const youthRegistration = { week: move.week, season: move.season, movementId: move.id, playerName, reputationChange };
  const legacyReference = "youth-placement:" + move.id + ":placementFee";
  return { ...finances, staffWorkProducts: finances.staffWorkProducts.map(work => work.id === origin.id ? { ...work, youthRegistration } : work),
    transactions: finances.transactions.map(entry => entry.referenceId === legacyReference && entry.amount > 0
      ? { ...entry, employeeCredit: { employeeId: origin.employeeId, kind: "placement", label: playerName + " · registration fee paid" } }
      : entry) };
}

function creditKind(entry: LedgerEntry, employeeId: string) {
  if (entry.employeeCredit) return entry.employeeCredit.employeeId === employeeId ? entry.employeeCredit.kind : undefined;
  // These older records encode an exact employee ID even after save compaction.
  if (entry.referenceId?.startsWith("monthly-finance:") && entry.referenceId.endsWith(":employee:" + employeeId)) return "salary";
  if (entry.referenceId === `admin-saving:${employeeId}:s${entry.season}w${entry.week}`) return "saving";
  if (entry.referenceId === "employee-dismissal:" + employeeId) return "otherCost";
}

/** Derive contribution from retained work, signed registrations and the cash ledger.
 * Earned-but-unpaid amounts, promises and estimated player values never enter these totals. */
export function getEmployeeTrackRecord(finances: FinancialRecord, employeeId: string) {
  const history: StaffHistoryEntry[] = [];
  let leads = 0, signedOff = 0, delivered = 0;
  const registrations = new Set<string>();
  let salaryPaid = 0, trainingPaid = 0, otherCosts = 0, savings = 0, revenue = 0;
  let reputationGained = 0, reputationLost = 0;
  for (const work of finances.staffWorkProducts ?? []) {
    if (work.employeeId !== employeeId) continue;
    leads++;
    const subject = work.subjectName ?? "a player";
    history.push({ id: "work:" + work.id, week: work.createdWeek, season: work.createdSeason,
      label: "Filed a scouting lead on " + subject });
    if (work.originatedOn) history.push({ ...work.originatedOn, id: "source:" + work.id,
      label: "Agency retained the first lead on " + subject });
    if (work.reviewerId) signedOff++;
    if (work.youthRegistration) {
      const { movementId, playerName, week, season, reputationChange } = work.youthRegistration;
      registrations.add(movementId);
      reputationGained += Math.max(0, reputationChange);
      reputationLost += Math.max(0, -reputationChange);
      history.push({ id: "registration:" + movementId, week, season,
        label: "Registration of " + playerName, ...(reputationChange ? { reputation: reputationChange } : {}) });
    }
    for (const credit of work.seniorRegistrations ?? []) {
      if (credit.staffId !== employeeId || credit.staffWorkId !== work.id || registrations.has(credit.movementId)) continue;
      registrations.add(credit.movementId);
      reputationGained += Math.max(0,credit.delta);
      history.push({ id:"registration:"+credit.movementId, week:credit.week, season:credit.season,
        label:"Registration of "+credit.playerName, ...(credit.delta && { reputation:credit.delta }) });
    }
    if (work.status !== "delivered") continue;
    delivered++;
    const change = work.clientReputationChange ?? 0;
    reputationGained += Math.max(0, change);
    reputationLost += Math.max(0, -change);
    history.push({ id: "delivery:" + work.id, week: work.reviewedWeek ?? work.createdWeek,
      season: work.reviewedSeason ?? work.createdSeason, label: "Client received the report on " + subject,
      ...(change ? { reputation: change } : {}) });
  }
  for (const agreement of finances.agencyPlacementAgreements ?? []) {
    if (agreement.staffOrigin?.employeeId !== employeeId || registrations.has(agreement.movementId)) continue;
    registrations.add(agreement.movementId);
    history.push({ id: agreement.id, ...agreement.signed,
      label: "Registration of " + agreement.staffOrigin.playerName });
  }
  const seen = new Set<string>();
  for (const [index, entry] of (finances.transactions ?? []).entries()) {
    const share = !entry.employeeCredit && entry.employeeShares?.find(item => item.employeeId === employeeId);
    const kind = share ? "clientFee" : creditKind(entry, employeeId);
    if (!kind || !entry.amount) continue;
    const id = entry.referenceId ?? "ledger:" + index;
    if (seen.has(id)) continue;
    seen.add(id);
    const amount = share ? share.amount : entry.amount;
    if (kind === "salary" && amount < 0) salaryPaid -= amount;
    else if (kind === "training" && amount < 0) trainingPaid -= amount;
    else if (kind === "otherCost" && amount < 0) otherCosts -= amount;
    else if (kind === "saving" && amount > 0) savings += amount;
    else if ((kind === "placement" || kind === "clientFee") && amount > 0) revenue += amount;
    else continue;
    history.push({ id, week: entry.week, season: entry.season,
      label: share ? entry.description + " · " + share.units + " of " + share.totalUnits + " units"
        : entry.employeeCredit?.label ?? entry.description, cash: amount });
  }
  const retainedAnalystUses = (finances.analystReviews ?? []).filter(review =>
    review.analystEmployeeId === employeeId && review.status === "consumed").length;
  const analystReviewsUsed = finances.employeeAnalystUses?.[employeeId] ?? retainedAnalystUses;
  const retainersWon = finances.employeeRetainersWon?.[employeeId]
    ?? (finances.retainerContracts ?? []).filter(contract => contract.sourcedByEmployeeId === employeeId).length;
  history.sort((left, right) => right.season - left.season || right.week - left.week || left.id.localeCompare(right.id));
  return { leads, signedOff, delivered, placements: registrations.size, salaryPaid, trainingPaid, otherCosts, savings, revenue,
    reputationGained, reputationLost, analystReviewsUsed, retainersWon,
    net: revenue + savings - salaryPaid - trainingPaid - otherCosts, history };
}
