import type { Activity, GameState, MatchRolePassage } from "../core/types";
import { buildFieldVisit, type FieldVisitAccount } from "../fieldwork/account";
import { describeFieldworkIncident, getFieldworkProblem } from "../fieldwork/incidents";
import { resolvePlayerEntity } from "@/lib/playerResolution";

export interface StaffWitness {
  sourceId: string;
  problemId: string;
  detail: string;
  vantage: "actor" | "partner" | "opponent";
  minute?: number;
}

export function officialStaffWitness(sourceId: string, playerId: string, passage?: MatchRolePassage): StaffWitness | undefined {
  const incident = passage?.fieldwork;
  if (!incident || incident.actorId !== playerId) return;
  return { sourceId, problemId: incident.problemId, detail: describeFieldworkIncident(incident, "actor"), vantage: "actor", minute: passage!.minute };
}

/** Use the first spell from the booked pitch's canonical world. The minute shown to the owner may be unknown here. */
export function localStaffFixture(state: GameState, activity: Activity | undefined, sourceId: string) {
  if (!activity?.observationGround) return;
  const session=state.activeObservationSession;
  const recorded=session?.fieldAccount?.sourceId===sourceId ? session.fieldAccount
    : session?.fieldPitches?.find(pitch=>pitch.account.sourceId===sourceId)?.account;
  if (recorded) {
    // Staff already have the booked team sheet. Keep the owner's anonymous labels private in their copy.
    const roster=new Set(activity.groundRoster);
    return {...recorded,participants:recorded.participants.map(shirt=>{
      const id=recorded.fieldIdentityIndex?.[String(shirt.alias)];
      return !shirt.playerId && id && roster.has(id) ? {...shirt,playerId:id} : shirt;
    })};
  }
  if (!activity.groundRoster?.length) return;
  const roster = activity.groundRoster.flatMap(id => {
    const p = resolvePlayerEntity(state, id)?.player;
    if (!p) return [];
    const club = state.clubs[p.clubId];
    return [{
      id: p.id, name: p.id, position: p.position, clubId: p.clubId,
      team: club && { formation: state.managerProfiles?.[p.clubId]?.preferredFormation, style: club.tacticalStyle?.tacticalIdentity },
      profile: { attributes: p.attributes, naturalRole: p.naturalRole, traits: p.playerTraits }
    }];
  });
  return buildFieldVisit({ sourceId, roster, periods: [1], ground: activity.observationGround, awayClubId: activity.returnOpponent?.clubId });
}

export function localStaffWitness(field: FieldVisitAccount | undefined, playerId: string): StaffWitness | undefined {
  if (!field) return;
  const shirt = field.participants.find(p => p.playerId === playerId);
  if (!shirt) return;
  const alias = String(shirt.alias);
  const incident = field.spells[0]?.incidents.find(i => getFieldworkProblem(i.problemId) && [i.actorId, i.partnerId, i.opponentId].includes(alias));
  if (!incident) return;
  const vantage = incident.actorId === alias ? "actor" : incident.partnerId === alias ? "partner" : "opponent";
  return { sourceId: field.sourceId, problemId: incident.problemId, vantage, detail: describeFieldworkIncident(incident, vantage) };
}
