"use client";

import { useState } from "react";
import type { AgencyEmployeeRole, GameState } from "@/engine/core/types";
import { getEmployeeHireBlockReason } from "@/engine/finance/agency";
import { getAgencyRecruitmentCandidates, type AgencyRecruitmentCandidate } from "@/engine/finance/employeeRecruitment";
import { ROLE_SKILL_NAMES } from "@/engine/finance/employeeSkills";
import { getCountryDisplayName } from "@/lib/country";
import { Button } from "@/components/ui/button";

export const STAFF_ROLE_LABELS: Record<AgencyEmployeeRole, string> = {
  scout: "Scout",
  mentee: "Scouting intern",
  analyst: "Analyst",
  administrator: "Administrator",
  relationshipManager: "Relationship manager",
};

const pounds = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });
export const staffMoney = (value: number) => pounds.format(value);

type Department = Exclude<AgencyEmployeeRole, "mentee">;
const departmentWork: Record<Department, string> = {
  scout: "Coverage widens the search. Accuracy and local experience shape the report you receive.",
  analyst: "Analysts review the evidence in your reports before you file them.",
  administrator: "Administrators reduce office overhead while assigned to admin duties.",
  relationshipManager: "Relationship managers find clubs seeking a scouting retainer.",
};

export function StaffRecruitment({ state, onHire }: {
  state: GameState;
  onHire: (candidate: AgencyRecruitmentCandidate) => void;
}) {
  const [department, setDepartment] = useState<Department>("scout");
  const finances = state.finances;
  if (!finances) return null;
  const earlyAgency = (finances.independentTier ?? 1) < 3;
  const candidates = getAgencyRecruitmentCandidates(state)
    .filter(candidate => earlyAgency ? candidate.role === "mentee"
      : candidate.role === department || (department === "scout" && candidate.role === "mentee"))
    .sort((a, b) => a.salary - b.salary || a.name.localeCompare(b.name));
  const restrictions = new Set(candidates.map(candidate => getEmployeeHireBlockReason(finances, candidate.role)));
  const commonRestriction = restrictions.size === 1 ? [...restrictions][0] : undefined;
  return (
    <section aria-label="Recruitment" className="space-y-4">
      {earlyAgency ? (
        <div><h3 className="font-semibold text-white">Scouting interns</h3>
          <p className="mt-1 text-sm text-zinc-300">You can supervise one intern from your home office. Field assignments and training build their skills.</p>
        </div>
      ) : <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor="agency-staff-specialism" className="text-sm font-medium text-zinc-200">Find candidates</label>
        <select id="agency-staff-specialism" value={department} onChange={event => setDepartment(event.target.value as Department)}
          className="min-h-11 max-w-full rounded border border-zinc-700 bg-zinc-900 px-3 text-sm text-white">
          <option value="scout">Scouts and interns</option>
          <option value="analyst">Analysts</option>
          <option value="administrator">Administrators</option>
          <option value="relationshipManager">Relationship managers</option>
        </select>
      </div>}
      {commonRestriction && (
        <p className="border-l-2 border-amber-400 pl-3 text-sm text-amber-200">
          {commonRestriction} {!earlyAgency && finances.employees.length >= finances.office.maxEmployees && <a className="underline" href="#agency-office">View offices</a>}
        </p>
      )}
      <p className="text-sm leading-relaxed text-zinc-300">{departmentWork[earlyAgency ? "scout" : department]}</p>
      <p className="text-xs leading-relaxed text-zinc-400">The shortlist refreshes every four weeks. New contracts include one week of notice pay on dismissal.</p>
      {candidates.length === 0 ? <p className="text-sm text-zinc-300">All candidates in this group have already been hired this round.</p> : (
        <ul className="divide-y divide-zinc-800 border-y border-zinc-800">
          {candidates.map(candidate => {
            const experience = candidate.yearsExperience === 0 ? "First season" : `${candidate.yearsExperience} ${candidate.yearsExperience === 1 ? "year" : "years"} of experience`;
            const skills = [candidate.skills.skill1, candidate.skills.skill2, candidate.skills.skill3];
            const restriction = getEmployeeHireBlockReason(finances, candidate.role);
            return (
              <li key={candidate.id} className="py-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="text-base font-semibold text-white">{candidate.name}</h4>
                    <p className="mt-0.5 text-xs text-zinc-300">
                      {candidate.level === "senior" && "Senior "}{STAFF_ROLE_LABELS[candidate.role]} · {experience}
                      {candidate.regionSpecialization && ` · Knows ${getCountryDisplayName(candidate.regionSpecialization)}`}
                    </p>
                  </div>
                  <Button size="sm" variant="outline" disabled={Boolean(restriction)}
                    aria-label={`Hire ${candidate.name} for ${staffMoney(candidate.salary)} a month`}
                    onClick={() => onHire(candidate)}>
                    Hire · {staffMoney(candidate.salary)}/mo
                  </Button>
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2">
                  {ROLE_SKILL_NAMES[candidate.role].map((label, index) => (
                    <div key={label} className="border-l border-zinc-700 pl-2">
                      <dt className="text-xs text-zinc-400">{label}</dt>
                      <dd className="text-sm font-medium tabular-nums text-zinc-100">{skills[index]}<span className="text-xs text-zinc-400">/20</span></dd>
                    </div>
                  ))}
                </dl>
                {restriction && !commonRestriction && <p className="mt-2 text-xs text-amber-200">{restriction}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
