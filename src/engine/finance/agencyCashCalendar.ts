import type { FinancialRecord, GameDate, GameState } from "../core/types";
import { getScheduledActivityInstances } from "../core/calendar";
import { addGameWeeks, gameDateOrdinal, getSeasonLength } from "../core/gameDate";
import { isFinancialPeriodClose } from "../core/annualization";
import { isScoutAbroad, matchesBookedTravel } from "../world/travel";
import { hireRecruitmentCandidate } from "./agency";
import type { AgencyRecruitmentCandidate } from "./employeeRecruitment";
import { settleWeeklyOperatingCash } from "./expenses";
import { closeRetainerPeriod } from "./retainers";
import { processLoanPayment } from "./loans";
import { processWeeklyInfrastructureCosts } from "./scoutingInvestment";
import { getTournamentVisitCosts } from "./tournamentVisitCosts";
import { getMandateCashEvents } from "./goalkeeperMandateCash";
import { ordinaryCoverageCashEvents } from "./ordinaryFixtureCoverage";
import { settleAgencyOperatingPolicy } from "./agencyStrategy";
import { getSatelliteOfficeCostReferenceId, getSatelliteOfficeMonthlyCostTotal } from "./internationalExpansion";
import { canAttendTerritoryEdition, hasTerritoryAccess } from "./territoryTrials";
import { canRunEmployerTrial } from "../youth/employerVacancy";

export interface DatedCashEvent { date: GameDate; label: string; amount: number; requiresAvailableCash?: boolean }
export interface CashCalendarWeek {
  date: GameDate;
  entries: DatedCashEvent[];
  conditional: DatedCashEvent[];
  unfunded: DatedCashEvent[];
  balance: number;
  overdueDebt: number;
  periodClose: boolean;
  payroll: number;
}

type ForecastOptions = { weeks?: number; candidate?: AgencyRecruitmentCandidate; events?: readonly DatedCashEvent[] };

function bookedCompetitionCosts(state: GameState, date: GameDate): DatedCashEvent[] {
  const events: DatedCashEvent[] = [];
  const seen = new Set<string>();
  for (const { activity } of getScheduledActivityInstances(state.schedule)) {
    const competition = activity.targetId && state.youthTournaments?.[activity.targetId];
    if (!competition || seen.has(competition.id)) continue;
    if (!canRunEmployerTrial(state, activity) || (hasTerritoryAccess(state, competition.id) && !canAttendTerritoryEdition(state, competition))) continue;
    seen.add(competition.id);
    for (const cost of getTournamentVisitCosts(state, competition)) {
      if (!state.finances?.transactions.some(tx => tx.referenceId === cost.referenceId))
        events.push({ date, label: cost.description, amount: cost.amount });
    }
  }
  return events;
}

function cashEntries(finances: FinancialRecord, start: number, state: GameState, date: GameDate) {
  const entries: DatedCashEvent[] = [];
  let payroll = 0;
  const add = (label: string, amount: number) => { if (amount) entries.push({ date, label, amount }); };
  for (const transaction of finances.transactions.slice(start)) {
    if (transaction.referenceId?.endsWith(":operating-expenses")) {
      const costs = finances.expenses;
      const satelliteReference = getSatelliteOfficeCostReferenceId(date.week, date.season);
      const prepaid = finances.transactions.some(tx => tx.referenceId === satelliteReference)
        ? getSatelliteOfficeMonthlyCostTotal(finances) : 0;
      const rentDue = Math.max(0, costs.officeCost + costs.rent + costs.lifestyle - prepaid);
      add("Rent, office and living costs", -rentDue);
      add("Routine travel", -costs.travel);
      add("Other operating costs", transaction.amount + rentDue + costs.travel);
    } else {
      if (transaction.employeeCredit?.kind === "salary") payroll -= transaction.amount;
      const club = transaction.counterpartyId && state.clubs[transaction.counterpartyId];
      const label = transaction.referenceId?.startsWith("retainer-close:") && club
        ? `${club.name} · delivered retainer` : transaction.description;
      add(label, transaction.amount);
    }
  }
  return { entries, payroll };
}

/** Run the guaranteed portions of the weekly settlement on a copy, with today's agreements and calendar.
 * Conditional work and unfunded club invoices are deliberately excluded from available cash. */
export function getAgencyCashCalendar(state: GameState, options: ForecastOptions = {}) {
  const rows: CashCalendarWeek[] = [];
  let finances = state.finances;
  if (!finances) return rows;
  if (options.candidate) {
    finances = hireRecruitmentCandidate(state, options.candidate.role, options.candidate.id) ?? finances;
  }
  let date = { week: state.currentWeek, season: state.currentSeason };
  const competitionCosts = bookedCompetitionCosts(state, date);
  const promised: DatedCashEvent[] = [...getMandateCashEvents(state), ...ordinaryCoverageCashEvents(finances), ...(options.events ?? [])];
  const booking = state.scout.travelBooking;
  const departureBooked = booking && state.schedule.activities.some(activity => matchesBookedTravel(booking, activity));
  const bookedScout = booking && !booking.isAbroad && departureBooked
    ? { ...state.scout, travelBooking: { ...booking, isAbroad: true } } : state.scout;
  const weeks = options.weeks ?? 12;
  for (let offset = 0; offset < weeks; offset++) {
    const seasonLength = getSeasonLength(state.fixtures, date.season);
    const due = promised.filter(event => gameDateOrdinal(date) === gameDateOrdinal(event.date));
    const entries = [...due.filter(event => event.amount >= 0), ...(offset === 0 ? competitionCosts : [])];
    const conditional: DatedCashEvent[] = [];
    const unfunded: DatedCashEvent[] = [];
    // Competition admission is paid during the visit. Mandate cover settles after ordinary bills and debt service.
    const prior = finances.transactions.length;
    finances = { ...finances, balance: finances.balance + entries.reduce((total, event) => total + event.amount, 0) };
    const scout = bookedScout.travelBooking ? { ...bookedScout, travelBooking: { ...bookedScout.travelBooking,
      isAbroad: isScoutAbroad(bookedScout, date.week, date.season) } } : bookedScout;
    finances = settleWeeklyOperatingCash(finances, scout, date.week, date.season, seasonLength, state.difficulty, state);
    finances = processLoanPayment(finances, date.week, date.season, seasonLength);
    const beforeClose = finances;
    const close = closeRetainerPeriod(finances, date.week, date.season, seasonLength);
    for (const event of close.events) {
      if (event.outcome === "paid") continue;
      const contract = beforeClose.retainerContracts.find(item => item.id === event.contractId);
      if (contract) conditional.push({ date, amount: contract.monthlyFee,
        label: `${state.clubs[contract.clubId]?.name ?? "Club"} · ${contract.reportsDeliveredThisMonth}/${contract.requiredReportsPerMonth} reports` });
    }
    finances = settleAgencyOperatingPolicy(close.finances, date);
    finances = processWeeklyInfrastructureCosts({ ...state, currentWeek: date.week, currentSeason: date.season, finances }).finances!;
    const settled = cashEntries(finances, prior, state, date);
    entries.push(...settled.entries);
    for (const visit of due.filter(event => event.amount < 0)) {
      if (visit.requiresAvailableCash && finances.balance < -visit.amount) {
        unfunded.push(visit);
      } else {
        finances = { ...finances, balance: finances.balance + visit.amount };
        entries.push(visit);
      }
    }
    rows.push({ date, entries, conditional, unfunded, payroll: settled.payroll,
      overdueDebt: finances.activeLoan?.arrears ?? 0,
      periodClose: isFinancialPeriodClose(date.week, seasonLength), balance: finances.balance });
    if ((finances.bankruptcyRecoveryCooldown ?? 0) > 0)
      finances = { ...finances, bankruptcyRecoveryCooldown: finances.bankruptcyRecoveryCooldown! - 1 };
    date = addGameWeeks(state.fixtures, date, 1);
  }
  return rows;
}

export function getPayrollCoverage(rows: CashCalendarWeek[]) {
  const closes = rows.filter(row => row.periodClose);
  const shortfall = closes.findIndex(row => row.balance < row.overdueDebt);
  return {
    next: closes[0],
    coveredThrough: closes[shortfall < 0 ? closes.length - 1 : shortfall - 1],
    firstShort: shortfall < 0 ? undefined : closes[shortfall],
  };
}
