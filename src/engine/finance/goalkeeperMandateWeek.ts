import type { GameState } from "../core/types";
import type { GoalkeeperMandate, MandateVisit } from "../core/types/goalkeeperMandate";
import { getSeasonLength } from "../core/gameDate";
import { removeActivity } from "../core/calendar";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { normalizeCountryKey } from "@/lib/country";
import { bookMandateOwnerVisit, canAttendBookedMandateVisit } from "../world/mandateBooking";
import { getScoutHomeCountry } from "../world/travel";
import { createRNG } from "../rng";
import { settleFixtureCoverage } from "./fixtureCoverage";
import { getClubScoutingBudget } from "./reportMarketplace";
import { applyBalanceTransaction } from "./expenses";
import { fixtureForCover, getGoalkeeperMandate, reserveStandingCover, withMandate } from "./goalkeeperMandate";
import { makeOpeningGoalkeeperMandate } from "./goalkeeperMandateOffer";
import { MANDATE_TRAVEL, postMandateTravel } from "./goalkeeperMandateCash";

function record(m: GoalkeeperMandate, week: number, text: string): GoalkeeperMandate {
  return { ...m, history: [...m.history, { week, text }] };
}
function resolveVisit(before: GameState, after: GameState, m: GoalkeeperMandate, v: MandateVisit) {
  let finances = after.finances!,
    evidenceId: string | undefined,
    finding: string | undefined,
    attended = false;
  const subject = before.unsignedYouth[m[v.role].youthId];
  if (
    v.status === "booked" &&
    !(v.role === "keeper" && m.vacancy === "filled") &&
    before.scout.careerPath === "independent" &&
    subject &&
    !subject.placed &&
    !subject.retired &&
    !subject.player.injured
  ) {
    if (v.cover === "owner") {
      const slot = before.schedule.activities[v.day];
      if (slot?.mandateVisit?.visitId === v.id && canAttendBookedMandateVisit(before, slot, v.day)) {
        const key = getInteractiveActivityCompletionKey(slot, v.day);
        const note = Object.values(after.observations).find(
          (o) =>
            o.scoutId === before.scout.id &&
            o.playerId === v.playerId &&
            o.week === v.week &&
            o.season === v.season &&
            o.activityInstanceId === key &&
            o.watchSourceId === v.sourceId,
        );
        // A completed visit can incur travel without supporting a director's opinion.
        attended =
          !!note ||
          !!before.completedInteractiveSessions?.includes(key) ||
          !!after.completedInteractiveSessions?.includes(key);
        evidenceId = note?.id;
        if (note) finding = "Your observation at " + v.ground.groundName + ".";
      }
    } else if (v.cover && finances.balance >= (v.coverFee ?? 0) + MANDATE_TRAVEL) {
      const result = settleFixtureCoverage({ ...before, finances }, fixtureForCover(v), v.cover);
      if (result) {
        finances = result.finances;
        attended = true;
        evidenceId = result.report.id;
        finding = result.report.summary;
      }
    }
  }
  const changed: MandateVisit = {
    ...v,
    status: attended ? "attended" : "missed",
    evidenceId,
    finding,
    ...(attended && { travelPaid: MANDATE_TRAVEL }),
  };
  if (attended) finances = postMandateTravel(finances, changed, m.clubId, false);
  const verb = attended ? (v.coverName ?? "You") + " covered" : "The agency missed";
  return {
    state: { ...after, finances },
    mandate: record(
      { ...m, visits: m.visits.map((x) => (x.id === v.id ? changed : x)) },
      v.week,
      verb + " " + m[v.role].name + " at " + v.ground.groundName + ".",
    ),
  };
}

function payEarned(state: GameState, m: GoalkeeperMandate) {
  let finances = state.finances!;
  for (const v of m.visits) {
    if (
      !v.funded ||
      !v.travelPaid ||
      v.reimbursed ||
      v.week + 1 > state.currentWeek ||
      m.reservedExpenses < v.travelPaid
    )
      continue;
    finances = postMandateTravel(finances, v, m.clubId, true);
    m = {
      ...m,
      reservedExpenses: m.reservedExpenses - v.travelPaid,
      visits: m.visits.map((x) => (x.id === v.id ? { ...x, reimbursed: v.travelPaid } : x)),
    };
  }
  if (m.advice && !m.assessmentPaid && state.currentWeek > m.deadlineWeek && m.reservedExpenses >= m.assessmentFee) {
    finances = applyBalanceTransaction(
      finances,
      m.assessmentFee,
      m.deadlineWeek + 1,
      m.season,
      state.clubs[m.clubId].name + " paid the goalkeeper assessment",
      m.id + "/assessment",
    );
    const transaction = finances.transactions.at(-1)!;
    finances = {
      ...finances,
      consultingRevenue: (finances.consultingRevenue ?? 0) + m.assessmentFee,
      transactions: [
        ...finances.transactions.slice(0, -1),
        { ...transaction, category: "clientRevenue", counterpartyId: m.clubId },
      ],
    };
    m = record(
      { ...m, assessmentPaid: true, reservedExpenses: m.reservedExpenses - m.assessmentFee },
      state.currentWeek,
      "The director paid £" +
        m.assessmentFee +
        " for your " +
        (m.advice.verdict === "pass" ? "recommendation to pass." : "trial recommendation."),
    );
  }
  return { state: { ...state, finances }, mandate: m };
}

function updateVacancy(state: GameState, m: GoalkeeperMandate): GoalkeeperMandate {
  const club = state.clubs[m.clubId];
  if (!club || m.vacancy === "filled") return m;
  const replacement = club.playerIds
    .map((pid) => state.players[pid])
    .find((p) => p?.position === "GK" && p.id !== m.keeper.playerId && !m.initialKeeperIds.includes(p.id));
  const reserve = club.playerIds
    .map((pid) => state.players[pid])
    .find((p) => p?.position === "GK" && p.id !== m.incumbent.playerId && !p.injured);
  const choseReserve =
    state.currentWeek === m.deadlineWeek &&
    !m.advice &&
    !!reserve &&
    createRNG(m.id + "/internal-review").chance(0.3);
  if (replacement || choseReserve) {
    const chosen = (replacement ?? reserve)!;
    const reason = m.academyKeeperIds.includes(chosen.id)
      ? "promoted"
      : choseReserve
        ? "backed its own goalkeeper"
        : "signed";
    const outcome =
      club.name + " " + reason + " " + chosen.firstName + " " + chosen.lastName + " and closed the external vacancy.";
    return record(
      { ...m, vacancy: "filled", outcome, status: ["accepted", "offered"].includes(m.status) ? "closed" : m.status },
      state.currentWeek,
      outcome,
    );
  }
  if (m.vacancy === "expected" && !club.playerIds.includes(m.incumbent.playerId)) {
    return record(
      { ...m, vacancy: "departed" },
      state.currentWeek,
      m.incumbent.name + " left " + club.name + "; the vacancy is now open.",
    );
  }
  return m;
}

function nextInstruction(before: GameState, state: GameState, m?: GoalkeeperMandate) {
  if (
    !state.finances ||
    state.scout?.primarySpecialization !== "youth" ||
    state.scout.careerPath !== "independent" ||
    state.activeScenarioId ||
    (m && state.currentSeason === m.season && state.currentWeek < m.closingWeek + 4)
  )
    return state;
  const home = normalizeCountryKey(getScoutHomeCountry(state.scout));
  const sale = (state.playerMovementHistory ?? []).find(
    (e) =>
      e.season === before.currentSeason &&
      e.week === before.currentWeek &&
      (e.type === "permanentTransfer" || e.type === "release") &&
      e.fromClubId &&
      state.clubs[e.fromClubId] &&
      normalizeCountryKey(state.leagues[state.clubs[e.fromClubId].leagueId]?.country) === home &&
      before.players[e.playerId]?.position === "GK" &&
      before.clubs[e.fromClubId]?.playerIds.includes(e.playerId) &&
      !state.clubs[e.fromClubId].playerIds.includes(e.playerId),
  );
  let pending = state.finances.pendingGoalkeeperVacancy;
  if (sale?.fromClubId) {
    const departed = before.players[sale.playerId];
    pending = {
      clubId: sale.fromClubId,
      movementId: sale.id,
      season: before.currentSeason,
      departed: { id: departed.id, firstName: departed.firstName, lastName: departed.lastName },
      remainingKeeperIds: state.clubs[sale.fromClubId].playerIds.filter((id) => state.players[id]?.position === "GK"),
    };
  }
  const stillVacant =
    pending &&
    state.clubs[pending.clubId] &&
    state.currentSeason <= pending.season + 1 &&
    !state.clubs[pending.clubId].playerIds.some(
      (id) => state.players[id]?.position === "GK" && !pending!.remainingKeeperIds.includes(id),
    );
  if (pending && !stillVacant) pending = undefined;
  const vacancy = pending
    ? { clubId: pending.clubId, departed: pending.departed }
    : m?.callback && state.currentSeason > m.season && state.currentWeek === 1
      ? { clubId: m.clubId }
      : undefined;
  const offer =
    vacancy &&
    state.currentWeek + 11 <= getSeasonLength(state.fixtures, state.currentSeason) &&
    makeOpeningGoalkeeperMandate(state, vacancy);
  if (!offer)
    return pending === state.finances.pendingGoalkeeperVacancy
      ? state
      : { ...state, finances: { ...state.finances, pendingGoalkeeperVacancy: pending } };
  const f = state.finances!;
  return {
    ...state,
    finances: {
      ...f,
      goalkeeperMandate: offer,
      pendingGoalkeeperVacancy: undefined,
      goalkeeperMandateHistory: m
        ? [...(f.goalkeeperMandateHistory ?? []), m].slice(-12)
        : f.goalkeeperMandateHistory,
    },
  };
}

/** Run against the played week and the actual next planning calendar, after football, placement and payroll. */
export function settleGoalkeeperMandateWeek(before: GameState, state: GameState): GameState {
  if (!state.finances || (before.currentSeason === state.currentSeason && before.currentWeek === state.currentWeek))
    return state;
  let m = getGoalkeeperMandate(before);
  if (state.finances.goalkeeperMandate && state.finances.goalkeeperMandate.id !== m?.id) return state;
  if (!m) return nextInstruction(before, state);
  if (before.currentSeason !== m.season || before.currentWeek > m.closingWeek)
    return nextInstruction(before, state, m);
  // A replay of this transaction may already include the settled version in the next-state ledger.
  const persisted = state.finances.goalkeeperMandate;
  m = persisted ?? m;
  const played = m.visits.filter(
    (v) => v.week === before.currentWeek && (v.status === "open" || v.status === "booked"),
  );
  for (const v of played) {
    const result = resolveVisit(before, state, m, v);
    state = result.state;
    m = result.mandate;
  }
  const settled = payEarned(state, m);
  state = settled.state;
  m = settled.mandate;
  m = updateVacancy(state, m);
  if (m.vacancy === "filled") {
    for (const v of m.visits.filter(
      (v) => v.role === "keeper" && v.week >= state.currentWeek && (v.status === "booked" || v.status === "open"),
    )) {
      if (state.schedule.activities[v.day]?.mandateVisit?.visitId === v.id)
        state = { ...state, schedule: removeActivity(state.schedule, v.day) };
      m = {
        ...m,
        visits: m.visits.map((x) =>
          x.id !== v.id
            ? x
            : {
                ...x,
                status: "missed",
                coverFee: undefined,
                finding: "The club withdrew its invitation after filling the vacancy.",
              },
        ),
      };
    }
  }
  if (m.status === "offered" && state.currentWeek > m.openingWeek + 1)
    m = { ...m, status: "expired", outcome: "The director's offer expired without a reply." };
  if (m.status === "accepted" && state.currentWeek > m.deadlineWeek)
    m = { ...m, status: "expired", outcome: "The director's deadline passed without an assessment." };
  const keeper = state.unsignedYouth[m.keeper.youthId];
  if (
    keeper?.placed &&
    keeper.placedClubId === m.clubId &&
    m.advice?.verdict === "recommend" &&
    m.vacancy !== "filled"
  ) {
    m = record(
      { ...m, vacancy: "filled", outcome: m.keeper.name + " registered with " + state.clubs[m.clubId].name + "." },
      state.currentWeek,
      m.keeper.name + " registered with the client.",
    );
  }
  if (before.currentWeek === m.closingWeek || state.scout.careerPath !== "independent") {
    const club = state.clubs[m.clubId];
    if (club && m.reservedExpenses)
      state = {
        ...state,
        clubs: {
          ...state.clubs,
          [club.id]: {
            ...club,
            budget: club.budget + m.reservedExpenses,
            scoutingBudget: getClubScoutingBudget(club) + m.reservedExpenses,
          },
        },
      };
    const trial = m.visits.find((v) => v.purpose === "trial");
    const registration = keeper?.placedClubId && state.clubs[keeper.placedClubId]?.name;
    const trialResult =
      m.advice?.verdict === "recommend" && m.vacancy !== "filled"
        ? registration
          ? m.keeper.name + " registered with " + registration + "."
          : trial?.status === "attended"
            ? m.keeper.name +
              " attended the academy trial. No registration was recorded by the close of the instruction."
            : "The reserved academy trial closed without a visit from your agency."
        : undefined;
    return withMandate(state, {
      ...m,
      status: "closed",
      reservedExpenses: 0,
      outcome: trialResult ?? m.outcome ?? "The recruitment window closed.",
    });
  }
  for (const v of m.visits.filter(
    (v) => v.cover === "owner" && v.status === "booked" && v.week === state.currentWeek,
  )) {
    const slot = state.schedule.activities[v.day];
    if (slot?.mandateVisit?.visitId === v.id) continue;
    const invited = bookMandateOwnerVisit(state, m, v);
    if (invited !== state) state = invited;
    else
      m = record(
        {
          ...m,
          visits: m.visits.map((x) =>
            x.id === v.id ? { ...x, status: "open", cover: undefined, coverName: undefined, coverFee: undefined } : x,
          ),
        },
        state.currentWeek,
        "Your reservation for " + m[v.role].name + " could not be placed. Choose available cover before Saturday.",
      );
  }
  return reserveStandingCover(withMandate(state, m));
}
