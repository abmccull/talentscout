"use client";

import { useMemo, useState } from "react";
import { useGameStore } from "@/stores/gameStore";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ChevronDown,
  ChevronUp,
  Pencil,
  Check,
  X,
  BedDouble,
} from "lucide-react";
import type { AgencyEmployee, AgencyEmployeeRole, FinancialRecord } from "@/engine/core/types";
import { getCountryDisplayName, normalizeCountryKey } from "@/lib/country";
import {
  getEmployeePayEffects,
  getEmployeeSalaryBand,
} from "@/engine/finance";
import { gameWeeksBetween } from "@/engine/core/gameDate";
import { buildStakeholderEcologyProfile } from "@/engine/consequences";
import { StakeholderEcologyPanel } from "../StakeholderEcologyPanel";
import { getTrainingOptions, ROLE_SKILL_NAMES } from "@/engine/finance/employeeSkills";
import { getEmployeePromotionOffer, getEmployeePromotionBlockReason } from "@/engine/finance/employeeRecruitment";
import { getDismissalCost } from "@/engine/finance/employeeDeparture";
import { getEarnedEmployeePay } from "@/engine/finance/employeePayroll";
import { STAFF_ROLE_LABELS, staffMoney } from "./StaffRecruitment";
import { EmployeeRecord } from "./EmployeeRecord";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getMoraleColor(morale: number): string {
  if (morale >= 70) return "text-emerald-400";
  if (morale >= 40) return "text-amber-400";
  return "text-red-400";
}

function getMoraleLabel(morale: number): string {
  if (morale >= 80) return "Excellent";
  if (morale >= 60) return "Good";
  if (morale >= 40) return "Fair";
  if (morale >= 20) return "Low";
  return "Critical";
}

function getAssignmentOptions(
  role: AgencyEmployeeRole,
  countries: string[],
  watchedPlayers: Array<{ id: string; name: string }>,
): Array<{ label: string; value: string }> {
  const options: Array<{ label: string; value: string }> = [];

  if (role === "scout" || role === "mentee") {
    for (const player of watchedPlayers) {
      options.push({ label: `Watch ${player.name}`, value: `scoutPlayer:${player.id}` });
    }
    for (const country of countries) {
      options.push({ label: `Cover ${getCountryDisplayName(country)}`, value: `scoutRegion:${country}` });
    }
    options.push({ label: "Idle", value: "idle" });
  } else if (role === "analyst") {
    options.push({ label: "Analyze Reports", value: "analyzeReports" });
    options.push({ label: "Idle", value: "idle" });
  } else if (role === "administrator") {
    options.push({ label: "Admin Duties", value: "adminDuties" });
    options.push({ label: "Idle", value: "idle" });
  } else if (role === "relationshipManager") {
    options.push({ label: "Manage Clients", value: "manageClients" });
    options.push({ label: "Idle", value: "idle" });
  } else {
    options.push({ label: "Idle", value: "idle" });
  }

  return options;
}

function parseAssignmentValue(value: string): { type: string; region?: string; playerId?: string } {
  if (value.startsWith("scoutRegion:")) {
    return { type: "scoutRegion", region: value.slice("scoutRegion:".length) };
  }
  if (value.startsWith("scoutPlayer:")) return { type: "scoutPlayer", playerId: value.slice("scoutPlayer:".length) };
  return { type: value };
}

function currentAssignmentValue(emp: AgencyEmployee): string {
  if (!emp.currentAssignment || emp.currentAssignment.type === "idle") return "idle";
  if (emp.currentAssignment.type === "scoutPlayer") return `scoutPlayer:${emp.currentAssignment.targetPlayerId}`;
  if (emp.currentAssignment.type === "scoutRegion" && emp.currentAssignment.targetRegion) {
    return `scoutRegion:${emp.currentAssignment.targetRegion}`;
  }
  return emp.currentAssignment.type;
}

// ─── Component ────────────────────────────────────────────────────────────────

interface EmployeeCardProps {
  emp: AgencyEmployee;
  finances: FinancialRecord;
  currentWeek: number;
  currentSeason: number;
  countries: string[];
  watchedPlayers: Array<{ id: string; name: string; country?: string }>;
  clientBriefs?: Array<{ id: string; name: string }>;
  onFire: (id: string) => void;
  confirmFireId: string | null;
  onConfirmFire: (id: string | null) => void;
  onTrain: (employeeId: string, skillIndex: 1 | 2 | 3) => void;
}

export function EmployeeCard({
  emp,
  finances,
  currentWeek,
  currentSeason,
  countries,
  watchedPlayers,
  clientBriefs = [],
  onFire,
  confirmFireId,
  onConfirmFire,
  onTrain,
}: EmployeeCardProps) {
  const assignAgencyEmployee = useGameStore((s) => s.assignAgencyEmployee);
  const adjustEmployeeSalary = useGameStore((s) => s.adjustEmployeeSalary);
  const promote = useGameStore(s => s.promoteAgencyEmployee);
  const employerReputation = useGameStore((s) => s.gameState?.scout.reputation ?? 50);
  const fixtures = useGameStore((s) => s.gameState?.fixtures ?? {});
  const consequenceState = useGameStore((s) => s.gameState?.consequenceState);
  const scoutId = useGameStore((s) => s.gameState?.scout.id);

  const [logsOpen, setLogsOpen] = useState(false);
  const [relationshipOpen, setRelationshipOpen] = useState(false);
  const [editingSalary, setEditingSalary] = useState(false);
  const [salaryInput, setSalaryInput] = useState(String(emp.salary));
  const [salaryError, setSalaryError] = useState<string | null>(null);

  const office = finances.satelliteOffices.find(item => item.employeeIds.includes(emp.id));
  const local = (country?: string) => !office || Boolean(country && normalizeCountryKey(country) === normalizeCountryKey(office.region));
  const assignmentOpts = getAssignmentOptions(emp.role, countries.filter(c => local(c)), watchedPlayers.filter(p => local(p.country)));
  const assignVal = currentAssignmentValue(emp);
  const salaryBand = getEmployeeSalaryBand(emp, employerReputation);
  const payEffects = getEmployeePayEffects(emp, employerReputation);
  const payPositionLabel = payEffects.position === "underMarket"
    ? "Under market"
    : payEffects.position === "premium"
      ? "Premium"
      : "Fair";
  const payPositionClass = payEffects.position === "underMarket"
    ? "border-red-500/30 bg-red-500/10 text-red-300"
    : payEffects.position === "premium"
      ? "border-blue-500/30 bg-blue-500/10 text-blue-300"
      : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";

  const tenureWeeks = Math.max(0, gameWeeksBetween(
    fixtures,
    { season: emp.hiredSeason, week: emp.hiredWeek },
    { season: currentSeason, week: currentWeek },
  ));

  function handleAssignmentChange(value: string) {
    const { type, region, playerId } = parseAssignmentValue(value);
    const previous = emp.currentAssignment;
    const startProspectSearch = type === "scoutRegion" && previous?.type !== "scoutRegion" && !previous?.targetClubId;
    assignAgencyEmployee(emp.id, {
      type: type as "scoutRegion" | "scoutPlayer" | "analyzeReports" | "manageClients" | "adminDuties" | "idle",
      targetRegion: region,
      targetPlayerId: playerId,
      targetClubId: type === "scoutRegion" || type === "scoutPlayer" ? emp.currentAssignment?.targetClubId : undefined,
      searchIntent: type === "scoutRegion" && (startProspectSearch || previous?.searchIntent === "independent")
        ? "independent" : undefined,
      assignedWeek: currentWeek,
      assignedSeason: currentSeason,
    });
  }

  function handleSalarySave() {
    const val = parseInt(salaryInput, 10);
    if (!Number.isFinite(val)) {
      setSalaryError("Enter a valid monthly salary.");
      return;
    }
    if (val < salaryBand.minimum || val > salaryBand.maximum) {
      setSalaryError(
        `Offer must be between £${salaryBand.minimum.toLocaleString()} and £${salaryBand.maximum.toLocaleString()}.`,
      );
      return;
    }
    adjustEmployeeSalary(emp.id, val);
    setSalaryError(null);
    setEditingSalary(false);
  }

  const promotion = getEmployeePromotionOffer(emp, employerReputation, finances);
  const severance = getDismissalCost(emp);
  const earnedWages = getEarnedEmployeePay(emp);
  const trainingOptions = getTrainingOptions(emp, finances.balance);
  const regionalWork = Object.entries(emp.regionalExperience ?? {}).filter(([, weeks]) => weeks > 0)
    .sort(([countryA, weeksA], [countryB, weeksB]) => weeksB - weeksA || countryA.localeCompare(countryB));
  const recentLogs = (emp.weeklyLog ?? []).slice(-4).reverse();
  const isConfirmFire = confirmFireId === emp.id;
  const relationshipProfile = useMemo(() => consequenceState && scoutId
    ? buildStakeholderEcologyProfile({
        state: consequenceState,
        stakeholder: { kind: "employee", id: emp.id },
        now: { week: currentWeek, season: currentSeason },
        scoutId,
        baseTrust: emp.morale,
        baseInfluence: Math.min(100, emp.quality * 5),
      })
    : undefined,
  [consequenceState, scoutId, emp.id, emp.morale, emp.quality, currentWeek, currentSeason]);

  return (
    <div className="rounded-lg border border-zinc-800 p-3 space-y-2">
      {/* Header row */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold text-white break-words">{emp.name}</span>
            <Badge variant="secondary" className="text-[10px] shrink-0">
              {STAFF_ROLE_LABELS[emp.role]}
            </Badge>
            {emp.onLeave && (
              <Badge className="text-[10px] shrink-0 bg-amber-500/20 text-amber-400 border-amber-500/30">
                <BedDouble size={9} className="mr-1" aria-hidden="true" />
                On Leave
              </Badge>
            )}
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            Hired {tenureWeeks <= 0 ? "this week" : `${tenureWeeks}w ago`} · {staffMoney(emp.salary)}/mo
            {emp.recruitment && ` · ${emp.recruitment.yearsExperience === 0 ? "First season in the profession" : `${emp.recruitment.yearsExperience} ${emp.recruitment.yearsExperience === 1 ? "year" : "years"} of prior experience`}`}
          </p>
        </div>

        {!isConfirmFire && (
          <Button size="sm" variant="ghost" className="shrink-0 text-xs text-zinc-400 hover:text-red-300"
            aria-label={`Dismiss ${emp.name}`} onClick={() => onConfirmFire(emp.id)}>Dismiss</Button>
        )}
      </div>
      {isConfirmFire && (
        <div role="group" aria-label={`Dismiss ${emp.name}`} className="space-y-2 rounded border border-red-900 p-3">
          <p className="text-sm font-medium">Dismiss {emp.name}?</p>
          <dl className="space-y-1 text-sm text-zinc-200">
            <div className="flex justify-between gap-2"><dt>Earned wages</dt><dd>{staffMoney(earnedWages)}</dd></div>
            <div className="flex justify-between gap-2"><dt>Notice pay</dt><dd>{staffMoney(severance)}</dd></div>
            <div className="flex justify-between gap-2 border-t border-zinc-800 pt-1 font-semibold"><dt>Paid on dismissal</dt><dd>{staffMoney(earnedWages + severance)}</dd></div>
          </dl>
          <p className="text-xs leading-relaxed text-zinc-300">Future assignments will need cover. Their track record stays with the agency.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => onConfirmFire(null)}>Keep employee</Button>
            <Button size="sm" variant="destructive" onClick={() => { onFire(emp.id); onConfirmFire(null); }}>Confirm dismissal</Button>
          </div>
        </div>
      )}

      {/* Stats row */}
      <div className="flex items-center gap-3 text-xs text-zinc-400 flex-wrap">
        <span>Overall <span className="text-zinc-300">{emp.quality}/20</span></span>
        <span className={getMoraleColor(emp.morale)}>
          {getMoraleLabel(emp.morale)} morale
        </span>
        {emp.regionSpecialization && (
          <span className="rounded-full bg-blue-500/10 text-blue-400 px-1.5 py-0.5 text-[10px]">
            Knows {getCountryDisplayName(emp.regionSpecialization)}
          </span>
        )}
      </div>

      <EmployeeRecord employeeId={emp.id} role={emp.role} finances={finances} />
      {emp.recruitment?.hiringSource && <p className="text-xs text-zinc-300">Recruited through {emp.recruitment.hiringSource}.</p>}

      {regionalWork.length > 0 && (
        <details className="border-b border-zinc-800">
          <summary className="cursor-pointer py-3 text-sm text-zinc-200">Regional field experience</summary>
          <ul className="space-y-1 pb-3 text-sm text-zinc-300">
            {regionalWork.map(([country, weeks]) => <li key={country}>{getCountryDisplayName(country)} · {weeks} {weeks === 1 ? "week" : "weeks"} of coverage</li>)}
          </ul>
        </details>
      )}

      {/* Skill bars */}
      <div className="space-y-1">
        {emp.skills ? (
          <>
            {ROLE_SKILL_NAMES[emp.role].map((skillName, i) => {
              const level = i === 0 ? emp.skills!.skill1 : i === 1 ? emp.skills!.skill2 : emp.skills!.skill3;
              const xp = i === 0 ? emp.skills!.xp1 : i === 1 ? emp.skills!.xp2 : emp.skills!.xp3;
              const starting = emp.recruitment?.startingSkills;
              const initial = starting && [starting.skill1, starting.skill2, starting.skill3][i];
              const gain = initial === undefined ? undefined : level - initial;
              const threshold = level * 15;
              const xpPct = threshold > 0 ? Math.min(100, (xp / threshold) * 100) : 100;
              return (
                <div key={skillName}>
                  <div className="mb-0.5 flex justify-between gap-2 text-xs text-zinc-300">
                    <span>{skillName}</span>
                    <span className="text-zinc-300">
                      {gain !== undefined && gain > 0 && <span className="mr-2 text-emerald-300">+{gain} since hire</span>}{level}/20
                    </span>
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${(level / 20) * 100}%` }}
                    />
                  </div>
                  {level < 20 && (
                    <div className="h-0.5 w-full overflow-hidden rounded-full bg-zinc-800/50 mt-0.5">
                      <div
                        className="h-full rounded-full bg-emerald-500/30 transition-all"
                        style={{ width: `${xpPct}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </>
        ) : (
          <>
            <div className="mb-0.5 flex justify-between gap-2 text-xs text-zinc-300">
              <span>Quality</span>
              <span>{emp.quality}/20</span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${(emp.quality / 20) * 100}%` }}
              />
            </div>
          </>
        )}
      </div>

      {/* Salary decision */}
      <details className="border-b border-zinc-800">
        <summary className="cursor-pointer py-3 text-sm text-zinc-200">Pay and contract · {payPositionLabel}</summary>
        <div className="space-y-1.5 pb-3">
        {emp.recruitment && <p className="text-sm text-zinc-200">Earned wages awaiting payroll · {staffMoney(earnedWages)}</p>}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-zinc-400">Monthly salary</span>
          <Badge variant="outline" className={`text-[10px] ${payPositionClass}`}>
            {payPositionLabel}
          </Badge>
          <span className="text-[10px] text-zinc-400">
            Pay satisfaction {Math.round(emp.paySatisfaction ?? 65)}/100
          </span>
        </div>
        {editingSalary ? (
          <div>
            <div className="flex items-center gap-1">
              <span className="text-xs text-zinc-400">£</span>
              <input
                type="number"
                min={salaryBand.minimum}
                max={salaryBand.maximum}
                step={25}
                value={salaryInput}
                onChange={(event) => {
                  setSalaryInput(event.target.value);
                  setSalaryError(null);
                }}
                className="min-h-11 w-28 rounded border border-zinc-700 bg-zinc-900 px-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
                aria-label={`New monthly salary for ${emp.name}`}
                aria-describedby={`salary-guidance-${emp.id} salary-error-${emp.id}`}
                aria-invalid={salaryError !== null}
              />
              <span className="text-xs text-zinc-400">/mo</span>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={handleSalarySave}
                className="h-11 w-11 text-emerald-400 hover:bg-emerald-500/10 hover:text-emerald-300"
                aria-label={`Save salary for ${emp.name}`}
              >
                <Check size={12} aria-hidden="true" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={() => {
                  setSalaryInput(String(emp.salary));
                  setSalaryError(null);
                  setEditingSalary(false);
                }}
                className="h-11 w-11 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-300"
                aria-label={`Cancel salary edit for ${emp.name}`}
              >
                <X size={12} aria-hidden="true" />
              </Button>
            </div>
            <p id={`salary-error-${emp.id}`} className="mt-1 text-[10px] text-red-300" aria-live="polite">
              {salaryError}
            </p>
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <span className="text-xs text-zinc-200 font-mono">£{emp.salary.toLocaleString()}/mo</span>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={() => {
                setSalaryInput(String(emp.salary));
                setSalaryError(null);
                setEditingSalary(true);
              }}
              className="h-11 w-11 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-300"
              aria-label={`Edit ${emp.name}'s salary`}
            >
              <Pencil size={10} aria-hidden="true" />
            </Button>
          </div>
        )}
        <p id={`salary-guidance-${emp.id}`} className="text-xs leading-4 text-zinc-400">
          Contract band £{salaryBand.minimum.toLocaleString()}–£{salaryBand.maximum.toLocaleString()}
          {" · "}fair £{salaryBand.fairMinimum.toLocaleString()}–£{salaryBand.fairMaximum.toLocaleString()}
          {" · "}market £{salaryBand.marketRate.toLocaleString()}
        </p>
        <p className="text-xs leading-4 text-zinc-400">
          Based on {STAFF_ROLE_LABELS[emp.role]} · {emp.quality}/20 quality · {emp.experience.toLocaleString()} XP · {employerReputation} agency reputation
        </p>
        <p className="text-xs leading-4 text-zinc-400">
          {payEffects.position === "underMarket"
            ? `Saves £${Math.max(0, salaryBand.marketRate - emp.salary).toLocaleString()}/mo. Morale ${payEffects.weeklyMoraleDelta}/wk, ${Math.round(payEffects.retentionRisk * 100)}% exit risk and ${Math.round(payEffects.poachingChance * 100)}% poach pressure.`
            : payEffects.position === "premium"
              ? `Costs £${Math.max(0, emp.salary - salaryBand.marketRate).toLocaleString()}/mo above market. Improves retention and output up to ${Math.round((payEffects.performanceMultiplier - 1) * 100)}%.`
              : "Market-rate pay keeps exit pressure low."}
        </p>
        </div>
      </details>

      {/* Assignment dropdown */}
      {office && (emp.role === "scout" || emp.role === "mentee") && <p className="text-xs text-zinc-300">
        Posted in {getCountryDisplayName(office.region)}. Change the office posting to cover another country.
      </p>}
      {emp.currentAssignment?.placementCheckId && <p className="text-sm">Visiting a recently signed player this week. Regular duties will resume after the visit.</p>}
      {emp.currentAssignment?.fieldworkId && <p className="text-sm">Reserved for client fieldwork.</p>}
      {!emp.onLeave && !emp.currentAssignment?.placementCheckId && assignmentOpts.length > 0 && (
        <div className="flex items-center gap-2">
          <label htmlFor={`assign-${emp.id}`} className="text-xs text-zinc-400 shrink-0">
            Assignment
          </label>
          <select
            id={`assign-${emp.id}`}
            value={assignVal}
            disabled={Boolean(emp.currentAssignment?.fieldworkId)}
            onChange={(e) => handleAssignmentChange(e.target.value)}
            className="min-h-11 min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-white focus:border-emerald-500 focus:outline-none"
          >
            {assignmentOpts.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      )}
      {!emp.onLeave && !emp.currentAssignment?.fieldworkId && !emp.currentAssignment?.placementCheckId
        && (emp.currentAssignment?.type === "scoutRegion" || (emp.currentAssignment?.type === "scoutPlayer" && clientBriefs.length > 0)) && (
          <label className="flex flex-wrap items-center gap-2 text-sm">Search priority
            <select className="min-h-11 min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-900 px-2"
              aria-label={`Search priority for ${emp.name}`}
              value={emp.currentAssignment.targetClubId ? `club:${emp.currentAssignment.targetClubId}` : emp.currentAssignment.searchIntent ?? "auto"}
              onChange={event => assignAgencyEmployee(emp.id, {
                ...emp.currentAssignment!,
                targetClubId: event.target.value.startsWith("club:") ? event.target.value.slice(5) : undefined,
                searchIntent: event.target.value === "independent" ? "independent" : undefined,
                assignedWeek: currentWeek, assignedSeason: currentSeason,
              })}>
              {emp.currentAssignment.type === "scoutRegion" && <option value="independent">Agency prospect search</option>}
              <option value="auto">Cover outstanding client briefs</option>
              {clientBriefs.map(club => <option value={`club:${club.id}`} key={club.id}>{club.name}</option>)}
            </select>
          </label>)}

      {emp.currentAssignment?.type === "scoutRegion" && !emp.onLeave && !emp.currentAssignment.fieldworkId && !emp.currentAssignment.placementCheckId && (
        <label className="flex min-h-11 items-center gap-2 text-sm text-zinc-200">
          <input type="checkbox" checked={Boolean(emp.currentAssignment.coverFixtureClashes)}
            onChange={event => assignAgencyEmployee(emp.id, { ...emp.currentAssignment!,
              coverFixtureClashes: event.target.checked ? true : undefined })} />
          <span>Cover conflicting fixtures in {getCountryDisplayName(emp.currentAssignment.targetRegion)}
            <small className="block text-zinc-400">One assignment a week. Check booked travel and competition fees in the scouting calendar.</small>
          </span>
        </label>
      )}

      {emp.role === "mentee" && (
        <div className="border-l-2 border-emerald-800 pl-3">
          {promotion ? (
            <Button size="sm" variant="outline" onClick={() => promote(emp.id, promotion.monthlySalary)}>
              Promote to scout · {staffMoney(promotion.monthlySalary)}/mo
            </Button>
          ) : <p className="text-xs leading-relaxed text-zinc-300">
            {getEmployeePromotionBlockReason(emp, finances) ?? "Scout promotion requires 7/20 in both Coverage and Accuracy, 120 XP and availability for fieldwork."}
            {" "}Experience {emp.experience} XP.
          </p>}
        </div>
      )}
      {trainingOptions.length > 0 && !emp.currentAssignment?.fieldworkId && !emp.currentAssignment?.placementCheckId && (
        <details className="border-b border-zinc-800">
          <summary className="cursor-pointer py-3 text-sm text-zinc-200">Book skills training</summary>
          <ul className="space-y-2 pb-3">
            {trainingOptions.map(option => (
              <li key={option.skillIndex} className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm">{option.skillName} · {option.atMax ? "Fully trained" : `${option.currentLevel} → ${option.currentLevel + 1}`}</p>
                  {!option.atMax && <p className="text-xs text-zinc-400">{option.durationWeeks} weeks away from duties</p>}
                </div>
                {!option.atMax && <Button size="sm" variant="outline" disabled={!option.canAfford}
                  aria-label={`Train ${emp.name} in ${option.skillName} for ${staffMoney(option.cost)}`}
                  onClick={() => onTrain(emp.id, option.skillIndex)}>
                  {option.canAfford ? "Book" : "Needs"} {staffMoney(option.cost)}
                </Button>}
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* Active training indicator */}
      {emp.activeTraining && (
        <div className="flex items-center gap-2 text-xs">
          <Badge className="text-[10px] bg-blue-500/20 text-blue-400 border-blue-500/30">
            Training: {emp.activeTraining.skillName}
          </Badge>
          <span className="text-zinc-500">{emp.activeTraining.weeksRemaining}w remaining</span>
        </div>
      )}

      {/* Activity log toggle */}
      {recentLogs.length > 0 && (
        <div>
          <button
            onClick={() => setLogsOpen((o) => !o)}
            className="flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-300 transition"
            aria-expanded={logsOpen}
          >
            {logsOpen ? <ChevronUp size={10} aria-hidden="true" /> : <ChevronDown size={10} aria-hidden="true" />}
            Activity log ({recentLogs.length})
          </button>
          {logsOpen && (
            <ul className="mt-1.5 space-y-1 pl-2 border-l border-zinc-800">
              {recentLogs.map((log, i) => (
                <li key={i} className="text-xs text-zinc-400">
                  <span className="text-zinc-600 font-mono">S{log.season}W{log.week}</span>{" "}
                  {log.action}
                  {log.result && (
                    <span className="text-zinc-400"> — {log.result}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {relationshipProfile && (
        <div>
          <button
            type="button"
            onClick={() => setRelationshipOpen((open) => !open)}
            className="flex min-h-11 items-center gap-1 text-xs text-sky-300 transition hover:text-sky-200"
            aria-expanded={relationshipOpen}
            aria-controls={`employee-relationship-${emp.id}`}
          >
            {relationshipOpen
              ? <ChevronUp size={12} aria-hidden="true" />
              : <ChevronDown size={12} aria-hidden="true" />}
            History, promises and trust
            {relationshipProfile.influence.activeObligations > 0 && (
              <Badge className="ml-1 border-amber-400/30 bg-amber-400/10 text-[10px] text-amber-200">
                {relationshipProfile.influence.activeObligations} active
              </Badge>
            )}
          </button>
          {relationshipOpen && (
            <div id={`employee-relationship-${emp.id}`} className="mt-2">
              <StakeholderEcologyPanel
                profile={relationshipProfile}
                title="Employment relationship"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
