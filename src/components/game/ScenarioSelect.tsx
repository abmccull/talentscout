"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useGameStore } from "@/stores/gameStore";
import { SCENARIOS, type ScenarioDef } from "@/engine/scenarios";
import { getScenarioUnlockDescriptions, readLegacyProfile } from "@/engine/career";
import { ArrowLeft, Clock, Target, ChevronRight, CheckCircle2, Circle, Lock } from "lucide-react";
import { ScreenBackground } from "@/components/ui/screen-background";
import { useDialogFocusTrap } from "@/lib/a11y/useDialogFocusTrap";
import { scenarioDeadlineLabel } from "./ScenarioProgressPanel";

// =============================================================================
// CONSTANTS
// =============================================================================

type CategoryTab = "all" | "starter" | "advanced";

const CATEGORY_TABS: { id: CategoryTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "starter", label: "Starter" },
  { id: "advanced", label: "Advanced" },
];

const DIFFICULTY_STYLES: Record<ScenarioDef["difficulty"], string> = {
  easy: "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30",
  medium: "bg-yellow-500/20 text-yellow-400 border border-yellow-500/30",
  hard: "bg-orange-500/20 text-orange-400 border border-orange-500/30",
  expert: "bg-red-500/20 text-red-400 border border-red-500/30",
};

const DIFFICULTY_LABELS: Record<ScenarioDef["difficulty"], string> = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
  expert: "Expert",
};

// =============================================================================
// SUB-COMPONENTS
// =============================================================================

function DifficultyBadge({ difficulty }: { difficulty: ScenarioDef["difficulty"] }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${DIFFICULTY_STYLES[difficulty]}`}
    >
      {DIFFICULTY_LABELS[difficulty]}
    </span>
  );
}

function ObjectiveList({ scenario }: { scenario: ScenarioDef }) {
  const required = scenario.objectives.filter((o) => o.required);
  const bonus = scenario.objectives.filter((o) => !o.required);

  return (
    <div className="mt-3 space-y-1.5">
      {required.map((obj) => (
        <div key={obj.id} className="flex items-start gap-2 text-sm text-zinc-300">
          <CheckCircle2
            size={13}
            className="mt-0.5 shrink-0 text-emerald-400"
            aria-hidden="true"
          />
          <span>{obj.description}</span>
        </div>
      ))}
      {bonus.map((obj) => (
        <div key={obj.id} className="flex items-start gap-2 text-sm text-zinc-400">
          <Circle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span className="italic">{obj.description} (bonus)</span>
        </div>
      ))}
    </div>
  );
}

function ScenarioCard({
  scenario,
  isUnlocked,
  unlockRequirement,
  onSelect,
}: {
  scenario: ScenarioDef;
  isUnlocked: boolean;
  unlockRequirement?: string;
  onSelect: (s: ScenarioDef) => void;
}) {
  return (
    <div
      className={`group flex flex-col rounded-xl border p-5 transition ${
        isUnlocked
          ? "border-[#27272a] bg-[#141414] hover:border-emerald-500/50 hover:bg-[#161a16]"
          : "border-[#2f2a1c] bg-[#14110a]"
      }`}
    >
      {/* Header */}
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-base font-semibold text-white">{scenario.name}</h3>
        <div className="flex items-center gap-2">
          {!isUnlocked && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-semibold text-amber-300">
              <Lock size={11} aria-hidden="true" />
              Locked
            </span>
          )}
          <DifficultyBadge difficulty={scenario.difficulty} />
        </div>
      </div>

      {/* Meta */}
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-zinc-300">
        <span className="flex items-center gap-1">
          <Clock size={14} className="shrink-0" aria-hidden="true" />
          {scenarioDeadlineLabel(scenario)}
        </span>
        <span className="flex items-center gap-1">
          <Target size={14} className="shrink-0" aria-hidden="true" />
          {scenario.objectives.filter((o) => o.required).length} required goal
          {scenario.objectives.filter((o) => o.required).length !== 1 ? "s" : ""}
        </span>
      </div>

      {/* Description */}
      <p className="mb-1 text-sm leading-relaxed text-zinc-400">
        {scenario.description}
      </p>

      {/* Objectives */}
      <ObjectiveList scenario={scenario} />

      {/* CTA */}
      {isUnlocked ? (
        <button
          onClick={() => onSelect(scenario)}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500 active:scale-[0.98]"
        >
          Start Scenario
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      ) : (
        <div className="mt-4 rounded-lg border border-amber-500/20 bg-black/20 px-4 py-3 text-sm text-amber-100/90">
          <p className="font-medium text-amber-200">Unlock requirement</p>
          <p className="mt-1 text-xs leading-relaxed text-amber-100/70">
            {unlockRequirement ?? "Complete more careers to unlock this challenge."}
          </p>
        </div>
      )}
    </div>
  );
}

// =============================================================================
// MAIN COMPONENT
// =============================================================================

export function ScenarioSelect() {
  const setScreen = useGameStore((s) => s.setScreen);
  const setSelectedScenario = useGameStore((s) => s.setSelectedScenario);
  const [activeTab, setActiveTab] = useState<CategoryTab>("all");
  const [selectedScenario, setLocalSelectedScenario] = useState<ScenarioDef | null>(
    null,
  );
  const legacyProfile = useMemo(() => readLegacyProfile(), []);
  const unlockedAdvancedIds = useMemo(
    () => new Set(legacyProfile?.unlockedScenarios ?? []),
    [legacyProfile],
  );
  const unlockDescriptions = useMemo(() => getScenarioUnlockDescriptions(), []);
  const tabs = useMemo(
    () =>
      CATEGORY_TABS.filter(
        (tab) =>
          tab.id === "all" ||
          SCENARIOS.some((scenario) => scenario.category === tab.id),
      ),
    [],
  );

  const filtered = useMemo(
    () =>
      activeTab === "all"
        ? SCENARIOS
        : SCENARIOS.filter((scenario) => scenario.category === activeTab),
    [activeTab],
  );

  const handleSelect = (scenario: ScenarioDef) => {
    setLocalSelectedScenario(scenario);
  };
  const closeConfirmation = useCallback(() => setLocalSelectedScenario(null), []);

  const handleConfirm = () => {
    if (selectedScenario === null) return;
    // Store the scenario ID in the game store so startNewGame can apply it.
    setSelectedScenario(selectedScenario.id);
    setScreen("newGame");
  };

  return (
    <div className="relative min-h-screen bg-gradient-to-b from-[#0a0a0a] to-[#0c140c] px-4 py-8">
      <ScreenBackground src="/images/backgrounds/menu-bg-2.png" opacity={0.78} />
      {/* Confirm overlay */}
      {selectedScenario !== null && (
        <ConfirmOverlay
          scenario={selectedScenario}
          onConfirm={handleConfirm}
          onCancel={closeConfirmation}
        />
      )}

      <div className="relative z-10 mx-auto max-w-5xl">
        {/* Back */}
        <button
          onClick={() => setScreen("mainMenu")}
          className="mb-6 flex items-center gap-2 text-sm text-zinc-500 transition hover:text-zinc-300"
        >
          <ArrowLeft size={15} aria-hidden="true" />
          Back to Menu
        </button>

        {/* Title */}
        <div className="mb-8 text-center">
          <h1 className="mb-2 text-4xl font-bold tracking-tight text-white">
            Scenario<span className="text-emerald-500"> Select</span>
          </h1>
          <p className="text-sm text-zinc-500">
            Choose a challenge with predefined objectives and a unique starting context.
          </p>
        </div>

        {/* Category tabs */}
        <div className="mb-6 flex justify-center gap-2">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${
                activeTab === tab.id
                  ? "bg-emerald-600 text-white"
                  : "bg-[#1a1a1a] text-zinc-400 hover:bg-[#222] hover:text-zinc-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Scenario grid */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((scenario) => (
            <ScenarioCard
              key={scenario.id}
              scenario={scenario}
              isUnlocked={
                scenario.category === "starter" ||
                unlockedAdvancedIds.has(scenario.id)
              }
              unlockRequirement={
                scenario.category === "advanced"
                  ? unlockDescriptions[scenario.id]
                  : undefined
              }
              onSelect={handleSelect}
            />
          ))}
        </div>

        {filtered.length === 0 && (
          <p className="py-12 text-center text-sm text-zinc-600">
            No launchable scenarios are available in this category.
          </p>
        )}
      </div>
    </div>
  );
}

// =============================================================================
// CONFIRM OVERLAY
// =============================================================================

function ConfirmOverlay({
  scenario,
  onConfirm,
  onCancel,
}: {
  scenario: ScenarioDef;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useDialogFocusTrap(dialogRef, true, { onClose: onCancel, initialFocusRef: cancelRef });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="scenario-confirmation-title"
        aria-describedby="scenario-confirmation-deadline scenario-confirmation-brief"
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#2a2a2a] bg-[#111] p-4 shadow-2xl sm:p-6"
      >
        <h2 id="scenario-confirmation-title" className="mb-1 text-xl font-bold text-white">{scenario.name}</h2>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <DifficultyBadge difficulty={scenario.difficulty} />
          <span id="scenario-confirmation-deadline" className="text-sm text-zinc-300">{scenarioDeadlineLabel(scenario)}</span>
        </div>

        <p id="scenario-confirmation-brief" className="mb-4 text-sm leading-relaxed text-zinc-400">
          {scenario.description}
        </p>

        <div className="mb-6 rounded-lg border border-[#222] bg-[#0d0d0d] p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Starting Conditions
          </p>
          <div className="grid grid-cols-2 gap-1 text-xs text-zinc-400">
            <span>Tier:</span>
            <span className="text-zinc-200">{scenario.setup.startingTier}</span>
            <span>Reputation:</span>
            <span className="text-zinc-200">{scenario.setup.startingReputation}</span>
            <span>Starting Week:</span>
            <span className="text-zinc-200">{scenario.setup.startingWeek}</span>
            <span>Country:</span>
            <span className="text-zinc-200 capitalize">{scenario.setup.startingCountry}</span>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="min-h-11 min-w-28 flex-1 rounded-lg border border-[#333] px-2 py-2.5 text-sm font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-11 min-w-28 flex-1 rounded-lg bg-emerald-600 px-2 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            Start Scenario
          </button>
        </div>
      </div>
    </div>
  );
}
