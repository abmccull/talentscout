import type { AlumniRecord, GameDate, GameState, PlacementAftercareRecord, PlacementReport, Position, WeekSchedule } from "../core/types";
import { addGameWeeks, gameWeeksBetween } from "../core/gameDate";

type Check = NonNullable<PlacementAftercareRecord["check"]>;
export type PlacementAftercareVisit = Pick<Check, "id" | "reason" | "detail"> & {
  playerId: string; clubId: string; alumnusId: string; lastWeek: GameDate;
};

const today = (state: GameState): GameDate => ({ season: state.currentSeason, week: state.currentWeek });

function signedPitch(state: GameState, record: AlumniRecord) {
  const pitch = record.placementReportId && state.placementReports?.[record.placementReportId];
  const report = record.originatingReportId && state.reports?.[record.originatingReportId];
  if (!pitch || !report || !record.caseId || pitch.scoutId !== state.scout.id || report.scoutId !== state.scout.id
    || pitch.reportId !== report.id || pitch.caseId !== record.caseId || report.caseId !== record.caseId
    || report.playerId !== record.playerId || pitch.targetClubId !== record.placedClubId
    || pitch.clubResponse !== "accepted" || pitch.offer?.status !== "signed") return;
  return pitch;
}

function canContact(state: GameState, record: AlumniRecord, pitch: PlacementReport) {
  const mandate = pitch.proposalMandate;
  if (!mandate || mandate.path !== state.scout.careerPath) return false;
  if (mandate.path === "club") {
    const contract = state.scout.employmentContract;
    if (state.scout.currentClubId !== record.placedClubId || (mandate.contractId && mandate.contractId !== contract?.id)
      || contract?.status === "expired" || contract?.status === "terminated") return false;
  }
  const player = state.players?.[record.playerId];
  return Boolean(state.clubs?.[record.placedClubId]) && player?.clubId === record.placedClubId
    && (!player.contractClubId || player.contractClubId === record.placedClubId) && !player.loanParentClubId
    && record.currentStatus !== "retired" && record.currentStatus !== "released" && record.currentStatus !== "loaned";
}

function elapsed(state: GameState, from: GameDate) {
  return gameWeeksBetween(state.fixtures, from, today(state));
}

function competition(state: GameState, record: AlumniRecord, pitch: PlacementReport): number {
  const club = state.clubs[record.placedClubId];
  const ids = new Set([...club.playerIds, ...(club.academyPlayerIds ?? [])]);
  ids.delete(record.playerId);
  let rivals = 0;
  for (const id of ids) if (state.players[id]?.position === pitch.offer!.terms.position) rivals++;
  return rivals;
}

function pathwayQuestion(state: GameState, record: AlumniRecord, pitch: PlacementReport): Pick<Check, "reason" | "detail"> | undefined {
  const club = state.clubs[record.placedClubId];
  const terms = pitch.offer!.terms;
  if (record.aftercare?.managerAtSigning && club.managerId && club.managerId !== record.aftercare.managerAtSigning) {
    return { reason: "managerChanged", detail: "The manager has changed since signing. The family would like to know where the original plan stands." };
  }
  if (terms.route !== "seniorBench") return;
  const rivals = competition(state, record, pitch);
  if (rivals >= terms.competingPlayers + 2) {
    return { reason: "competition", detail: `There were ${terms.competingPlayers} other players in this position at the offer. There are now ${rivals}. The family asks about the route into the team.` };
  }
  // A completed review can attribute minutes to the original destination. A missing
  // season ledger, or an appearance for another club, cannot support this question.
  const review = pathwayReview(state, record);
  if (review?.dimension.status === "negative") {
    return { reason: "minutes", detail: "The one-season review found fewer minutes than the club projected. The family would welcome a check-in." };
  }
}

function pathwayReview(state: GameState, record: AlumniRecord) {
  const review = Object.values(state.recommendationReviews ?? {}).find(r => r.status === "complete"
    && r.origin !== "decision" && r.checkpoint === "oneSeason" && r.playerId === record.playerId
    && r.caseId === record.caseId && r.reportId === record.originatingReportId && r.clubId === record.placedClubId);
  const dimension = review?.playerFacingDimensions?.find(d => d.key === "offeredPathway" && d.evidenceLevel === "full");
  return review && dimension ? { review, dimension } : undefined;
}

export function openPlacementAftercare(state: GameState, asOf: GameDate = today(state)): PlacementAftercareVisit | undefined {
  for (const record of state.alumniRecords ?? []) {
    const check = record.aftercare?.check;
    if (!check || check.closed) continue;
    const age = gameWeeksBetween(state.fixtures, check.opened, asOf);
    if (age < 0 || age >= 4) continue;
    const pitch = signedPitch(state, record);
    if (pitch && canContact(state, record, pitch)) {
      return { id: check.id, reason: check.reason, detail: check.detail, playerId: record.playerId, clubId: record.placedClubId, alumnusId: record.id, lastWeek: addGameWeeks(state.fixtures, check.opened, 3) };
    }
  }
}

function storeCare(state: GameState, record: AlumniRecord, aftercare: PlacementAftercareRecord): GameState {
  return { ...state, alumniRecords: state.alumniRecords.map(a => a.id === record.id ? { ...a, aftercare } : a) };
}

/** Called by the completed personal itinerary or a completed employee assignment. */
export function settlePlacementAftercareCheck(state: GameState, eventId: string, employeeName?: string, earnedOn?: GameDate): GameState {
  // An employee returns after advancing the calendar. Honour the final booked working week
  // only when the original dated assignment for this particular check still exists.
  if (earnedOn && (!employeeName || elapsed(state, earnedOn) !== 1 || !state.finances?.employees?.some(e =>
    e.name === employeeName && e.currentAssignment?.placementCheckId === eventId
    && e.currentAssignment.assignedWeek === earnedOn.week && e.currentAssignment.assignedSeason === earnedOn.season))) return state;
  const visit = openPlacementAftercare(state, earnedOn);
  if (!visit || eventId !== visit.id) return state;
  const record = state.alumniRecords.find(a => a.id === visit.alumnusId)!;
  const check = record.aftercare!.check!;
  const pitch = signedPitch(state, record)!;
  const rivals = competition(state, record, pitch);
  const position = pitch.offer!.terms.position;
  const stats = record.seasonStats.find(s => s.season === state.currentSeason && s.clubId === record.placedClubId && s.source === "canonicalCompetition");
  const count = stats?.postPlacementMinutes;
  const findings = `The club lists ${rivals} other ${position}${rivals === 1 ? "" : "s"}. ${count === undefined ? "Senior minutes for this spell are still unconfirmed." : `${count} senior minutes are on record at this club this season.`}`;
  return storeCare(state, record, { ...record.aftercare, check: {
    ...check, closed: today(state), outcome: "checked", author: employeeName ?? "You", findings,
  } });
}

export function filePlacementAftercare(state: GameState, id: string): GameState {
  const visit = openPlacementAftercare(state);
  if (visit?.id !== id || state.finances?.employees?.some(e => e.currentAssignment?.placementCheckId === id)
    || state.schedule.activities.some(a => a?.instanceId === `aftercare:${id}`)) return state;
  const record = state.alumniRecords.find(a => a.id === visit.alumnusId)!;
  return storeCare(state, record, { ...record.aftercare, check: {
    ...record.aftercare!.check!, closed: today(state), outcome: "filed",
  } });
}

function introduceLocalProspect(state: GameState): GameState {
  if (state.scout.careerPath !== "independent") return state;
  const alumni = state.alumniRecords ?? [];
  const pitches = Object.values(state.placementReports ?? {});
  const receipts = [
    ...alumni.map(a => a.aftercare?.familyIntroduction), ...pitches.map(p => p.familyIntroduction),
  ];
  if (receipts.some(r => r && elapsed(state, r.date) < 8)) return state;
  const alreadyReferred = new Set(pitches.filter(p => p.familyIntroduction).map(p => p.unsignedYouthId));
  for (const record of alumni) {
    if (!record.aftercare?.familyIntroduction || !record.placementReportId) continue;
    const pitch = state.placementReports[record.placementReportId];
    if (pitch) alreadyReferred.add(pitch.unsignedYouthId);
  }
  for (const pitch of pitches) {
    const offer = pitch.offer;
    if (!offer?.advisedWaitingAt || alreadyReferred.has(pitch.unsignedYouthId) || pitch.scoutId !== state.scout.id
      || pitch.proposalMandate?.path !== "independent") continue;
    const record = alumni.find(a => a.placementReportId === pitch.id);
    const signed = record && signedPitch(state, record);
    const respected = signed
      ? gameWeeksBetween(state.fixtures, offer.advisedWaitingAt, { season: record.placedSeason, week: record.placedWeek }) > 0
      : offer.status === "expired" && offer.advice?.kind === "wait";
    if (!respected) continue;
    const age = elapsed(state, signed ? { season: record.placedSeason, week: record.placedWeek } : { season: offer.expiresSeason, week: offer.expiresWeek });
    if (age < 12 || age > 80) continue;
    const youth = state.unsignedYouth[pitch.unsignedYouthId];
    const region = signed ? record.aftercare?.regionAtSigning : youth?.regionId;
    const country = signed ? record.aftercare?.countryAtSigning : youth?.country;
    const player = signed ? state.players[record.playerId] : youth?.player;
    if (!region || !country || !player || state.reports?.[pitch.reportId ?? ""]?.playerId !== player.id) continue;
    const lead = Object.values(state.unsignedYouth).filter(y => !y.placed && !y.retired && y.player.id !== player.id
      && y.country === country && y.regionId === region && y.player.age < player.age && !y.discoveredBy.includes(state.scout.id))
      .sort((a, b) => a.id.localeCompare(b.id))[0];
    if (!lead) continue;
    const name = `${lead.player.firstName} ${lead.player.lastName}`;
    const receipt = { playerId: lead.player.id, name, date: today(state) };
    const next = signed ? storeCare(state, record, { ...record.aftercare, familyIntroduction: receipt })
      : { ...state, placementReports: { ...state.placementReports, [pitch.id]: { ...pitch, familyIntroduction: receipt } } };
    return { ...next, unsignedYouth: { ...next.unsignedYouth, [lead.id]: { ...lead, discoveredBy: [...lead.discoveredBy, state.scout.id] } },
      inbox: [...next.inbox, { id: `family-introduction:${pitch.unsignedYouthId}`, ...today(state), type: "event", title: "An introduction from a family",
        body: `${player.firstName} ${player.lastName}'s family remembers your advice to wait. They have introduced you to ${name}, a younger player in their area. You can arrange a first watch when you have time.`,
        read: false, actionRequired: false, relatedId: lead.player.id, relatedEntityType: "player" }] };
  }
  return state;
}

export function advancePlacementAftercare(state: GameState, schedule?: WeekSchedule): GameState {
  if (!state.alumniRecords?.length) return introduceLocalProspect(state);
  let next = state;
  const visit = openPlacementAftercare(state);
  if (visit && schedule?.season === state.currentSeason && schedule.week === state.currentWeek
    && schedule.activities.some(a => a?.type === "placementCheck" && a.targetId === visit.playerId && a.slots === 1 && a.instanceId === `aftercare:${visit.id}`)) {
    next = settlePlacementAftercareCheck(next, visit.id);
  }
  for (const record of next.alumniRecords) {
    const check = record.aftercare?.check;
    if (!check || check.closed) continue;
    const pitch = signedPitch(next, record);
    const age = elapsed(next, check.opened);
    const finalDayAssignment = age === 4 && next.finances?.employees?.some(e =>
      e.currentAssignment?.placementCheckId === check.id
      && elapsed(next, { season: e.currentAssignment.assignedSeason, week: e.currentAssignment.assignedWeek }) === 1);
    if (!pitch || !canContact(next, record, pitch) || (age >= 4 && !finalDayAssignment)) {
      next = storeCare(next, record, { ...record.aftercare, check: { ...check, closed: today(next), outcome: "filed" } });
    }
  }
  if (!next.alumniRecords.some(r => r.aftercare?.check && (!r.aftercare.check.closed || elapsed(next, r.aftercare.check.opened) < 6))) {
    for (const record of next.alumniRecords) {
      if (record.aftercare?.check) continue;
      const age = elapsed(next, { season: record.placedSeason, week: record.placedWeek });
      if (age < 6 || age > 80) continue;
      const pitch = signedPitch(next, record);
      if (!pitch || !canContact(next, record, pitch)) continue;
      const trigger = pathwayQuestion(next, record, pitch);
      if (!trigger) continue;
      const id = `placement-check:${record.id}`;
      next = storeCare(next, record, { ...record.aftercare, check: { ...trigger, id, opened: today(next) } });
      const player = next.players[record.playerId];
      next = { ...next, inbox: [...(next.inbox ?? []), {
        id, ...today(next), type: "event", title: `A call from ${player.firstName} ${player.lastName}'s family`,
        body: trigger.detail, read: false, actionRequired: false, relatedId: player.id, relatedEntityType: "placementAftercare",
      }] };
      break;
    }
  }
  return introduceLocalProspect(next);
}

/** Private facts from your own completed placements, including disappointing routes. */
export function clubPathwayHistory(state: GameState, clubId: string): { playerId: string; summary: string }[] {
  const rows = [];
  for (const record of state.alumniRecords ?? []) {
    if (record.placedClubId !== clubId || !signedPitch(state, record)) continue;
    const review = pathwayReview(state, record);
    if (review) rows.push({ playerId: record.playerId, summary: review.dimension.summary });
    else if (record.aftercare?.check?.findings) rows.push({ playerId: record.playerId, summary: record.aftercare.check.findings });
  }
  return rows.reverse().slice(0, 3);
}

/** A referral creates an optional, ordinary commission. The existing delivery ledger settles the fee. */
export function placementReferralOffers(state: GameState) {
  const offers: { id: string; parentId: string; clubId: string; excludedPlayerId: string; positions: Position[]; reason: string }[] = [];
  if (state.scout.careerPath !== "independent") return offers;
  for (const record of state.alumniRecords ?? []) {
    const pitch = signedPitch(state, record);
    if (!pitch || pitch.proposalMandate?.path !== "independent") continue;
    const check = record.aftercare?.check;
    const review = pathwayReview(state, record);
    const completedReview = review && review.dimension.status === "positive" && review.review.completedWeek && review.review.completedSeason
      ? { week: review.review.completedWeek, season: review.review.completedSeason } : undefined;
    const sourceDate = check?.outcome === "checked" && check.closed && (!completedReview || elapsed(state, check.closed) < elapsed(state, completedReview))
      ? check.closed : completedReview;
    if (!sourceDate) continue;
    const recentCheckOrReview = elapsed(state, sourceDate);
    const formerManager = record.aftercare?.managerAtSigning;
    const relocated = formerManager && Object.values(state.clubs).find(c => c.id !== record.placedClubId && c.managerId === formerManager);
    const manager = relocated ? state.managerProfiles?.[relocated.id] : undefined;
    const appointment = manager && manager.managerId === formerManager ? manager.appointed : undefined;
    const recentAppointment = appointment && elapsed(state, appointment);
    const newClub = relocated && recentAppointment !== undefined && recentAppointment >= 0 && recentAppointment <= 8;
    if (!newClub && (recentCheckOrReview < 1 || recentCheckOrReview > 8)) continue;
    const club = newClub ? relocated : state.clubs[record.placedClubId];
    if (!club) continue;
    const player = state.players[record.playerId] ?? state.retiredPlayers?.[record.playerId];
    const name = player ? `${player.firstName} ${player.lastName}` : "your earlier placement";
    offers.push({ id: newClub ? `returning-coach:${record.id}:${club.id}` : `placement-referral:${record.id}`, parentId: record.id, clubId: club.id, excludedPlayerId: record.playerId,
      positions: [pitch.offer!.terms.position], reason: newClub ? `The manager who signed ${name} wants another look at that position at their new club.`
        : completedReview ? `The pathway offered to ${name} paid off. The club has asked you to find another player in that position.`
        : `Your follow-up for ${name} led the club to ask for another assessment in that position.` });
  }
  return offers;
}
