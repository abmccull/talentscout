import type { ClientFieldwork, GameDate, GameState, Position, ScoutReport } from "../core/types";
import { addGameWeeksWithSeasonLength, gameDateOrdinal, getSeasonLength } from "../core/gameDate";
import { placementReferralOffers } from "../youth/placementAftercare";
import { ensureClientRelationship } from "./clientRelationships";
import { recordRetainerDelivery } from "./retainers";
import { recordConsultingReportDelivery } from "./consulting";
import { isAgencyCareer } from "./agency";
import { observePlayerLight } from "../scout/perception";
import { createRNG } from "../rng";
import { getScoutHomeCountry } from "../world/travel";
import { normalizeCountryKey } from "@/lib/country";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { getCommissionDisclosureRisk } from "../youth/caseWork";
import { isFirsthandVisit } from "../scout/firsthandVisit";

type Offer = Pick<ClientFieldwork, "id" | "kind" | "clubId" | "briefId" | "parentId" | "fee" | "due"> & {
  positions: Position[];
  maxAge: number;
  reason?: string;
  excludedPlayerId?: string;
  country?: string;
};
const today = (state: GameState): GameDate => ({ season: state.currentSeason, week: state.currentWeek });
const active = (state: GameState) => state.finances?.clientFieldwork?.find((job) => job.status === "active");
const later = (a: GameDate, b: GameDate) => gameDateOrdinal(a) > gameDateOrdinal(b);

export function clientFieldworkOffers(state: GameState): Offer[] {
  const finances = state.finances;
  if (
    !finances ||
    state.scout.primarySpecialization !== "youth" ||
    state.scout.careerPath === "club" ||
    active(state)
  )
    return [];
  const jobs = finances.clientFieldwork ?? [];
  const ids = new Set([...jobs.map((job) => job.id), ...(finances.declinedClientOfferIds ?? [])]);
  const day = today(state);
  const freshDue = addGameWeeksWithSeasonLength(day, 3, getSeasonLength(state.fixtures, day.season));
  const offers: Offer[] = [];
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
  for (const referral of placementReferralOffers(state)) {
    if (!eligibleClub(referral.clubId)) continue;
    offers.push({ ...referral, kind: "repeat", maxAge: 21, fee: 225, due: freshDue });
  }
  for (const job of jobs) {
    if (job.kind !== "brief" || job.status !== "delivered" || !eligibleClub(job.clubId) || !job.closed)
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
      excludedPlayerId: job.playerId,
      positions: [],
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
  return offers.filter((offer) => !ids.has(offer.id));
}

/** Build the observed roster once when the Planner is comparing several paid briefs. */
function observedFieldworkPlayers(state: GameState) {
  const observedIds = new Set(
    Object.values(state.observations)
      .filter((o) => o.scoutId === state.scout.id)
      .map((o) => o.playerId),
  );
  const unsigned = new Map(Object.values(state.unsignedYouth).map(y => [y.player.id, y]));
  return [...observedIds].flatMap(id => {
    const senior = state.players[id];
    const youth = !senior && !state.retiredPlayers?.[id] ? unsigned.get(id) ?? state.unsignedYouth[id] : undefined;
    const player = senior ?? youth?.player;
    if (!player || youth?.retired || youth?.placed) return [];
    const club = state.clubs[player.clubId];
    return [{ player, country: youth?.country ?? (club && state.leagues[club.leagueId]?.country) }];
  });
}

function matchesFieldworkOffer({ player, country }: ReturnType<typeof observedFieldworkPlayers>[number], offer: Offer) {
  return (!offer.country || normalizeCountryKey(country) === normalizeCountryKey(offer.country))
    && player.id !== offer.excludedPlayerId && player.age <= offer.maxAge && player.clubId !== offer.clubId
    && (!offer.positions.length || offer.positions.includes(player.position));
}

/** Only players that this scout has actually watched are possible assignments. */
export function fieldworkProspects(state: GameState, offer: Offer) {
  return observedFieldworkPlayers(state).filter(p => matchesFieldworkOffer(p, offer)).map(({ player }) => ({
    id: player.id, name: player.firstName + " " + player.lastName, position: player.position,
  }));
}

export function findAvailableFieldwork(state: GameState) {
  const offers = clientFieldworkOffers(state);
  if (!offers.length) return;
  const roster = observedFieldworkPlayers(state);
  for (const offer of offers) {
    const target = roster.find(p => matchesFieldworkOffer(p, offer) && !getCommissionDisclosureRisk(state, p.player.id, offer.clubId));
    if (target) return { offer, playerId: target.player.id };
  }
}

export function acceptClientFieldwork(state: GameState, offerId: string, playerId: string): GameState {
  const offer = clientFieldworkOffers(state).find((item) => item.id === offerId);
  if (!offer || !fieldworkProspects(state, offer).some((item) => item.id === playerId)) return state;
  const { id, kind, parentId, clubId, briefId, fee, due } = offer;
  const job: ClientFieldwork = {
    id,
    kind,
    parentId,
    clubId,
    briefId,
    fee,
    due,
    playerId,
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
  if (!job || !f || job.employeeId || !isAgencyCareer(state.scout, f) || !later(job.due, today(state)))
    return state;
  const employee = f.employees.find(
    (e) => e.id === employeeId && !e.onLeave && (e.role === "scout" || e.role === "mentee"),
  );
  if (
    !employee ||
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
  if (!job.employeeId || job.staffNote || !job.delegated || !later(day, job.delegated)) return state;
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

function independentCheck(state: GameState, job: ClientFieldwork, report: ScoutReport) {
  const from = job.verifyingFrom;
  return (
    from &&
    report.decisionReceipt?.evidenceObservationIds
      .map((id) => state.observations[id])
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
  return job && job.playerId === playerId &&
    (!intendedClubId || intendedClubId === job.clubId) &&
    (!briefId || !job.briefId || briefId === job.briefId) ? job : undefined;
}

export function fieldworkReports(state: GameState, job: ClientFieldwork): ScoutReport[] {
  return Object.values(state.reports).filter(
    (r) =>
      r.playerId === job.playerId &&
      r.scoutId === state.scout.id &&
      !r.retainerDelivery &&
      r.qualityScore >= 50 &&
      (!r.intendedClubId || r.intendedClubId === job.clubId) &&
      (!r.briefId || !job.briefId || r.briefId === job.briefId) &&
      !(state.finances?.reportListings ?? []).some(
        (l) =>
          l.reportId === r.id &&
          (l.status === "active" || l.status === "sold" || l.bids.some((bid) => bid.status === "accepted")),
      ) &&
      (!job.verifyingFrom || Boolean(independentCheck(state, job, r))) &&
      !later(job.opened, { season: r.submittedSeason, week: r.submittedWeek }) &&
      !later({ season: r.submittedSeason, week: r.submittedWeek }, today(state)) &&
      (r.decisionReceipt?.evidenceObservationIds ?? []).some((id) => {
        const o = state.observations[id];
        return o?.playerId === r.playerId && o.scoutId === state.scout.id;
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
    later(day, job.due) ||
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
