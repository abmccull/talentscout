import {
  ALL_POSITIONS,
  type Club,
  type DisciplinaryRecord,
  type ManagerProfile,
  type Player,
  type Position,
} from "../core/types";
import { ADJACENT_POSITIONS, getFormationSlots, scoreTacticalFit } from "../firstTeam/systemFit";
import { getBestRole } from "../players/roles";
import type { LoanSelectionPriority } from "../world/loans";
import { getEligibleMatchRoster } from "./eligibleRoster";

export interface LineupRoleFit {
  traits: Player["playerTraits"];
  byPosition: Map<Position, number>;
  slotFit?: LineupSlotFit;
}

export interface LineupSlotFit {
  position: Position;
  secondaryPositions: Player["secondaryPositions"];
  tacticalStyle: Club["tacticalStyle"];
  commonBonus: number;
  byPosition: Record<Position, number>;
}

export type LineupRoleCache = WeakMap<Player["attributes"], LineupRoleFit>;

function lineupSlotFit(player: Player, club: Club, cache?: LineupRoleCache): LineupSlotFit {
  let entry = cache?.get(player.attributes);
  if (!entry || entry.traits !== player.playerTraits) {
    entry = { traits: player.playerTraits, byPosition: new Map() };
    cache?.set(player.attributes, entry);
  }
  const prior = entry.slotFit;
  if (
    prior && prior.position === player.position
    && prior.secondaryPositions === player.secondaryPositions
    && prior.tacticalStyle === club.tacticalStyle
  ) return prior;

  const bonuses = {} as Record<Position, number>;
  for (const target of ALL_POSITIONS) {
    let adjustment: number;
    if (player.position === target) adjustment = 24;
    else if (player.secondaryPositions.includes(target)) adjustment = 10;
    else if (ADJACENT_POSITIONS[player.position]?.includes(target)
        || ADJACENT_POSITIONS[target]?.includes(player.position)) adjustment = -18;
    else {
      bonuses[target] = Number.NEGATIVE_INFINITY;
      continue;
    }
    let roleFit = entry.byPosition.get(target);
    if (roleFit === undefined) {
      roleFit = getBestRole(player, target).suitability;
      entry.byPosition.set(target, roleFit);
    }
    bonuses[target] = adjustment + Math.round(roleFit * 0.15);
  }
  const fit: LineupSlotFit = {
    position: player.position,
    secondaryPositions: player.secondaryPositions,
    tacticalStyle: club.tacticalStyle,
    commonBonus: Math.round(((player.attributes.stamina ?? 10) - 10) * 3)
      + Math.round(scoreTacticalFit(player, club) * 0.17),
    byPosition: bonuses,
  };
  entry.slotFit = fit;
  return fit;
}

/** Select starters, resolving tactical-slot ties in canonical player order. */
export function selectStartingXI(
  club: Club,
  players: Record<string, Player>,
  disciplinaryRecords: Record<string, DisciplinaryRecord> = {},
  loanSelectionPriorities?: ReadonlyMap<string, LoanSelectionPriority>,
  manager?: ManagerProfile,
  roleFitCache?: LineupRoleCache,
  eligible = getEligibleMatchRoster(club, players, disciplinaryRecords),
  matchPositions?: Record<string, Position>,
): Player[] {
  const selectionScore = (player: Player): number => {
    const loanPriority = loanSelectionPriorities?.get(player.id);
    const promisedRoleBonus = loanPriority?.loanClubId === club.id
      ? loanPriority.bonus
      : 0;
    return player.currentAbility + player.form * 2 + promisedRoleBonus;
  };
  const compareSelection = (left: Player, right: Player): number => {
    const scoreDelta = selectionScore(right) - selectionScore(left);
    return scoreDelta !== 0 ? scoreDelta : left.id.localeCompare(right.id);
  };

  if (eligible.length <= 11) return eligible.sort(compareSelection);

  const fillRemainingPlaces = (selected: Player[], remaining: Player[]) => {
    const usedKeeper = selected.some(player => player.position === "GK");
    remaining.sort((a, b) => (usedKeeper ? Number(a.position === "GK") - Number(b.position === "GK") : 0)
      || compareSelection(a, b));
    selected.push(...remaining.slice(0, 11 - selected.length));
  };

  const managerProfile = manager ?? (club as Club & { manager?: ManagerProfile }).manager;
  if (!managerProfile) {
    eligible.sort(compareSelection);
    const selected: Player[] = [];
    const selectedIds = new Set<string>();
    const take = (positions: Set<Position>, limit: number) => {
      for (const player of eligible) {
        if (selected.length >= 11 || limit <= 0) break;
        if (!selectedIds.has(player.id) && positions.has(player.position)) {
          selected.push(player);
          selectedIds.add(player.id);
          limit--;
        }
      }
    };

    take(new Set<Position>(["GK"]), 1);
    take(new Set<Position>(["CB", "LB", "RB"]), 4);
    take(new Set<Position>(["CDM", "CM", "CAM"]), 4);
    take(new Set<Position>(["LW", "RW", "ST"]), 2);

    if (selected.length < 11) fillRemainingPlaces(selected, eligible.filter(player => !selectedIds.has(player.id)));
    return selected;
  }

  const candidatesByPosition: Partial<Record<Position, number>> = {};
  const candidates = eligible.map((player) => {
    const primary = player.position;
    candidatesByPosition[primary] = (candidatesByPosition[primary] ?? 0) + 1;
    for (let i = 0; i < player.secondaryPositions.length; i++) {
      const position = player.secondaryPositions[i];
      if (position !== primary && player.secondaryPositions.indexOf(position) === i) {
        candidatesByPosition[position] = (candidatesByPosition[position] ?? 0) + 1;
      }
    }
    const fit = lineupSlotFit(player, club, roleFitCache);
    const loan = loanSelectionPriorities?.get(player.id);
    const score = player.currentAbility + Math.round(player.form * 6)
      + fit.commonBonus + (loan?.loanClubId === club.id ? loan.bonus : 0);
    return { player, byPosition: fit.byPosition, score, chosen: false };
  });
  // Stable sort retains formation order for repeated positions. Rarer exact
  // alternatives are filled before more heavily covered slots.
  const formationSlots = getFormationSlots(managerProfile.preferredFormation)
    .sort((left, right) => (candidatesByPosition[left] ?? 0) - (candidatesByPosition[right] ?? 0)
      || left.localeCompare(right));

  const selected: Player[] = [];
  for (const position of formationSlots) {
    if (selected.length >= 11) break;
    let best: typeof candidates[number] | undefined;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (const candidate of candidates) {
      if (candidate.chosen) continue;
      const score = candidate.score + candidate.byPosition[position];
      if (score > bestScore || (best && score === bestScore && candidate.player.id.localeCompare(best.player.id) < 0)) {
        best = candidate;
        bestScore = score;
      }
    }
    if (best && Number.isFinite(bestScore)) {
      best.chosen = true;
      selected.push(best.player);
      if (matchPositions && best.player.position !== position) matchPositions[best.player.id] = position;
    }
  }
  if (selected.length < 11) {
    const remaining = candidates.filter(candidate => !candidate.chosen).map(candidate => candidate.player);
    fillRemainingPlaces(selected, remaining);
  }

  return selected;
}
