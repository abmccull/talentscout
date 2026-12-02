import type { AgencyEmployee, ClientFieldwork, FinancialRecord, GameDate } from "../core/types";
import { annualizeMonthlyAmount, WEEKS_PER_YEAR } from "../core/annualization";
import { applyBalanceTransaction } from "./expenses";
import { getEarnedEmployeePay } from "./employeePayroll";

type DepartureReason = "dismissed" | "resigned" | "poached" | "distress" | "practiceClosed";

/** A permanent identity for financial and football outcomes earned after a departure. */
export type FormerAgencyEmployee = Pick<AgencyEmployee,
  "id" | "name" | "role" | "hiredWeek" | "hiredSeason" | "regionSpecialization" | "recruitment"
> & {
  ended?: GameDate;
  reason: DepartureReason;
};

export function getDismissalCost(employee: AgencyEmployee): number {
  return employee.recruitment ? Math.round(annualizeMonthlyAmount(employee.salary) / WEEKS_PER_YEAR) : 0;
}

function reopenUncoveredWork(job: ClientFieldwork, employeeId: string): ClientFieldwork {
  if (job.status !== "active" || job.employeeId !== employeeId || job.staffNote) return job;
  const visit = job.visit;
  if (visit && visit.status !== "assigned") return job;
  return {
    ...job, employeeId: undefined, delegated: undefined,
    ...(visit && { visit: { ...visit, status: "open", employeeId: undefined, previousAssignment: undefined } }),
  };
}

export function endEmployeeContract(
  finances: FinancialRecord,
  employeeId: string,
  reason: DepartureReason,
  date?: GameDate,
): FinancialRecord {
  const employee = finances.employees.find(e => e.id === employeeId);
  if (!employee) return finances;
  const { id, name, role, hiredWeek, hiredSeason, recruitment, regionSpecialization } = employee;
  const former: FormerAgencyEmployee = { id, name, role, hiredWeek, hiredSeason, recruitment, regionSpecialization, ended: date, reason };
  let settled = finances;
  const payDate = date ?? employee.accruedPay?.through;
  if (payDate && getEarnedEmployeePay(employee) > 0) {
    settled = applyBalanceTransaction(settled, -getEarnedEmployeePay(employee), payDate.week, payDate.season,
      `Final earned salary: ${name}`, `employee-final-pay:${id}`, { employeeId: id, kind: "salary" });
  }
  if (reason === "dismissed" && date) {
    const notice = getDismissalCost(employee);
    settled = applyBalanceTransaction(settled, -notice, date.week, date.season,
      `Notice pay for ${name}`, `employee-dismissal:${id}`, { employeeId: id, kind: "otherCost", label: "Notice pay" });
  }
  return {
    ...settled,
    employees: settled.employees.filter(e => e.id !== id),
    formerEmployees: [...(settled.formerEmployees ?? []), former],
    satelliteOffices: (settled.satelliteOffices ?? []).map(office => office.employeeIds.includes(id)
      ? { ...office, employeeIds: office.employeeIds.filter(member => member !== id) } : office),
    pendingEmployeeEvents: (settled.pendingEmployeeEvents ?? []).filter(event => event.employeeId !== id),
    ...(settled.clientFieldwork && { clientFieldwork: settled.clientFieldwork.map(job => reopenUncoveredWork(job, id)) }),
  };
}
