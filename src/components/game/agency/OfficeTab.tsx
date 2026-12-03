"use client";

import { useRef, useState } from "react";
import { useGameStore } from "@/stores/gameStore";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Building2,
  Users,
  ArrowDown,
  ArrowUp,
} from "lucide-react";
import {
  OFFICE_TIERS,
} from "@/engine/finance";
import type {
  OfficeTier,
} from "@/engine/core/types";
import { getOfficeChangeBlockReason } from "@/engine/finance/agency";
import { EmployeeCard } from "./EmployeeCard";
import { StaffRecruitment, STAFF_ROLE_LABELS, staffMoney } from "./StaffRecruitment";
import { EmployeeRecord } from "./EmployeeRecord";
import type { AgencyRecruitmentCandidate } from "@/engine/finance/employeeRecruitment";
import { getEmployeeTrackRecord } from "@/engine/finance/employeeTrackRecord";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { getPlayerScoutingCountry } from "@/engine/world/regionalPresence";
import { getTravelEligibleCountryKeys } from "@/engine/world/countryAvailability";

// ─── Constants ────────────────────────────────────────────────────────────────

const TIER_ORDER: OfficeTier[] = ["home", "coworking", "small", "professional", "hq"];

const TIER_LABELS: Record<OfficeTier, string> = {
  home: "Home Office",
  coworking: "Co-working Space",
  small: "Small Office",
  professional: "Professional Office",
  hq: "Headquarters",
};

const DEPARTURE_LABELS = {
  dismissed: "Dismissed",
  resigned: "Resigned",
  poached: "Joined a rival",
  distress: "Released during financial distress",
  practiceClosed: "Practice closed",
} as const;

type StaffView = "team" | "recruitment" | "former";

export function OfficeTab() {
  const setScreen = useGameStore((s) => s.setScreen);
  const gameState = useGameStore((s) => s.gameState);
  const upgradeAgencyOffice = useGameStore((s) => s.upgradeAgencyOffice);
  const hireAgencyEmployee = useGameStore((s) => s.hireAgencyEmployee);
  const fireAgencyEmployee = useGameStore((s) => s.fireAgencyEmployee);
  const trainAgencyEmployee = useGameStore((s) => s.trainAgencyEmployee);

  const [confirmFire, setConfirmFire] = useState<string | null>(null);

  const [selectedView, setSelectedView] = useState<StaffView | null>(null);
  const [notice, setNotice] = useState("");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  const [formerEmployeeId, setFormerEmployeeId] = useState("");
  const teamButton = useRef<HTMLButtonElement>(null);
  if (!gameState?.finances) return null;

  const { finances } = gameState;
  const { office, employees } = finances;
  const targetIds = new Set(gameState.watchlist);
  for (const employee of employees) {
    if (employee.currentAssignment?.targetPlayerId) targetIds.add(employee.currentAssignment.targetPlayerId);
  }
  const watchedPlayers = [...targetIds].flatMap((id) => {
    const person = resolvePlayerEntity(gameState, id);
    return person && !person.isRetired && !person.unsignedYouth?.placed
      ? [{ id: person.playerId, name: `${person.player.firstName} ${person.player.lastName}`,
        country: person.unsignedYouth?.country ?? getPlayerScoutingCountry(gameState, person.player) }] : [];
  });
  const awaitingReview = finances.staffWorkProducts.filter((product) => product.status === "awaitingReview").length;
  const clientIds = new Set([...finances.retainerContracts, ...finances.consultingContracts]
    .filter(contract => contract.status === "active").map(contract => contract.clubId));
  const clientBriefs = [...clientIds].flatMap(id => gameState.clubs[id] ? [{ id, name: gameState.clubs[id].name }] : []);
  const currentTierIndex = TIER_ORDER.indexOf(office.tier);
  const countries = getTravelEligibleCountryKeys(gameState);

  const former = finances.formerEmployees ?? [];
  const activeEmployee = employees.find(person => person.id === selectedEmployeeId) ?? employees[0];
  const formerEmployee = former.find(person => person.id === formerEmployeeId) ?? former.at(-1);
  const view = selectedView ?? (employees.length > 0 ? "team" : "recruitment");
  const payroll = employees.reduce((sum, employee) => sum + employee.salary, 0);
  const earlyAgency = (finances.independentTier ?? 1) < 3;

  function hire(candidate: AgencyRecruitmentCandidate) {
    hireAgencyEmployee(candidate.role, candidate.id);
    const roster = useGameStore.getState().gameState?.finances?.employees ?? [];
    const hired = roster.find(employee => !employees.some(previous => previous.id === employee.id));
    if (hired) {
      setNotice(`${hired.name} joined the agency for ${staffMoney(hired.salary)} a month.`);
      setSelectedEmployeeId(hired.id);
      setSelectedView("team");
      teamButton.current?.focus();
    } else {
      setNotice("This offer is no longer available. Check the current candidates and office capacity.");
    }
  }

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(16rem,0.55fr)]">
      <Card className="min-w-0" data-tutorial-id="agency-employees">
        <CardHeader className="p-4 pb-2 sm:p-6 sm:pb-3">
          <CardTitle as="h2" className="flex flex-wrap items-center justify-between gap-2 text-base">
            <span className="flex items-center gap-2"><Users size={16} aria-hidden="true" />Agency staff</span>
            <span className="text-xs font-normal text-zinc-300">
              {office.tier === "home" ? `${employees.length} / 1 supervised intern` : `${employees.length} / ${office.maxEmployees} staff`}
              {" · "}{staffMoney(payroll)}/mo payroll
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 p-4 pt-0 sm:p-6 sm:pt-0">
          <div role="group" aria-label="Staff views" className="flex flex-wrap gap-1 border-b border-zinc-800 pb-2">
            {(["team", "recruitment", "former"] as const).map(item => (
              <Button key={item} type="button" size="sm" variant={view === item ? "secondary" : "ghost"}
                aria-pressed={view === item} ref={item === "team" ? teamButton : undefined}
                onClick={() => { setSelectedView(item); setNotice(""); setConfirmFire(null); }}>
                {item === "team" ? "Current staff" : item === "recruitment" ? "Recruitment" : `Former staff (${former.length})`}
              </Button>
            ))}
          </div>
          <p role="status" className={notice ? "text-sm text-zinc-200" : "sr-only"}>{notice}</p>
          {view === "recruitment" && <StaffRecruitment state={gameState} onHire={hire} />}
          {view === "team" && (
            <section aria-label="Current staff" className="space-y-3">
              {finances.staffWorkProducts.length > 0 && (
                <Button variant="outline" onClick={() => setScreen("reportHistory")}>Staff scouting desk · {awaitingReview} new</Button>
              )}
              {employees.length === 0 && <p className="text-sm text-zinc-400">The agency has no employees. Open Recruitment to compare candidates.</p>}
              {employees.length > 1 && <ul aria-label="Choose an employee" className="divide-y divide-zinc-800">
                {employees.map(employee => {
                  const record = getEmployeeTrackRecord(finances, employee.id);
                  return <li key={employee.id}>
                    <button type="button" aria-pressed={employee.id === activeEmployee?.id} onClick={() => {
                      setSelectedEmployeeId(employee.id);
                      setConfirmFire(null);
                    }} className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 px-2 py-2 text-left hover:bg-zinc-800 aria-pressed:bg-zinc-800">
                      <span className="text-sm font-medium">{employee.name}<span className="ml-2 text-xs font-normal text-zinc-300">{STAFF_ROLE_LABELS[employee.role]}</span></span>
                      <span className="text-xs text-zinc-300">Net {staffMoney(record.net)} · Reputation +{record.reputationGained} / −{record.reputationLost}</span>
                    </button>
                  </li>;
                })}
              </ul>}
              {activeEmployee && (
                <EmployeeCard key={activeEmployee.id} emp={activeEmployee} finances={finances}
                  currentWeek={gameState.currentWeek} currentSeason={gameState.currentSeason}
                  countries={countries} watchedPlayers={watchedPlayers} clientBriefs={clientBriefs}
                  onFire={id => {
                    fireAgencyEmployee(id);
                    if (!useGameStore.getState().gameState?.finances?.employees.some(employee => employee.id === id)) {
                      setFormerEmployeeId(id);
                      setSelectedView("team");
                      setNotice(`${activeEmployee.name} left the agency. Their track record is in Former staff.`);
                      teamButton.current?.focus();
                    }
                  }}
                  confirmFireId={confirmFire} onConfirmFire={setConfirmFire} onTrain={trainAgencyEmployee}
                />
              )}
            </section>
          )}
          {view === "former" && (
            <section aria-label="Former staff" className="space-y-4">
              {former.length === 0 && <p className="text-sm text-zinc-400">No staff departures on record.</p>}
              {former.length > 1 && (
                <label className="flex flex-wrap items-center gap-2 text-sm">Former employee
                  <select className="min-h-11 max-w-full rounded border border-zinc-700 bg-zinc-900 px-3 text-sm"
                    value={formerEmployee?.id} onChange={event => setFormerEmployeeId(event.target.value)}>
                    {former.slice().reverse().map(person => <option key={person.id} value={person.id}>{person.name} · {STAFF_ROLE_LABELS[person.role]}
                      {person.ended && ` · S${person.ended.season} W${person.ended.week}`}
                    </option>)}
                  </select>
                </label>
              )}
              {formerEmployee && (
                <div key={formerEmployee.id}>
                  <h3 className="font-semibold text-white">{formerEmployee.name}</h3>
                  <p className="my-1 text-xs text-zinc-300">{STAFF_ROLE_LABELS[formerEmployee.role]} · {DEPARTURE_LABELS[formerEmployee.reason]}
                    {formerEmployee.ended && ` · S${formerEmployee.ended.season} W${formerEmployee.ended.week}`}
                  </p>
                  <EmployeeRecord employeeId={formerEmployee.id} role={formerEmployee.role} finances={finances} />
                </div>
              )}
            </section>
          )}
        </CardContent>
      </Card>
      <Card id="agency-office" className="min-w-0 scroll-mt-3">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <Building2 size={14} className="text-zinc-400" aria-hidden="true" />
            Office
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {earlyAgency && <p className="text-sm text-zinc-300">Your home office has space for one supervised intern. At Agency Founder (tier 3), you can lease an office and hire permanent staff.</p>}
          {(earlyAgency ? [office.tier] : TIER_ORDER).map((tier) => {
            const index = TIER_ORDER.indexOf(tier);
            const config = OFFICE_TIERS[tier];
            const isCurrent = tier === office.tier;
            const isPast = index < currentTierIndex;
            const isNext = index === currentTierIndex + 1;
            const isFuture = index > currentTierIndex + 1;
            const reason = getOfficeChangeBlockReason(finances, tier);

            return (
              <div
                key={tier}
                className={`rounded-lg border p-3 transition ${
                  isCurrent
                    ? "border-emerald-600/50 bg-emerald-950/20"
                    : isPast
                      ? "border-zinc-800 opacity-50"
                      : "border-zinc-800"
                }`}
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">
                      {TIER_LABELS[tier]}
                    </span>
                    {isCurrent && (
                      <Badge variant="success" className="text-[10px]">
                        Current
                      </Badge>
                    )}
                  </div>
                  {(isNext || isPast) && (
                    <Button
                      size="sm"
                      variant={isNext ? "default" : "outline"}
                      disabled={Boolean(reason)}
                      onClick={() => upgradeAgencyOffice(tier)}
                      className="h-7 text-xs"
                    >
                      {isNext ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />}
                      {isNext ? "Upgrade" : "Downsize"}
                    </Button>
                  )}
                  {isFuture && !isCurrent && (
                    <span className="text-[10px] text-zinc-600">
                      Upgrade sequentially
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-zinc-400">
                  <span>£{config.monthlyCost.toLocaleString()}/mo</span>
                  <span>+{Math.round(config.qualityBonus * 100)} points to staff lead quality</span>
                  <span>{tier === "home" ? "1 supervised intern" : `${config.maxEmployees} staff max`}</span>
                </div>
                {isNext && <p className="mt-1 text-xs text-zinc-400">Deposit due now £{config.monthlyCost.toLocaleString()}.</p>}
                {(isNext || isPast) && reason && <p className="mt-1 text-xs text-amber-300">{reason}</p>}
              </div>
            );
          })}
        </CardContent>
      </Card>

    </div>
  );
}
