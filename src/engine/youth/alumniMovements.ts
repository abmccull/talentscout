import type { AlumniCareerUpdate, AlumniRecord, AlumniStatus, Club, InboxMessage, PlayerMovementEvent } from "../core/types";
import { hasRecordedSeniorAppearance } from "./alumniEvidence";

function describeMovement(event: PlayerMovementEvent, clubs: Record<string, Club>): Pick<AlumniCareerUpdate, "type" | "description"> | undefined {
  const destination = clubs[event.toClubId ?? ""]?.name;
  if (event.type === "release") return { type: "released", description: `Released by ${clubs[event.fromClubId ?? ""]?.name ?? "the club"}.` };
  if (!destination) return;
  switch (event.type) {
    case "loanStart": return { type: "loanMove", description: `Joined ${destination} on loan.` };
    case "loanReturn":
    case "loanRecall": return { type: "loanMove", description: `Returned from loan to ${destination}.` };
    case "permanentTransfer":
    case "loanBuyOption": return { type: "transfer", description: `Moved permanently to ${destination}.` };
    case "freeAgentSigning": return { type: "transfer", description: `Signed for ${destination} as a free agent.` };
  }
}

function statusAfterMove(event: PlayerMovementEvent, record: AlumniRecord): AlumniStatus {
  if (event.type === "release") return "released";
  if (event.type === "loanStart") return "loaned";
  if (event.type === "permanentTransfer" || event.type === "loanBuyOption" || event.type === "freeAgentSigning") return "transferred";
  return hasRecordedSeniorAppearance(record) ? "firstTeam" : "academy";
}

/** A change of club alone cannot say whether the player signed, returned or went on loan. */
export function projectAlumniMovements(records: AlumniRecord[], movements: readonly PlayerMovementEvent[],
  clubs: Record<string, Club>, season: number, week: number): { records: AlumniRecord[]; messages: InboxMessage[] } {
  const messages: InboxMessage[] = [];
  if (!records.length || !movements.length) return { records, messages };
  const byPlayer = new Map<string, PlayerMovementEvent[]>();
  for (const event of movements) {
    if (event.season !== season || event.week !== week) continue;
    const events = byPlayer.get(event.playerId) ?? [];
    events.push(event);
    byPlayer.set(event.playerId, events);
  }
  if (!byPlayer.size) return { records, messages };
  const updated = records.map(original => {
    if (original.currentStatus === "retired" || original.placedSeason > season
      || (original.placedSeason === season && original.placedWeek >= week)) return original;
    let record = original;
    for (const event of byPlayer.get(record.playerId) ?? []) {
      const detail = describeMovement(event, clubs);
      if (!detail || record.careerUpdates.some(entry => entry.sourceId === event.id)) continue;
      const update = { ...detail, sourceId: event.id, season, week };
      const permanent = event.type === "permanentTransfer" || event.type === "loanBuyOption";
      record = { ...record, currentClubId: event.toClubId ?? "", currentStatus: statusAfterMove(event, record),
        careerUpdates: [...record.careerUpdates, update],
        milestones: permanent ? [...record.milestones, { ...update, type: "transfer", notified: true }] : record.milestones };
      messages.push({ id: `alumni-movement:${record.id}:${event.id}`, week, season, type: "event", title: "Alumni career update",
        body: update.description, read: false, actionRequired: false, relatedId: record.playerId, relatedEntityType: "player" });
    }
    return record;
  });
  return { records: updated, messages };
}
