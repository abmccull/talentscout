import type { GameState } from "../core/types";

/** Select the real office that the scout can call today. This supplies a destination, never a brief or a delivery. */
export function openingCallRecipient(state: GameState) {
  const opening = state.openingCase;
  if (!opening) return;
  const named = opening.clubId && state.clubs?.[opening.clubId];
  if (named) return named;
  const employer = state.scout.currentClubId && state.clubs?.[state.scout.currentClubId];
  if (employer) return employer;
  const source = opening.sourceContactId && state.contacts?.[opening.sourceContactId];
  const clubs = Object.values(state.clubs ?? {});
  if (source) {
    const office = clubs.find(club => club.name === source.organization);
    if (office) return office;
  }
  const country = state.unsignedYouth?.[opening.youthId]?.country?.trim().toLowerCase();
  if (!country) return;
  const local = clubs.filter(club => state.leagues?.[club.leagueId]?.country?.trim().toLowerCase() === country);
  const activeOffices = new Set(Object.values(state.youthRecruitmentBriefs ?? {}).filter(brief => brief.status === "open").map(brief => brief.clubId));
  return local.sort((a,b) => Number(activeOffices.has(b.id))-Number(activeOffices.has(a.id)) || a.id.localeCompare(b.id))[0];
}
