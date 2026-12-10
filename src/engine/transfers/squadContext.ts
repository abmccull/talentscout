import type { Club, ManagerProfile, Player, Position } from "@/engine/core/types";
import { formationPositions, parseFormation } from "@/engine/firstTeam/systemFit";

type Contributors = { total: number; weights: Array<{ id: string; weight: number }>; ids: Set<string> };
const squadDepth = new WeakMap<Record<string, Player>, WeakMap<string[], Map<Position, Contributors>>>();
const managerFormations = new WeakMap<ManagerProfile, { formation: string; positions: ReadonlySet<Position> }>();
const emptyPositions: ReadonlySet<Position> = new Set();

function indexPositions(ids: readonly string[], players: Record<string, Player>): Map<Position, Contributors> {
  const positions = new Map<Position, Contributors>();
  const addContribution = (position: Position, id: string, weight: number) => {
    let contributors = positions.get(position);
    if (!contributors) {
      contributors = { total: 0, weights: [], ids: new Set() };
      positions.set(position, contributors);
    }
    if (contributors.ids.has(id)) return;
    contributors.weights.push({ id, weight });
    contributors.ids.add(id);
    contributors.total += weight;
  };
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i];
    const member = players[id];
    if (!member) continue;
    addContribution(member.position, id, 1);
    const secondary = member.secondaryPositions;
    if (secondary && secondary.length > 0) {
      for (let j = 0; j < secondary.length; j += 1) {
        const position = secondary[j];
        if (position !== member.position) {
          addContribution(position, id, 0.35);
        }
      }
    }
  }
  return positions;
}

export function transferFormationPositions(manager?: ManagerProfile): ReadonlySet<Position> {
  if (!manager) return emptyPositions;
  const formation = manager.preferredFormation;
  const cached = managerFormations.get(manager);
  if (cached && cached.formation === formation) return cached.positions;
  const parsed = formation && parseFormation(formation);
  const positions = parsed ? formationPositions(parsed.defenders, parsed.midfielders, parsed.forwards) : emptyPositions;
  managerFormations.set(manager, { formation, positions });
  return positions;
}

/** Each buyer and seller sees the same senior squad, excluding the player being assessed. */
export function transferPositionCoverage(
  player: Pick<Player, "id" | "position">,
  club: Club | undefined,
  players: Record<string, Player>,
): number {
  if (!club) return 0;
  let clubs = squadDepth.get(players);
  if (!clubs) {
    clubs = new WeakMap();
    squadDepth.set(players, clubs);
  }
  let positions = clubs.get(club.playerIds);
  if (!positions) {
    positions = indexPositions(club.playerIds, players);
    clubs.set(club.playerIds, positions);
  }
  const contributors = positions.get(player.position);
  if (!contributors) return 0;
  if (!contributors.ids.has(player.id)) return contributors.total;
  // Summing in roster order preserves threshold comparisons at 1.35 and 2.35.
  return contributors.weights.reduce((total, member) => member.id === player.id ? total : total + member.weight, 0);
}
