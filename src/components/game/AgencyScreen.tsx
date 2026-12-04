"use client";

import { useState } from "react";
import { useGameStore } from "@/stores/gameStore";
import { GameLayout } from "./GameLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Wrench,
  Building2,
  DollarSign,
  Bell,
  Globe,
  Trophy,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { calculateInfrastructureEffects } from "@/engine/finance";
import { InfrastructureTab } from "./agency/InfrastructureTab";
import { OfficeTab } from "./agency/OfficeTab";
import { ClientsTab } from "./agency/ClientsTab";
import { EventsTab } from "./agency/EventsTab";
import { OfficesTab } from "./agency/OfficesTab";
import { TerritoryTrialPanel } from "./agency/TerritoryTrialPanel";
import { deriveRegionalPresence } from "@/engine/world/regionalPresence";
import { getScoutHomeCountry } from "@/engine/world/travel";
import { LegacyTab } from "./agency/LegacyTab";
import { eligibleForIndustryAwards } from "@/engine/finance/awards";
import { AgencyStrategyPanel } from "./agency/AgencyStrategyPanel";
import { canChangeAgencyOperatingPolicy } from "@/engine/finance/agencyStrategy";

// ─── Tab system ──────────────────────────────────────────────────────────────

type TabId = "infrastructure" | "office" | "clients" | "events" | "satellites" | "territories" | "legacy";

interface TabDef {
  id: TabId;
  label: string;
  icon: React.ElementType;
  minTier: number;
  independentOnly: boolean;
  badge?: number;
}

// ─── Roadmap data ────────────────────────────────────────────────────────────

const ROADMAP_TIERS = [
  { tier: 1, name: "Freelance Scout", desc: "Scout independently and supervise a trainee from home.", unlocks: ["Report marketplace", "One trainee"] },
  { tier: 2, name: "Established Freelancer", desc: "Clubs start noticing your work. Your first retainer contract slot opens.", unlocks: ["1 retainer slot", "Agency preview access", "Client pitching"] },
  { tier: 3, name: "Agency Founder", desc: "Lease an office, recruit specialists and promote a trained scout.", unlocks: ["Office upgrades", "Specialist hires", "3 retainer slots", "Full agency management"] },
  { tier: 4, name: "Professional Agency", desc: "Consulting contracts. International expansion. Your name carries weight.", unlocks: ["Consulting contracts", "6 retainer slots", "Satellite offices", "Relationship managers"] },
  { tier: 5, name: "Elite Firm", desc: "Industry leader. Awards ceremonies. Platinum-tier clients. Legacy.", unlocks: ["Unlimited retainers", "12 employees", "Industry awards", "Mentee system", "Platinum clients"] },
];

// ─── Component ───────────────────────────────────────────────────────────────

export function AgencyScreen({ initialTab = "infrastructure" }: { initialTab?: TabId } = {}) {
  const gameState = useGameStore((s) => s.gameState);
  const setScreen = useGameStore((s) => s.setScreen);
  const setAgencyOperatingPolicy = useGameStore((s) => s.setAgencyOperatingPolicy);
  const [activeTab, setActiveTab] = useState<TabId>(initialTab);
  const [roadmapOpen, setRoadmapOpen] = useState(false);

  const pendingEvents = gameState?.finances?.pendingEmployeeEvents ?? [];
  const clientRelationships = gameState?.finances?.clientRelationships ?? [];
  const satelliteOffices = gameState?.finances?.satelliteOffices ?? [];
  const countries = gameState?.countries ?? [];

  if (!gameState?.finances) return null;

  const { finances, scout } = gameState;
  const careerPath = scout.careerPath ?? "club";
  const isIndependent = careerPath === "independent";
  const careerTier = scout.careerTier ?? 1;
  const independentTier = finances.independentTier ?? scout.independentTier ?? 1;

  const infrastructure = gameState.scoutingInfrastructure;
  const infraEffects = calculateInfrastructureEffects(infrastructure);
  const satellitePresence = Object.fromEntries(
    satelliteOffices.map((office) => [
      office.id,
      deriveRegionalPresence(gameState, office.region),
    ]),
  );

  // ── Tab definitions ────────────────────────────────────────────────────────
  const tabs: TabDef[] = [
    { id: "infrastructure", label: "Infrastructure", icon: Wrench, minTier: 1, independentOnly: false },
    { id: "office", label: "Office & Staff", icon: Building2, minTier: 1, independentOnly: true },
    { id: "territories", label: "Territories", icon: Globe, minTier: 1, independentOnly: true },
    { id: "clients", label: "Clients", icon: DollarSign, minTier: 3, independentOnly: true },
    {
      id: "events",
      label: "Events",
      icon: Bell,
      minTier: 3,
      independentOnly: false,
      badge: pendingEvents.length > 0 ? pendingEvents.length : undefined,
    },
    { id: "satellites", label: "Satellite Offices", icon: Globe, minTier: 4, independentOnly: true },
    { id: "legacy", label: "Legacy", icon: Trophy, minTier: 5, independentOnly: false },
  ];

  // Filter tabs by tier and career path
  const visibleTabs = tabs.filter((t) => {
    if (t.id === "legacy" && isIndependent) return eligibleForIndustryAwards(scout) || finances.awards.length > 0;
    if (t.id === "events" && isIndependent && pendingEvents.length > 0) return true;
    // Independent-only tabs use independentTier and require independent path
    if (t.independentOnly) {
      return isIndependent && independentTier >= t.minTier;
    }
    // Universal tabs use careerTier
    return careerTier >= t.minTier;
  });

  // Ensure activeTab is valid
  const activeTabVisible = visibleTabs.some((t) => t.id === activeTab);
  const resolvedTab = activeTabVisible ? activeTab : visibleTabs[0]?.id ?? "infrastructure";

  // ── Summary bar data ──────────────────────────────────────────────────────
  const showFullAgencySummary = isIndependent && independentTier >= 3;
  const policyChangeLocked = showFullAgencySummary
    ? !canChangeAgencyOperatingPolicy(finances, {
        week: gameState.currentWeek,
        season: gameState.currentSeason,
      })
    : false;

  return (
    <GameLayout>
      <div className="game-workspace relative">

        <div className="relative z-10">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h1 className="dossier-title">Agency</h1>
          <Button variant="outline" onClick={() => setScreen("alumniDashboard")}>Player portfolio</Button>
        </div>
        <p className="text-sm text-zinc-400 mb-4">
          {isIndependent
            ? "Build a durable scouting practice without sacrificing the standard that made your name."
            : "Develop the tools, people, and working methods behind your scouting."}
        </p>

        {/* Roadmap card for independent Tier 1-2 (collapsible, informational) */}
        {isIndependent && independentTier < 3 && (
          <div className="mb-4">
            <button
              onClick={() => setRoadmapOpen(!roadmapOpen)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900/50 px-4 py-3 flex items-center justify-between text-left transition hover:border-zinc-700"
            >
              <div>
                <p className="text-sm font-medium text-zinc-300">Agency Roadmap</p>
                <p className="text-xs text-quiet">
                  Tier {independentTier}/5 — Unlock full agency management at Tier 3
                </p>
              </div>
              {roadmapOpen ? <ChevronUp size={16} className="text-quiet" /> : <ChevronDown size={16} className="text-quiet" />}
            </button>
            {roadmapOpen && (
              <Card className="mt-2">
                <CardContent className="pt-4 space-y-4">
                  {ROADMAP_TIERS.map(({ tier: t, name, desc, unlocks }) => {
                    const isCurrent = independentTier === t;
                    const isComplete = independentTier > t;
                    return (
                      <div key={t} className={`rounded-lg border p-4 ${isCurrent ? "border-emerald-500/50 bg-emerald-500/5" : isComplete ? "border-zinc-700 bg-zinc-800/30" : "border-zinc-800 bg-zinc-900/50 opacity-60"}`}>
                        <div className="flex items-center gap-3">
                          <div className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold ${isComplete ? "bg-emerald-500 text-black" : isCurrent ? "bg-emerald-500/20 text-emerald-400 ring-2 ring-emerald-500/50" : "bg-zinc-800 text-quiet"}`}>
                            {isComplete ? "✓" : t}
                          </div>
                          <div>
                            <h4 className={`text-sm font-semibold ${isCurrent ? "text-emerald-400" : isComplete ? "text-zinc-300" : "text-quiet"}`}>Tier {t}: {name}</h4>
                            <p className="text-xs text-quiet">{desc}</p>
                          </div>
                        </div>
                        {(isCurrent || isComplete) && (
                          <div className="mt-2 flex flex-wrap gap-1.5 pl-11">
                            {unlocks.map((u) => (
                              <span key={u} className={`rounded-full px-2 py-0.5 text-xs font-medium ${isComplete ? "bg-zinc-700 text-zinc-400" : "bg-emerald-500/10 text-emerald-400"}`}>{u}</span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Tier Progress */}
                  <div className="border-t border-zinc-800 pt-4 space-y-3">
                    <p className="text-sm font-medium text-zinc-300">Progress to Tier {independentTier + 1}</p>
                    {(() => {
                      const requirements = independentTier === 1
                        ? [
                            { label: "Reputation", current: scout.reputation ?? 0, target: 20 },
                            { label: "Balance", current: finances.balance ?? 0, target: 1000, isCurrency: true },
                            { label: "Reports Submitted", current: scout.reportsSubmitted ?? 0, target: 5 },
                          ]
                        : [
                            { label: "Reputation", current: scout.reputation ?? 0, target: 40 },
                            { label: "Balance", current: finances.balance ?? 0, target: 5000, isCurrency: true },
                            { label: "Reports Submitted", current: scout.reportsSubmitted ?? 0, target: 20 },
                            { label: "Active Retainers", current: finances.retainerContracts?.filter((r: { status: string }) => r.status === "active").length ?? 0, target: 1 },
                          ];
                      return requirements.map(({ label, current, target, isCurrency }) => {
                        const pct = Math.min(100, (current / target) * 100);
                        const met = current >= target;
                        return (
                          <div key={label}>
                            <div className="flex items-center justify-between text-xs mb-1">
                              <span className={met ? "text-emerald-400" : "text-zinc-400"}>{label}</span>
                              <span className={`font-mono ${met ? "text-emerald-400" : "text-zinc-300"}`}>
                                {isCurrency ? `£${current.toLocaleString()}` : current} / {isCurrency ? `£${target.toLocaleString()}` : target}
                                {met && " ✓"}
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                              <div className={`h-full rounded-full transition-all ${met ? "bg-emerald-500" : "bg-amber-500"}`} style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      });
                    })()}
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {/* Summary bar */}
        {showFullAgencySummary ? (
          <div data-tutorial-id="agency-overview">
            <AgencyStrategyPanel
              finances={finances}
              state={gameState}
              onSelectPolicy={setAgencyOperatingPolicy}
              policyChangeLocked={policyChangeLocked}
            />
          </div>
        ) : (
          <dl className="mb-6 flex flex-wrap gap-x-8 gap-y-4 border-y border-[var(--border)] py-4 text-sm" data-tutorial-id="agency-overview">
            <div><dt className="text-quiet">Weekly costs</dt><dd className="mt-1 tabular-nums">£{infraEffects.weeklyCost.toLocaleString()}</dd></div>
            <div><dt className="text-quiet">Report quality</dt><dd className="mt-1 tabular-nums">+{(infraEffects.reportQualityBonus * 100).toFixed(0)}%</dd></div>
          </dl>
        )}

        {/* Tab bar */}
        <div
          className="mb-4 flex items-center gap-1 border-b border-zinc-800 overflow-x-auto"
          role="tablist"
          aria-label="Agency management tabs"
        >
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = resolvedTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                aria-controls={`tabpanel-${tab.id}`}
                id={`tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex min-h-11 items-center gap-1.5 px-3 py-2 text-sm font-medium transition whitespace-nowrap border-b-2 -mb-px ${
                  isActive
                    ? "border-emerald-500 text-emerald-400"
                    : "border-transparent text-quiet hover:text-zinc-300"
                }`}
              >
                <Icon size={13} aria-hidden="true" />
                {tab.label}
                {tab.badge !== undefined && (
                  <span className="ml-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-black">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Tab panels */}
        <div
          role="tabpanel"
          id={`tabpanel-${resolvedTab}`}
          aria-labelledby={`tab-${resolvedTab}`}
        >
          {resolvedTab === "infrastructure" && <InfrastructureTab />}
          {resolvedTab === "territories" && <TerritoryTrialPanel />}

          {resolvedTab === "office" && <OfficeTab />}

          {resolvedTab === "clients" && (
            <div data-tutorial-id="agency-clients">
              <ClientsTab
                clientRelationships={clientRelationships}
                clubs={gameState.clubs}
              />
            </div>
          )}

          {resolvedTab === "events" && (
            <EventsTab
              pendingEvents={pendingEvents}
              employees={finances.employees}
              currentWeek={gameState.currentWeek}
              currentSeason={gameState.currentSeason}
            />
          )}

          {resolvedTab === "satellites" && (
            <OfficesTab
              mainOffice={finances.office}
              satelliteOffices={satelliteOffices}
              employees={finances.employees}
              countries={countries}
              balance={finances.balance}
              presenceByOfficeId={satellitePresence}
              homeCountry={getScoutHomeCountry(scout)}
              scout={scout}
              currentWeek={gameState.currentWeek}
              currentSeason={gameState.currentSeason}
            />
          )}

          {resolvedTab === "legacy" && (
            <LegacyTab
              state={gameState}
              finances={finances}
            />
          )}
        </div>
        </div>
      </div>
    </GameLayout>
  );
}
