import type { TournamentEvent } from "../core/types";
import { resolveGroundBooking, type GroundSnapshot } from "../world/observationGrounds";
import { bookTournamentEdition } from "../youth/tournamentGround";

export interface TournamentPitchPlan {
  version: 1;
  pitches: {
    id: string;
    name: string;
    ground: GroundSnapshot;
    participantIds: string[];
    identifiableIds: string[];
  }[];
}

/** The edition owns its pitches. The two public group matches take place simultaneously. */
export function buildTournamentPitchPlan(
  booked: GroundSnapshot,
  edition: TournamentEvent,
  rosterFor: (ground: GroundSnapshot, alreadyPlaying: ReadonlySet<string>) => readonly string[],
  publicNames: (ground: GroundSnapshot, roster: string[]) => readonly string[],
): TournamentPitchPlan | undefined {
  if (booked.setting !== "tournament" || booked.season !== edition.season ||
      booked.week < edition.startWeek || booked.week > edition.endWeek) return;
  const assignment = edition.groundAssignment ?? bookTournamentEdition(edition, booked.subRegionName);
  if (assignment.groundId !== booked.groundId || !assignment.groupPitchIds.includes(booked.pitchId)) return;
  const alreadyPlaying = new Set<string>();
  const pitches: TournamentPitchPlan["pitches"] = [];
  // Resolve both matches in the edition's order, independently of which the owner visits first.
  for (const id of assignment.groupPitchIds) {
    const ground = id === booked.pitchId ? booked : resolveGroundBooking({
      seed: edition.id, country: assignment.country, setting: "tournament", groundId: assignment.groundId,
      pitchId: id, subRegionName: assignment.subRegionName, season: booked.season, week: booked.week,
      day: booked.day, stage: "group",
    });
    if (ground.pitchId !== id) return;
    const participantIds = [...new Set(rosterFor(ground, alreadyPlaying))].filter(player => !alreadyPlaying.has(player));
    if (participantIds.length < 2) return;
    for (const player of participantIds) alreadyPlaying.add(player);
    const inMatch = new Set(participantIds);
    pitches.push({ id, name: ground.pitchName, ground, participantIds,
      identifiableIds: [...new Set(publicNames(ground, participantIds))].filter(player => inMatch.has(player)) });
  }
  return { version: 1, pitches: pitches.sort((a, b) => Number(b.id === booked.pitchId) - Number(a.id === booked.pitchId)) };
}
