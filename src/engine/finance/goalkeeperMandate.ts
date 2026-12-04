import { qualifyRoleRecommendation, roleReplyText, rememberVacancyRole } from "./vacancyRoleCondition";
import { isClubBlacklisted } from "../network/clubAccess";
import type { GameState } from "../core/types";
import { independentTrialReceipt } from "./independentTrialReceipt";
import { rememberAcademyRecommendation } from "./placementRecommendationMemory";
import type { GoalkeeperMandate, GoalkeeperMandateChoice, MandateVisit } from "../core/types/goalkeeperMandate";
import { removeActivity } from "../core/calendar";
import { isWeekPlanningLocked } from "../core/quickScout";
import { bookMandateOwnerVisit } from "../world/mandateBooking";
import { getFixtureCoverageOptions, getStandingFixtureCover, type CoverageFixture } from "./fixtureCoverage";
import { MANDATE_TRAVEL } from "./goalkeeperMandateCash";
import { makeOpeningGoalkeeperMandate, makeMandateVisit } from "./goalkeeperMandateOffer";
import { mandateRoleName, mandateVisitSubject } from "./mandateTerms";
import { academyTrialAlternatives, recordAcademyTrialNomination } from "./academyTrialNominations";
import { getClubScoutingBudget } from "./reportMarketplace";

export function getGoalkeeperMandate(state: GameState) {
  return state.finances?.goalkeeperMandate ?? makeOpeningGoalkeeperMandate(state);
}
export function withMandate(state: GameState, m: GoalkeeperMandate): GameState {
  return { ...state, finances: { ...state.finances!, goalkeeperMandate: m } };
}
export function fixtureForCover(v: MandateVisit): CoverageFixture {
  return {
    id: v.id,
    season: v.season,
    week: v.week,
    day: v.day,
    country: v.country,
    playerId: v.playerId,
    roster: v.roster,
    groundId: v.ground.groundId,
    groundName: v.ground.groundName,
    ...(v.role === "winger" && { sourceKind: "discovery" as const }),
  };
}
export function mandateCoverageOptions(state: GameState, visit: MandateVisit) {
  return getFixtureCoverageOptions(state, fixtureForCover(visit));
}
function coverOption(state: GameState, v: MandateVisit, cover: string) {
  return mandateCoverageOptions(state, v).find((o) =>
    cover === "associate" ? o.kind === "associate" : o.id === cover,
  );
}
export function mandateAdviceSources(m: GoalkeeperMandate) {
  return [
    ...new Set(
      m.visits.filter((v) => v.role === "keeper" && v.status === "attended" && v.evidenceId).map((v) => v.sourceId),
    ),
  ];
}
function cannotBook(state: GameState, m: GoalkeeperMandate, v: MandateVisit, cover: string) {
  if (v.status !== "open") return "This fixture already has a decision.";
  if (v.role === "keeper" && v.purpose === "fixture" && m.status !== "accepted")
    return "Accept the " + mandateRoleName(m) + " mandate to use the club's invitation.";
  if (v.purpose === "trial" && (m.advice?.verdict !== "recommend" || m.vacancy === "filled"))
    return "The club's reserved trial has closed.";
  const subject = state.unsignedYouth[mandateVisitSubject(m, v).youthId];
  if (!subject || subject.placed || subject.retired || subject.player.injured)
    return "The named player is unavailable.";
  if (
    v.season !== state.currentSeason ||
    v.week < state.currentWeek ||
    (v.week === state.currentWeek && v.day < (state.schedule.decisionProgress?.day ?? 0))
  )
    return "This fixture has passed.";
  if (v.week > state.currentWeek + 1) return "Bookings open the week before the fixture.";
  if (cover === "owner") {
    if (m.visits.some((x) => x.week === v.week && x.day === v.day && x.status === "booked" && x.cover === "owner"))
      return "You already have a fixture at the same time.";
    if (v.week === state.currentWeek && bookMandateOwnerVisit(state, m, v) === state)
      return "Your calendar or location prevents attendance.";
    return;
  }
  const option = coverOption(state, v, cover);
  if (!option) return "This person is unavailable for that fixture.";
  if (state.finances!.balance < option.fee + MANDATE_TRAVEL)
    return option.fee ? "Available cash cannot cover the associate and travel." : "Available cash cannot cover the trip.";
}
export function getMandateChoiceRestriction(state: GameState, choice: GoalkeeperMandateChoice): string | undefined {
  const m = getGoalkeeperMandate(state);
  if (!m || !state.finances || isWeekPlanningLocked(state) || state.scout.careerPath !== "independent")
    return "There is no open agency decision.";
  if (m.season !== state.currentSeason || state.currentWeek > m.closingWeek) return "This instruction has finished.";
  if (choice.kind === "accept" || choice.kind === "decline") {
    if (m.status !== "offered" || state.currentWeek > m.openingWeek + 1 || m.vacancy === "filled")
      return "The club has closed the offer.";
    const club = state.clubs[m.clubId];
    if (choice.kind === "accept" && isClubBlacklisted(state.finances, m.clubId)) return "The club has stopped accepting agency business.";
    if (
      choice.kind === "accept" &&
      (!club || Math.min(club.budget, getClubScoutingBudget(club)) < 2 * MANDATE_TRAVEL + m.assessmentFee)
    )
      return "The director cannot fund the offer.";
    return;
  }
  if (choice.kind === "advise" || choice.kind === "nominate") {
    if (isClubBlacklisted(state.finances, m.clubId)) return "The club has stopped accepting agency advice.";
    if (m.status !== "accepted" || m.vacancy === "filled" || state.currentWeek > m.deadlineWeek)
      return "The director is no longer taking advice for this vacancy.";
    if (choice.kind === "nominate")
      return academyTrialAlternatives(state, m).some(candidate => candidate.reportId === choice.reportId)
        ? undefined : "The director needs a shareable report citing your visit to an available player in this position.";
    if (mandateAdviceSources(m).length < 2) return "The director needs two dated " + mandateRoleName(m) + " observations.";
    const youth = state.unsignedYouth[m.keeper.youthId];
    if (choice.verdict === "recommend" && (!youth || youth.placed || youth.retired || youth.player.injured))
      return m.keeper.name + " is unavailable for the trial.";
    return;
  }
  if (!("visitId" in choice)) return "Unknown instruction.";
  const v = m.visits.find((item) => item.id === choice.visitId);
  if (!v) return "The appointment is unavailable.";
  if (choice.kind === "cancel") {
    if (
      v.status !== "booked" ||
      v.week < state.currentWeek ||
      (v.week === state.currentWeek &&
        (v.day < (state.schedule.decisionProgress?.day ?? 0) ||
          Object.values(state.observations).some((o) => o.watchSourceId === v.sourceId)))
    )
      return "This visit can no longer be cancelled.";
    return;
  }
  return cannotBook(state, m, v, choice.cover);
}
export function reserveStandingCover(state: GameState): GameState {
  const m = state.finances?.goalkeeperMandate;
  if (!m || state.scout.careerPath !== "independent" || m.season !== state.currentSeason || state.currentWeek > m.closingWeek) return state;
  let next = state;
  for (const v of m.visits) {
    if (
      v.status !== "open" ||
      state.finances!.balance < MANDATE_TRAVEL ||
      v.week < state.currentWeek ||
      v.week > state.currentWeek + 1
    )
      continue;
    const ownerClash =
      m.visits.some((o) => o.week === v.week && o.day === v.day && o.cover === "owner" && o.status === "booked") ||
      (v.week === state.currentWeek && !!state.schedule.activities[v.day]);
    if (!ownerClash) continue;
    const standing = getStandingFixtureCover(next, fixtureForCover(v));
    if (!standing || cannotBook(next, m, v, standing.id)) continue;
    const current = next.finances!.goalkeeperMandate!;
    next = withMandate(next, {
      ...current,
      visits: current.visits.map((row) =>
        row.id === v.id
          ? { ...row, status: "booked", cover: standing.id, coverName: standing.name, coverFee: standing.fee }
          : row,
      ),
    });
  }
  return next;
}
export function resolveGoalkeeperMandateChoice(state: GameState, choice: GoalkeeperMandateChoice): GameState {
  if (getMandateChoiceRestriction(state, choice)) return state;
  const m = getGoalkeeperMandate(state)!;
  let next = state,
    updated: GoalkeeperMandate = m;
  if (choice.kind === "accept") {
    const reservedExpenses = 2 * MANDATE_TRAVEL + m.assessmentFee,
      club = state.clubs[m.clubId];
    next = {
      ...state,
      clubs: {
        ...state.clubs,
        [club.id]: {
          ...club,
          budget: club.budget - reservedExpenses,
          scoutingBudget: getClubScoutingBudget(club) - reservedExpenses,
        },
      },
    };
    updated = { ...m, status: "accepted", reservedExpenses };
  } else if (choice.kind === "decline") {
    updated = {
      ...m,
      status: "declined",
      outcome: "You declined the director's instruction. " + m.winger.name + " remains available to watch.",
    };
  } else if (choice.kind === "advise" || choice.kind === "nominate") {
    const alternative = choice.kind === "nominate" ? academyTrialAlternatives(state, m).find(row => row.reportId === choice.reportId) : undefined;
    const verdict = choice.kind === "nominate" ? "recommend" : choice.verdict;
    const recommended = verdict === "recommend";
    const trialist = alternative?.prospect ?? m.keeper;
    const sourceIds = mandateAdviceSources(m);
    const report = alternative && state.reports[alternative.reportId];
    const ids = alternative?.observationIds ?? Object.values(state.observations ?? {}).filter(w => !!w.watchSourceId && sourceIds.includes(w.watchSourceId)).map(w=>w.id);
    const reply = recommended && choice.conditionId ? qualifyRoleRecommendation(state,trialist.playerId,m.roleDemand,choice.conditionId,ids,
      report ? {season:report.submittedSeason,week:report.submittedWeek} : undefined, report?.id) : undefined;
    if (choice.conditionId && !reply) return state;
    if (reply) next=rememberVacancyRole(state,m.id,reply);
    if (reply?.response === "seekEvidence") {
      if (m.roleReplies?.some(r=>r.evidenceId===reply.evidenceId && r.playerId===reply.playerId)) return state;
      return withMandate(next,{...m,roleReplies:[...(m.roleReplies ?? []),reply],history:[...m.history,{week:state.currentWeek,text:roleReplyText(reply)}]});
    }
    const advice = { verdict, week: state.currentWeek, sourceIds, ...(reply && {roleCondition:reply}), ...(alternative && { alternative, assessmentEarned: sourceIds.length >= 2 }) };
    if (alternative) next = recordAcademyTrialNomination(next, m, state.reports[alternative.reportId]);
    updated = {
      ...m,
      status: "answered",
      advice,
      callback: !recommended,
      outcome: recommended
        ? "The director reserved the academy trial for " + trialist.name + (alternative ? " on your recommendation." : ".")
        : "The director accepted your recommendation to pass and offered a follow-up brief.",
      visits: recommended
        ? [...m.visits, makeMandateVisit(state, { ...m, advice }, "keeper", m.deadlineWeek + 1, "trial")]
        : m.visits,
    };
  } else if ("visitId" in choice) {
    const visit = m.visits.find((v) => v.id === choice.visitId)!;
    let changed: MandateVisit;
    if (choice.kind === "cancel") {
      const slot = state.schedule.activities[visit.day];
      if (slot?.mandateVisit?.visitId === visit.id)
        next = { ...state, schedule: removeActivity(state.schedule, visit.day) };
      changed = { ...visit, status: "open", cover: undefined, coverName: undefined, coverFee: undefined };
    } else {
      const selected = choice.cover === "owner" ? undefined : coverOption(state, visit, choice.cover)!;
      changed = {
        ...visit,
        status: "booked",
        cover: selected?.id ?? "owner",
        coverName: selected?.name ?? "You",
        coverFee: selected?.fee ?? 0,
      };
      if (!selected && visit.week === state.currentWeek) next = bookMandateOwnerVisit(state, m, visit);
    }
    updated = { ...m, visits: m.visits.map((v) => (v.id === visit.id ? changed : v)) };
  }
  const booked = reserveStandingCover(withMandate(next, updated));
  if (updated.advice?.verdict === "recommend" && !m.advice) {
    const nominee = updated.advice.alternative?.prospect.playerId ?? m.keeper.playerId;
    return rememberAcademyRecommendation(booked, independentTrialReceipt(state, m.id, nominee));
  }
  return booked;
}
