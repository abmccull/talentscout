import { ATTRIBUTE_DOMAINS, type ClientAdviceInput, type ClientFieldwork, type ClientQuestion, type GameDate, type GameState, type Position, type ScoutReport } from "../core/types";
import { addGameWeeksWithSeasonLength, gameDateOrdinal, getSeasonLength } from "../core/gameDate";
import { placementReferralOffers } from "../youth/placementAftercare";
import { readDecisionEvidenceObservationIds } from "../reports/archivedDecisionEvidence";
import { readListingBids } from "./settledBids";
import { ensureClientRelationship } from "./clientRelationships";
import { recordRetainerDelivery } from "./retainers";
import { recordConsultingReportDelivery } from "./consulting";
import { isAgencyCareer } from "./agency";
import { observePlayerLight } from "../scout/perception";
import { createRNG } from "../rng";
import { getScoutHomeCountry } from "../world/travel";
import { normalizeCountryKey } from "@/lib/country";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { conflictsWithGoalkeeperFirstCall } from "./goalkeeperFirstCall";
import { getCommissionDisclosureRisk } from "../youth/caseWork";
import { isFirsthandVisit } from "../scout/firsthandVisit";
import { bookOwnerCommissionVisit, buildCommissionVisit, delegateCommissionVisit, isCommissionVisitSource, offerVisitRestriction, releaseCommissionEmployee } from "./clientCoverage";
import { settleClientAdvice } from "./clientAdvice";
import { adviceVisitKey, paidFieldworkSources } from "./clientAdviceHistory";
import { ROLE_DEFINITIONS } from "../players/roles";
import { clientAdviceEvidence } from "./clientAdvice";
import { hasWeeklyFixtureDuty } from "./staffAttendance";
export { clientAdviceEvidence, clientAdviceRestriction, qualifyingAdviceRetainers } from "./clientAdvice";

type OfferTerms = Pick<ClientFieldwork, "id" | "kind" | "clubId" | "briefId" | "parentId" | "fee" | "due"> & {
  positions: Position[];
  maxAge: number;
  reason?: string;
  excludedPlayerId?: string;
  excludedPlayerIds?: string[];
  targetPlayerId?: string;
  trialFile?: boolean;
  country?: string;
};
export type ClientFieldworkOffer = OfferTerms & { question: ClientQuestion };
const SECOND_CANDIDATE_FEE = 75;
const today = (state: GameState): GameDate => ({ season: state.currentSeason, week: state.currentWeek });
const active = (state: GameState) => state.finances?.clientFieldwork?.find((job) => job.status === "active");
const later = (a: GameDate, b: GameDate) => gameDateOrdinal(a) > gameDateOrdinal(b);

function makeQuestion(state: GameState, offer: OfferTerms, compare = false): ClientQuestion {
  const brief = offer.briefId ? state.youthRecruitmentBriefs[offer.briefId] : undefined;
  const club = state.clubs[offer.clubId].name;
  const role = brief?.preferredRole?.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase() ?? offer.positions.join(" / ");
  const needsVisit = later(offer.due, today(state)) && Boolean((offer.targetPlayerId && !offer.trialFile)
    || (brief?.riskTolerance === "low" && brief.developmentPriority === "character"));
  const kind = compare ? "comparison" : needsVisit ? "secondWatch" : offer.trialFile ? "trialReadiness" : offer.kind === "repeat" ? "alternative"
    : brief && (brief.developmentPriority === "highCeiling" || brief.developmentPriority === "character") ? "roleFit" : "trialReadiness";
  const roleAttributes = kind === "roleFit" && brief?.preferredRole
    ? ROLE_DEFINITIONS.find(def => def.role === brief.preferredRole && def.positions.some(pos => offer.positions.includes(pos)))
      ?.keyAttributes.map(key => key.attr).filter(attr => ATTRIBUTE_DOMAINS[attr] !== "hidden") : undefined;
  const roleTerms = roleAttributes?.length
    ? " Cite a reading of " + roleAttributes.map(attr => attr.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()).join(", ") + "." : "";
  const terms = {
    comparison: ["Which of these two prospects should get first consideration for the trial place?", `${club} is choosing between players for the same opening. Cite what you saw from both. The fee includes £${SECOND_CANDIDATE_FEE} for the second-candidate assessment.`],
    secondWatch: ["What does a fresh visit tell us about this prospect?", `${club} is paying for the named session. Attend yourself or send a field scout, then cite that visit.`],
    alternative: ["Should the academy pursue this alternative?", offer.reason ?? `${club} wants a different name for its shortlist.`],
    roleFit: [`Could this prospect develop into the ${role || "academy"} role?`, `${club} wants to decide whether to commit more coaching time to this player.${roleTerms}`],
    trialReadiness: ["Should the academy offer a trial, send somebody to watch again, or move on?", `${club} needs a decision about its next ${role || "local academy"} trial place.`],
  }[kind];
  return { kind, scope: compare ? "comparison" : "single", evidenceRule: kind === "secondWatch" ? "commissionVisit" : "retained",
    prompt: offer.trialFile ? "Do two independent watches support inviting your recommended player?" : terms[0],
    decisionContext: offer.trialFile ? `${club} has shortlisted your candidate. The trial coordinator wants corroboration from two visits, including a fresh source.` : terms[1],
    positions: [...offer.positions], maxAge: offer.maxAge, country: offer.country, minimumSources: compare || offer.trialFile ? 2 : 1, roleAttributes };
}

export function clientFieldworkOffers(state: GameState): ClientFieldworkOffer[] {
  const finances = state.finances;
  if (
    !finances ||
    state.scout.primarySpecialization !== "youth" ||
    (state.scout.careerPath === "club" || finances.careerPath === "club") ||
    active(state)
  )
    return [];
  const jobs = finances.clientFieldwork ?? [];
  const ids = new Set([...jobs.map((job) => job.id), ...(finances.declinedClientOfferIds ?? [])]);
  const day = today(state);
  const freshDue = addGameWeeksWithSeasonLength(day, 3, getSeasonLength(state.fixtures, day.season));
  const offers: OfferTerms[] = [];
  const home = getScoutHomeCountry(state.scout);
  const eligibleClub = (id: string) =>
    Boolean(state.clubs[id]) && !(finances.blacklistedClubs ?? []).includes(id);
  const rebuilding = finances.transactions.some(
    (t) =>
      t.referenceId?.startsWith("distress_bankruptcy_") &&
      (t.season === day.season || t.season === day.season - 1),
  );
  if (
    finances.distressLevel !== "bankruptcy" &&
    ((finances.distressLevel && finances.distressLevel !== "healthy") || rebuilding)
  ) {
    const club = Object.values(state.clubs)
      .filter(
        (c) =>
          eligibleClub(c.id) &&
          normalizeCountryKey(state.leagues[c.leagueId]?.country) === normalizeCountryKey(home),
      )
      .sort((a, b) => a.reputation - b.reputation || a.id.localeCompare(b.id))[0];
    if (club)
      offers.push({
        id: `grassroots:s${day.season}`,
        kind: "grassroots",
        country: home,
        clubId: club.id,
        positions: [],
        maxAge: 21,
        fee: 100,
        due: freshDue,
      });
  }
  const mandate=finances.goalkeeperMandate;
  if (mandate?.callback && mandate.advice?.verdict==="pass" && mandate.season===day.season && day.week<=mandate.closingWeek
    && eligibleClub(mandate.clubId) && !ids.has(mandate.id+"/callback")) {
    offers.push({id:mandate.id+"/callback",kind:"repeat",clubId:mandate.clubId,positions:[],excludedPlayerId:mandate.keeper.playerId,
      country:mandate.country,maxAge:19,fee:175,due:freshDue,reason:"Your two dated observations of " + mandate.keeper.name + " persuaded the director to call back about another prospect."});
  }
  for (const referral of placementReferralOffers(state)) {
    if (!eligibleClub(referral.clubId)) continue;
    offers.push({ ...referral, kind: "repeat", maxAge: 21, fee: 225, due: freshDue });
  }
  for (const job of jobs) {
    if (job.kind !== "brief" || job.status !== "delivered" || job.advice?.decision === "insufficient" || !eligibleClub(job.clubId) || !job.closed)
      continue;
    const expires = addGameWeeksWithSeasonLength(
      job.closed,
      4,
      getSeasonLength(state.fixtures, job.closed.season),
    );
    if (later(day, expires)) continue;
    offers.push({
      id: `repeat:${job.id}`,
      parentId: job.id,
      kind: "repeat",
      clubId: job.clubId,
      ...(job.advice?.decision === "watchAgain" || job.advice?.decision === "invite" ?
        { targetPlayerId: job.advice.playerId, trialFile: job.advice.decision === "invite" } : {
        excludedPlayerId: job.playerId, excludedPlayerIds: job.comparisonPlayerId ? [job.playerId, job.comparisonPlayerId] : undefined }),
      positions: job.advice ? job.question?.positions ?? [] : [],
      maxAge: 21,
      fee: 225,
      due: freshDue,
    });
  }
  for (const brief of Object.values(state.youthRecruitmentBriefs ?? {})) {
    const due = { season: brief.expiresSeason, week: brief.expiresWeek };
    if (later({ week: brief.createdWeek, season: brief.createdSeason }, day)) continue;
    if (brief.status !== "open" || !eligibleClub(brief.clubId) || later(day, due)) continue;
    offers.push({
      id: `brief:${brief.id}`,
      briefId: brief.id,
      kind: "brief",
      clubId: brief.clubId,
      positions: brief.requiredPositions,
      maxAge: brief.maxAge,
      fee: 150,
      due,
    });
  }
  const roster = observedFieldworkPlayers(state);
  return offers.filter(offer => !ids.has(offer.id) && !(offer.briefId && jobs.some(job => job.briefId === offer.briefId)))
    .flatMap(offer => {
      const single = { ...offer, question: makeQuestion(state, offer) };
      if (offer.kind !== "brief" || single.question.evidenceRule === "commissionVisit" || ids.has("compare:" + offer.id)
        || roster.filter(person => matchesFieldworkOffer(person, offer) && !getCommissionDisclosureRisk(state, person.player.id, offer.clubId)).length < 2) return [single];
      return [single, { ...offer, id: "compare:" + offer.id, fee: offer.fee + SECOND_CANDIDATE_FEE, question: makeQuestion(state, offer, true) }];
    });
}

/** Build the observed roster once when the Planner is comparing several paid briefs. */
function observedFieldworkPlayers(state: GameState) {
  const observedIds = new Set(
    Object.values(state.observations)
      .filter((o) => o.scoutId === state.scout.id)
      .map((o) => o.playerId),
  );
  for (const work of state.finances?.staffWorkProducts ?? []) observedIds.add(work.playerId);
  for (const visit of Object.values(state.fieldVisitRosters ?? {})) for (const id of visit.playerIds) observedIds.add(id);
  for (const [id, intel] of Object.entries(state.contactIntel ?? {})) if (intel.length) observedIds.add(id);
  const unsigned = new Map(Object.values(state.unsignedYouth).map(y => [y.player.id, y]));
  const canonicalIds = new Set([...observedIds].map(id => state.unsignedYouth[id]?.player.id ?? id));
  return [...canonicalIds].flatMap(id => {
    const senior = state.players[id];
    const youth = !senior && !state.retiredPlayers?.[id] ? unsigned.get(id) ?? state.unsignedYouth[id] : undefined;
    const player = senior ?? youth?.player;
    if (!player || youth?.retired || youth?.placed) return [];
    const club = state.clubs[player.clubId];
    return [{ player, country: youth?.country ?? (club && state.leagues[club.leagueId]?.country) }];
  });
}

function matchesFieldworkOffer({ player, country }: ReturnType<typeof observedFieldworkPlayers>[number], offer: OfferTerms) {
  return (!offer.country || normalizeCountryKey(country) === normalizeCountryKey(offer.country))
    && (!offer.targetPlayerId || player.id === offer.targetPlayerId)
    && player.id !== offer.excludedPlayerId && !offer.excludedPlayerIds?.includes(player.id)
    && player.age <= offer.maxAge && player.clubId !== offer.clubId && player.contractClubId !== offer.clubId
    && (!offer.positions.length || offer.positions.includes(player.position));
}

/** Commission subjects must already be identified through a retained watch, team sheet, staff lead or contact. */
export function fieldworkProspects(state: GameState, offer: ClientFieldworkOffer) {
  return observedFieldworkPlayers(state).filter(p => matchesFieldworkOffer(p, offer)
    && !conflictsWithGoalkeeperFirstCall(state,p.player.id,offer.clubId)
    && (offer.question.scope !== "comparison" || !getCommissionDisclosureRisk(state, p.player.id, offer.clubId))
    && (offer.question.evidenceRule !== "commissionVisit" || !offerVisitRestriction(state, offer, p.player.id))).map(({ player }) => ({
    id: player.id, name: player.firstName + " " + player.lastName, position: player.position,
  }));
}

export function findAvailableFieldwork(state: GameState) {
  const offers = clientFieldworkOffers(state);
  if (!offers.length) return;
  const home = normalizeCountryKey(getScoutHomeCountry(state.scout));
  const clients = new Set(state.finances?.clientRelationships?.filter(client => client.status === "active" || client.totalReportsDelivered > 0).map(client => client.clubId));
  for (const contract of state.finances?.retainerContracts ?? []) if (contract.status === "active") clients.add(contract.clubId);
  const rank = (offer: ClientFieldworkOffer) => {
    if (offer.parentId) return 0;
    if (clients.has(offer.clubId)) return 1;
    const club = state.clubs[offer.clubId];
    return home && normalizeCountryKey(state.leagues?.[club.leagueId]?.country) === home ? 2 : 3;
  };
  offers.sort((a, b) => rank(a) - rank(b) || gameDateOrdinal(a.due) - gameDateOrdinal(b.due)
    || Number(a.question.scope === "comparison") - Number(b.question.scope === "comparison"));
  const roster = observedFieldworkPlayers(state);
  for (const offer of offers) {
    const target = roster.find(p => matchesFieldworkOffer(p, offer) && !conflictsWithGoalkeeperFirstCall(state,p.player.id,offer.clubId) && !getCommissionDisclosureRisk(state, p.player.id, offer.clubId)
      && (offer.question.evidenceRule !== "commissionVisit" || !offerVisitRestriction(state, offer, p.player.id)));
    if (target) return { offer, playerId: target.player.id };
  }
}

export function acceptClientFieldwork(state: GameState, offerId: string, playerId: string, comparisonPlayerId?: string): GameState {
  const offer = clientFieldworkOffers(state).find((item) => item.id === offerId);
  if (!offer) return state;
  const eligible = fieldworkProspects(state, offer);
  if (!eligible.some(item => item.id === playerId)) return state;
  if (offer.question.scope === "comparison" ? !comparisonPlayerId || comparisonPlayerId === playerId
    || !eligible.some(item => item.id === comparisonPlayerId) : comparisonPlayerId !== undefined) return state;
  const { id, kind, parentId, clubId, briefId, fee, due } = offer;
  const visit = buildCommissionVisit(state, { id, playerId, clubId, due });
  if (offer.question.evidenceRule === "commissionVisit" && !visit) return state;
  const job: ClientFieldwork = {
    id,
    kind,
    parentId,
    clubId,
    briefId,
    fee,
    due,
    playerId,
    comparisonPlayerId,
    question: offer.question,
    visit,
    opened: today(state),
    status: "active",
  };
  return {
    ...state,
    finances: { ...state.finances!, clientFieldwork: [...(state.finances!.clientFieldwork ?? []), job] },
  };
}

function update(state: GameState, job: ClientFieldwork): GameState {
  const f = state.finances!;
  return {
    ...state,
    finances: { ...f, clientFieldwork: f.clientFieldwork!.map((j) => (j.id === job.id ? job : j)) },
  };
}

export function declineClientOffer(state: GameState, offerId: string): GameState {
  const finances = state.finances;
  if (!finances || !clientFieldworkOffers(state).some((offer) => offer.id === offerId)) return state;
  return {
    ...state,
    finances: { ...finances, declinedClientOfferIds: [...(finances.declinedClientOfferIds ?? []), offerId] },
  };
}

export function withdrawClientFieldwork(state: GameState): GameState {
  const job = active(state);
  if (!job) return state;
  if (later(today(state), job.due)) return advanceClientFieldwork(state);
  return releaseEmployee(
    update(state, {
      ...job,
      status: "withdrawn",
      closed: today(state),
      clientResponse: "You returned the commission before delivery. No fee was charged.",
    }),
    job,
  );
}

export function delegateClientFieldwork(state: GameState, employeeId: string): GameState {
  const job = active(state),
    f = state.finances;
  if (!job || !f || job.employeeId || !isAgencyCareer(state.scout, f) || later(today(state), job.due))
    return state;
  if (job.visit) return delegateCommissionVisit(state, job, employeeId);
  if (job.question || !later(job.due, today(state))) return state;
  const employee = f.employees.find(
    (e) => e.id === employeeId && !e.onLeave && (e.role === "scout" || e.role === "mentee"),
  );
  if (
    !employee || hasWeeklyFixtureDuty(f, employeeId, today(state)) ||
    (employee.currentAssignment && employee.currentAssignment.type !== "idle") ||
    f.satelliteOffices.some((office) => office.employeeIds.includes(employeeId))
  )
    return state;
  const day = today(state);
  const assigned = update(state, { ...job, employeeId, delegated: day });
  return {
    ...assigned,
    finances: {
      ...assigned.finances!,
      employees: f.employees.map((e) =>
        e !== employee
          ? e
          : {
              ...e,
              currentAssignment: {
                type: "scoutPlayer",
                fieldworkId: job.id,
                targetPlayerId: job.playerId,
                targetClubId: job.clubId,
                assignedWeek: day.week,
                assignedSeason: day.season,
              },
            },
      ),
    },
  };
}

function releaseEmployee(state: GameState, job: ClientFieldwork): GameState {
  if (job.visit) return releaseCommissionEmployee(state, job);
  const f = state.finances!;
  if (!f.employees.some((emp) => emp.currentAssignment?.fieldworkId === job.id)) return state;
  return {
    ...state,
    finances: {
      ...f,
      employees: f.employees.map((emp) =>
        emp.currentAssignment?.fieldworkId === job.id ? { ...emp, currentAssignment: undefined } : emp,
      ),
    },
  };
}

export function advanceClientFieldwork(state: GameState): GameState {
  const job = active(state);
  if (!job) return state;
  const day = today(state);
  if (later(day, job.due)) {
    const f = ensureClientRelationship(state.finances!, job.clubId, day.week, day.season);
    const penalized = {
      ...state,
      finances: {
        ...f,
        clientRelationships: f.clientRelationships.map((r) =>
          r.clubId === job.clubId
            ? {
                ...r,
                satisfaction: Math.max(0, r.satisfaction - 4),
                lastInteractionWeek: day.week,
                lastInteractionSeason: day.season,
              }
            : r,
        ),
      },
    };
    return releaseEmployee(
      update(penalized, {
        ...job,
        status: "expired",
        closed: day,
        clientResponse: "The deadline passed without a filed assessment.",
      }),
      job,
    );
  }
  if (job.visit || job.question || !job.employeeId || job.staffNote || !job.delegated || !later(day, job.delegated)) return state;
  const employee = state.finances!.employees.find((emp) => emp.id === job.employeeId);
  if (!employee || employee.currentAssignment?.fieldworkId !== job.id) {
    return update(state, { ...job, employeeId: undefined, delegated: undefined });
  }
  if (employee.onLeave) return state;
  const entity = resolvePlayerEntity(state, job.playerId);
  if (!entity || entity.isRetired)
    return releaseEmployee(update(state, { ...job, employeeId: undefined, delegated: undefined }), job);
  const skills = { ...state.scout.skills };
  for (const skill of Object.keys(skills) as (keyof typeof skills)[]) skills[skill] = employee.quality;
  const staffScout = { ...state.scout, id: employee.id, fatigue: employee.fatigue, skills };
  const read = observePlayerLight(
    createRNG(`${state.seed}:staff-watch:${job.id}:${job.playerId}:${employee.id}`),
    entity.player,
    staffScout,
    "followUpSession",
    [],
  );
  const readings = read.attributeReadings
    .slice(0, 3)
    .map((r) => `${r.attribute.replace(/([A-Z])/g, " $1").toLowerCase()} around ${r.perceivedValue}/20`);
  return releaseEmployee(
    update(state, { ...job, staffNote: { employeeName: employee.name, date: day, readings } }),
    job,
  );
}

export function requestPersonalVerification(state: GameState): GameState {
  const job = active(state);
  if (!job?.staffNote || job.verifyingFrom || !later(job.due, today(state))) return state;
  return update(state, { ...job, verifyingFrom: today(state) });
}

export function bookPersonalClientVisit(state: GameState): GameState {
  const job = active(state);
  return job ? bookOwnerCommissionVisit(state, job) : state;
}

export function deliverClientAdvice(state: GameState, jobId: string, input: ClientAdviceInput): GameState {
  const job = active(state);
  if (!job || job.id !== jobId) return state;
  const next = settleClientAdvice(state, job, input);
  return next === state ? state : releaseEmployee(next, job);
}

function independentCheck(state: GameState, job: ClientFieldwork, report: ScoutReport) {
  const from = job.verifyingFrom;
  return (
    from &&
    readDecisionEvidenceObservationIds(report)
      ?.map((id) => state.observations[id])
      .find(
        (o) =>
          o?.playerId === job.playerId &&
          o.scoutId === state.scout.id &&
          isFirsthandVisit(o) &&
          later(o, from) &&
          !later(o, { season: report.submittedSeason, week: report.submittedWeek }) &&
          !later(o, today(state)),
      )
  );
}

/** Filing for this commission remains private until the scout explicitly sends it. */
export function findReportCommission(
  state: GameState, playerId: string, briefId?: string, intendedClubId?: string,
) {
  const job = active(state);
  return job && (job.playerId === playerId || job.comparisonPlayerId === playerId) &&
    (!intendedClubId || intendedClubId === job.clubId) &&
    (!briefId || !job.briefId || briefId === job.briefId) ? job : undefined;
}

export function fieldworkReports(state: GameState, job: ClientFieldwork): ScoutReport[] {
  if (job.question?.scope === "comparison") return [];
  const roleSources = job.question?.roleAttributes?.length
    ? new Set(clientAdviceEvidence(state, job).filter(row => row.attributes?.some(attr => job.question!.roleAttributes!.includes(attr))).map(row => row.id)) : undefined;
  const previous = paidFieldworkSources(state, job.playerId);
  return Object.values(state.reports).filter(
    (r) =>
      r.playerId === job.playerId &&
      r.scoutId === state.scout.id &&
      !r.retainerDelivery &&
      r.qualityScore >= 50 &&
      (!roleSources || readDecisionEvidenceObservationIds(r)?.some(id => roleSources.has(id))) &&
      (job.question?.minimumSources !== 2 || new Set((readDecisionEvidenceObservationIds(r) ?? []).flatMap(id => {
        const obs = state.observations[id];
        return obs && obs.playerId === r.playerId && obs.scoutId === state.scout.id && isFirsthandVisit(obs) && !later(obs, { season: r.submittedSeason, week: r.submittedWeek })
          ? [adviceVisitKey(obs)] : [];
      })).size >= 2) &&
      (!r.intendedClubId || r.intendedClubId === job.clubId) &&
      (!r.briefId || !job.briefId || r.briefId === job.briefId) &&
      !(state.finances?.reportListings ?? []).some(
        (l) =>
          l.reportId === r.id &&
          (l.status === "active" || l.status === "sold" || readListingBids(l, "accepted").length > 0),
      ) &&
      (!job.verifyingFrom || Boolean(independentCheck(state, job, r))) &&
      !later(job.opened, { season: r.submittedSeason, week: r.submittedWeek }) &&
      !later({ season: r.submittedSeason, week: r.submittedWeek }, today(state)) &&
      (readDecisionEvidenceObservationIds(r) ?? []).some((id) => {
        const o = state.observations[id];
        return o?.playerId === r.playerId && o.scoutId === state.scout.id && !later(o, { season: r.submittedSeason, week: r.submittedWeek })
          && (job.question?.evidenceRule !== "commissionVisit" || isCommissionVisitSource(state, job, id)) && !previous.has(adviceVisitKey(o));
      }) &&
      !(state.finances?.clientFieldwork ?? []).some((other) => other.reportId === r.id),
  );
}

export function deliverClientFieldwork(state: GameState, reportId: string): GameState {
  const job = active(state),
    day = today(state);
  if (
    !job ||
    state.scout.careerPath === "club" ||
    state.finances?.careerPath === "club" ||
    state.finances?.transactions.some(transaction => transaction.referenceId === "fieldwork:" + job.id) ||
    later(day, job.due) ||
    conflictsWithGoalkeeperFirstCall(state,job.playerId,job.clubId) ||
    !fieldworkReports(state, job).some((r) => r.id === reportId)
  )
    return state;
  const report = state.reports[reportId];
  const check = independentCheck(state, job, report);
  const previousCredit = report.creditedClientClubId === job.clubId;
  const player = resolvePlayerEntity(state, job.playerId)?.player;
  const retainer = player ? recordRetainerDelivery(state.finances!, job.clubId, report, player) : state.finances!;
  const consulting = recordConsultingReportDelivery(retainer, job.clubId, report, player);
  const f = ensureClientRelationship(consulting, job.clubId, day.week, day.season);
  const fee = job.fee,
    gain = check ? 8 : 5;
  const clientResponse = check
    ? "Your client accepted the independent check and your recommendation."
    : "Your client accepted the filed assessment and its stated limitations.";
  const paid: GameState = {
    ...state,
    finances: {
      ...f,
      balance: f.balance + fee,
      consultingRevenue: f.consultingRevenue + fee,
      transactions: [
        ...f.transactions,
        {
          ...day,
          amount: fee,
          category: "clientRevenue",
          counterpartyId: job.clubId,
          referenceId: `fieldwork:${job.id}`,
          description: "Youth scouting commission",
        },
      ],
      clientRelationships: f.clientRelationships.map((r) =>
        r.clubId !== job.clubId
          ? r
          : {
              ...r,
              satisfaction: Math.min(100, r.satisfaction + gain - (previousCredit ? 3 : 0)),
              totalReportsDelivered: r.totalReportsDelivered + (previousCredit ? 0 : 1),
              totalRevenue: r.totalRevenue + fee,
              status: "active",
              lastInteractionWeek: day.week,
              lastInteractionSeason: day.season,
            },
      ),
    },
  };
  return releaseEmployee(
    update(paid, {
      ...job,
      status: "delivered",
      reportId,
      verifiedObservationId: check?.id,
      closed: day,
      clientResponse,
    }),
    job,
  );
}
