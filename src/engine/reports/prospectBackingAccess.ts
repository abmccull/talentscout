import { canIntroduceAtClub, isClubBlacklisted } from "../network/clubAccess";
import type { GameState, Position, ScoutReport } from "../core/types";
import type { ProspectBackingCase } from "../core/types/prospectBacking";
import { gameDateOrdinal } from "../core/gameDate";
import { getCommissionDisclosureRisk } from "../youth/caseWork";
import { canPitchPlacementReport } from "../youth/placementOffers";
import { originalBackingCase } from "./prospectBackingRecords";
import { backingReportEvidenceAllowed } from "../finance/backingEvidenceRights";
import { isCareerPlayEnded } from "../career/legacy";
import { isBankruptcyRecoveryActive } from "../finance/distress";
import { laterBackingMovement } from "./prospectBackingSettlement";
import { transferFormationPositions, transferPositionCoverage } from "../transfers/squadContext";
import { declinedBackingClubs } from "./prospectBackingMarket";

export function canWorkBackingCase(s: GameState, c: ProspectBackingCase) {
  const orig = s.seniorIntroductions?.[c.id],
    player = s.players[c.playerId];
  const recorded = orig && originalBackingCase(s, orig);
  return !!(
    recorded &&
    recorded.clubId === c.clubId &&
    recorded.playerId === c.playerId &&
    recorded.reportId === c.reportId &&
    recorded.position === c.position &&
    recorded.blocker === c.blocker &&
    recorded.ownerClubId === c.ownerClubId &&
    gameDateOrdinal(recorded.opened) === gameDateOrdinal(c.opened) &&
    gameDateOrdinal(recorded.expires) === gameDateOrdinal(c.expires) &&
    player &&
    !s.retiredPlayerIds?.includes(c.playerId) &&
    (player.contractClubId ?? player.clubId ?? "") === (c.ownerClubId ?? "") &&
    !player.onLoan &&
    s.scout.careerPath === "independent" &&
    !s.scout.currentClubId &&
    s.finances?.careerPath === "independent" &&
    !isCareerPlayEnded(s) &&
    !isBankruptcyRecoveryActive(s.finances) &&
    !laterBackingMovement(s, c) &&
    gameDateOrdinal({ season: s.currentSeason, week: s.currentWeek }) <= gameDateOrdinal(c.expires) &&
    ["open", "revisit", "investigating"].includes(c.status)
  );
}

export function hasBackingApproach(s: GameState, c: ProspectBackingCase, clubId: string): boolean {
  const approach = c.history.find((h) => h.kind === "approach" && h.clubId === clubId);
  if (!approach || gameDateOrdinal(approach.date) > gameDateOrdinal({ season: s.currentSeason, week: s.currentWeek }))
    return false;
  if (approach.cost === 0) return true;
  const referenceId = "prospect-backing/" + c.id + "/" + clubId + "/contact";
  return (
    approach.sourceId === referenceId &&
    !!s.finances?.transactions.some(
      (tx) =>
        tx.referenceId === referenceId &&
        tx.season === approach.date.season &&
        tx.week === approach.date.week &&
        tx.amount === -(approach.cost ?? 0),
    )
  );
}

type ContactRoute = { contact: string; fee: number; order: number; advertisedPosition?: Position };

/** Resolve real points of access. A witnessed fixture or published departure opens the public recruitment office. */
function reach(s: GameState, c: ProspectBackingCase) {
  const contacts = new Map<string, ContactRoute>(),
    now = gameDateOrdinal({ season: s.currentSeason, week: s.currentWeek });
  function add(id: string, contact: string, fee: number, order: number, advertisedPosition?: Position) {
    if (s.clubs[id] && !isClubBlacklisted(s.finances, id) && (contacts.get(id)?.order ?? Infinity) > order)
      contacts.set(id, { contact, fee, order, advertisedPosition });
  }
  function match(id: string | undefined, source: string, staff?: string) {
    const f = id && s.fixtures?.[id];
    if (!f) return;
    for (const clubId of [f.homeClubId, f.awayClubId])
      add(
        clubId,
        staff
          ? staff + "’s fixture visit · " + source + " recruitment office"
          : "Recruitment office · you watched " + s.clubs[f.homeClubId]?.name + " v " + s.clubs[f.awayClubId]?.name,
        15,
        staff ? 4 : 3,
      );
  }
  for (const rel of s.finances?.clientRelationships ?? [])
    if (rel.status !== "lost") add(rel.clubId, "Agency client · " + s.clubs[rel.clubId]?.name, 0, 1);
  for (const ret of s.finances?.retainerContracts ?? [])
    if (ret.status === "active") add(ret.clubId, "Current retainer · " + s.clubs[ret.clubId]?.name, 0, 1);
  const named = new Map(
    Object.values(s.clubs).flatMap((club) => [club.id, club.name, club.shortName].map((k) => [k, club.id] as const)),
  );
  for (const contact of Object.values(s.contacts ?? {})) {
    const clubId = named.get(contact.organization);
    if (
      clubId &&
      canIntroduceAtClub(contact, s.clubs[clubId], { season: s.currentSeason, week: s.currentWeek })
    )
      add(clubId, contact.name + " · " + contact.organization, 0, 0);
  }
  for (const o of Object.values(s.observations ?? {}))
    if (o.scoutId === s.scout.id && o.context === "liveMatch" && gameDateOrdinal(o) <= now) match(o.matchId, "");
  for (const p of s.finances?.staffWorkProducts ?? [])
    if (p.fixtureVisit && !p.clientClubId && p.reviewerId === s.scout.id && p.status === "approved")
      match(p.fixtureVisit.id.split("/").pop(), "local", p.employeeName);
  const call = s.finances?.seniorScoutingCall;
  if (call?.kind === "openVacancy" && !call.closed && !call.nominationId && now <= gameDateOrdinal(call.expires))
    add(call.clubId, "Current first-team call · " + s.clubs[call.clubId]?.name, 0, 0);
  const homeLeague = s.clubs[c.clubId]?.leagueId;
  for (const move of s.playerMovementHistory ?? []) {
    if (
      !move.fromClubId ||
      s.clubs[move.fromClubId]?.leagueId !== homeLeague ||
      move.season !== s.currentSeason ||
      move.week > s.currentWeek ||
      s.currentWeek - move.week > 6 ||
      !["permanentTransfer", "release", "loanStart"].includes(move.type)
    )
      continue;
    const p = s.players[move.playerId];
    if (p?.position !== c.position) continue;
    add(move.fromClubId, "Recruitment office · published departure of " + p.firstName + " " + p.lastName, 15, 5);
  }
  // A local recruitment circular reaches clubs outside the owner's contacts. Offices accept cold enquiries
  // only for a shortage in their own system and within the divisions that trade in this local market.
  const league = s.leagues?.[homeLeague];
  if (league) {
    const player = s.players[c.playerId];
    const positions = [...new Set([c.position, player.position, ...(player.secondaryPositions ?? [])])];
    for (const other of Object.values(s.leagues)) {
      if (other.coverageTier === "contactOnly" || other.country !== league.country || Math.abs(other.tier - league.tier) > 1) continue;
      for (const id of other.clubIds) {
        const club = s.clubs[id];
        if (!club || club.playerIds.length >= 30 || !(club.budget > 0)) continue;
        const formation = transferFormationPositions(s.managerProfiles?.[id]);
        const known = contacts.get(id);
        const selected = c.destination?.clubId === id ? c.destination.position : undefined;
        const position = (known && selected ? [selected] : positions).find(p => formation.has(p) &&
          transferPositionCoverage({ id: player.id, position: p }, club, s.players) <= 1.35);
        if (!position) continue;
        const notice = other.name + " recruitment circular · " + club.name + " invites " + position + " recommendations.";
        if (known) contacts.set(id, { ...known, contact: known.contact + " · " + notice, advertisedPosition: position });
        else add(id, notice, 15, 6, position);
      }
    }
  }
  return contacts;
}

export function backingDestinations(s: GameState, c: ProspectBackingCase) {
  if (!canWorkBackingCase(s, c)) return [];
  const p = s.players[c.playerId],
    call = s.finances?.seniorScoutingCall;
  const declined = declinedBackingClubs(s, c.playerId, c.id);
  return [...reach(s, c)]
    .flatMap(([clubId, access]) => {
      if (clubId === c.clubId || clubId === c.ownerClubId || getCommissionDisclosureRisk(s, c.playerId, clubId)) return [];
      const club = s.clubs[clubId];
      if (
        club.playerIds.includes(p.id) ||
        declined.has(clubId) ||
        Object.values(s.seniorIntroductions ?? {}).some((i) => i.playerId === p.id && i.clubId === clubId)
      )
        return [];
      const positions = access.advertisedPosition ? [access.advertisedPosition] : [...new Set<Position>([c.position, p.position, ...(p.secondaryPositions ?? [])])];
      const live =
        call?.clubId === clubId &&
        call.kind === "openVacancy" &&
        !call.closed &&
        !call.nominationId &&
        gameDateOrdinal(call.expires) >= gameDateOrdinal({ season: s.currentSeason, week: s.currentWeek });
      for (const position of positions) {
        const count = club.playerIds.filter((id) => s.players[id]?.position === position).length;
        if (count > 1 && !(live && call.position === position)) continue;
        const requiresRoleEvidence = access.fee > 0 && count > 0 && !access.advertisedPosition && !(live && call.position === position);
        return [
          {
            clubId,
            clubName: club.name,
            position,
            requiresRoleEvidence,
            need:
              live && call.position === position
                ? call.reason
                : count
                  ? "One registered first-team " + position + " on the squad list."
                  : "No registered first-team " + position + " on the squad list.",
            ...access,
          },
        ];
      }
      return [];
    })
    .sort((a, b) => a.order - b.order || a.clubName.localeCompare(b.clubName) || a.clubId.localeCompare(b.clubId));
}

export function backingReports(s: GameState, c: ProspectBackingCase, clubId: string): ScoutReport[] {
  const reports = Object.values(s.reports ?? {}),
    today = gameDateOrdinal({ season: s.currentSeason, week: s.currentWeek });
  return reports
    .filter(
      (r) =>
        r.scoutId === s.scout.id &&
        r.playerId === c.playerId &&
        !r.staffVacancySource &&
        r.conviction !== "note" &&
        r.recommendedAction !== "pass" &&
        r.recommendedAction !== "monitor" &&
        (!r.decisionDeadlineSeason ||
          !r.decisionDeadlineWeek ||
          gameDateOrdinal({ season: r.decisionDeadlineSeason, week: r.decisionDeadlineWeek }) >= today) &&
        gameDateOrdinal({ season: r.submittedSeason, week: r.submittedWeek }) <= today &&
        !reports.some((n) => n.supersedesReportId === r.id) &&
        backingReportEvidenceAllowed(s, r, clubId) &&
        canPitchPlacementReport(s, r, clubId) &&
        !getCommissionDisclosureRisk(s, c.playerId, clubId) &&
        (r.evidenceObservationIds ?? []).some((id) => {
          const o = s.observations?.[id];
          return (
            o?.scoutId === s.scout.id &&
            o.playerId === c.playerId &&
            o.context === "liveMatch" &&
            !!o.matchId &&
            gameDateOrdinal(o) <= gameDateOrdinal({ season: r.submittedSeason, week: r.submittedWeek })
          );
        }),
    )
    .sort(
      (a, b) =>
        b.submittedSeason - a.submittedSeason ||
        b.submittedWeek - a.submittedWeek ||
        (b.revision ?? 0) - (a.revision ?? 0) ||
        a.id.localeCompare(b.id),
    );
}
