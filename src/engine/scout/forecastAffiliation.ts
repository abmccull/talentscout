import type { AlumniRecord, GameDate, PlayerMovementEvent } from "../core/types";
import { gameDateOrdinal } from "../core/gameDate";

type Placement = Pick<AlumniRecord, "playerId" | "placedSeason" | "placedWeek" | "placedClubId">;

/** Begin with the actual signing. A change on the match week makes its team uncertain. */
export function playedForPlacementClub(record: Placement, date: GameDate, history: readonly PlayerMovementEvent[]): boolean {
  const signed = gameDateOrdinal({ season: record.placedSeason, week: record.placedWeek });
  const until = gameDateOrdinal(date);
  if (until < signed) return false;
  let last = signed;
  let club: string | undefined = record.placedClubId;
  let ambiguous = false;
  for (const move of history) {
    if (move.playerId !== record.playerId || move.type === "contractRenewal") continue;
    const stamp = gameDateOrdinal(move);
    if (stamp < signed || stamp > until || stamp < last) continue;
    if (move.type === "youthSigning" && stamp === signed && move.toClubId === record.placedClubId) continue;
    if (stamp === until) return false;
    const destination = ["retirement", "footballExit", "release"].includes(move.type) ? undefined : move.toClubId;
    ambiguous = stamp === last && (ambiguous || destination !== club);
    last = stamp;
    club = destination;
  }
  return !ambiguous && club === record.placedClubId;
}

/** A whole-season aggregate cannot separate minutes on either side of a transfer or loan. */
export function attributablePlacementSeason(record: Placement, season: number, history: readonly PlayerMovementEvent[]) {
  const startWeek = season === record.placedSeason ? record.placedWeek : 1;
  if (!playedForPlacementClub(record, {season, week: startWeek}, history)) return false;
  return !history.some(move => move.playerId === record.playerId && move.season === season && move.week >= startWeek
    && move.type !== "contractRenewal" && !(move.type === "youthSigning" && move.toClubId === record.placedClubId && move.week === record.placedWeek && season === record.placedSeason));
}
