import type { AgencyEmployee, FinancialRecord, GameDate } from "../core/types";
import { MONTHS_PER_YEAR } from "../core/annualization";
import { gameDateOrdinal } from "../core/gameDate";
import { normalizeEmployeeContract } from "./employeeEconomics";

export function getEarnedEmployeePay(employee: AgencyEmployee): number {
  return employee.accruedPay?.amount ?? 0;
}

/** Spread the agreed wage over the competition weeks in this particular financial period. */
export function accrueEmployeeWages(finances: FinancialRecord, date: GameDate, seasonLength: number, reputation: number): FinancialRecord {
  const { week } = date;
  if (!finances.employees?.length || !Number.isInteger(week) || week < 1 || week > seasonLength) return finances;
  const through = gameDateOrdinal(date);
  const period = Math.floor((week - 1) * MONTHS_PER_YEAR / seasonLength);
  const periodWeeks = Math.ceil((period + 1) * seasonLength / MONTHS_PER_YEAR) - Math.ceil(period * seasonLength / MONTHS_PER_YEAR);
  let changed = false;
  const employees = finances.employees.map(employee => {
    const previous = employee.accruedPay;
    // An existing contract joins weekly accrual after its first regular payday.
    if (!employee.recruitment && !previous) return employee;
    if (previous && gameDateOrdinal(previous.through) >= through) return employee;
    if (employee.hiredSeason > date.season || (employee.hiredSeason === date.season && employee.hiredWeek > week)) return employee;
    const priorAmount = previous?.amount ?? 0;
    const remainder = previous?.periodWeeks === periodWeeks ? previous.remainder : 0;
    const salary = normalizeEmployeeContract(employee, reputation).employee.salary;
    const earned = salary + remainder;
    const wholePounds = Math.round(earned / periodWeeks);
    changed = true;
    return { ...employee, accruedPay: {
      amount: priorAmount + wholePounds, remainder: earned - wholePounds * periodWeeks, periodWeeks, through: date,
    } };
  });
  return changed ? { ...finances, employees } : finances;
}
