"use client";

import { formatStanding } from "@/engine/career/standingDisplay";

import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScoutAvatar } from "@/components/game/ScoutAvatar";
import type { CareerWorkspaceViewModel } from "./careerWorkspaceModel";
import type { CareerFingerprintProjection } from "@/engine/career/fingerprint";

interface CareerCommandBridgeProps {
  avatarId: number;
  scoutName: string;
  specializationLevel: number;
  reputation: number;
  careerTier: number;
  viewModel: CareerWorkspaceViewModel;
  fingerprint?: CareerFingerprintProjection;
  onPlanWeek: () => void;
  onOpenPortfolio: () => void;
  opportunityActionLabel?: string;
  onOpportunityAction?: () => void;
  currentThread?: ReactNode;
  employmentContext?: ReactNode;
}

function signalColor(tone: string): string {
  if (tone === "red") return "text-red-200";
  if (tone === "amber") return "text-amber-200";
  return "text-zinc-200";
}

export function CareerCommandBridge({
  avatarId, scoutName, specializationLevel, reputation, careerTier, viewModel,
  fingerprint, onPlanWeek, onOpenPortfolio, opportunityActionLabel, onOpportunityAction, currentThread, employmentContext,
}: CareerCommandBridgeProps) {
  const [pressureHighlight, opportunityHighlight, callbackHighlight] = viewModel.highlights;

  return (
    <section
      className="atelier-card-active mb-5 p-5 sm:p-6"
      data-testid="career-command-bridge"
      aria-labelledby="career-command-bridge-title"
    >
      <header className="flex flex-row items-center gap-4">
        <ScoutAvatar avatarId={avatarId} size={64} />
        <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <p className="dossier-eyebrow">
            {viewModel.pathLabel.replace(/command bridge/i, "career")} · {viewModel.seasonLabel}
          </p>
          <h1 id="career-command-bridge-title" className="mt-0.5 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            {scoutName}
          </h1>
          <p className="mt-0.5 text-sm font-semibold text-[#f0d39a]">
            <span data-testid="career-role-title">{viewModel.roleTitle}</span> · {viewModel.roleBase}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className="atelier-pill px-2.5 py-0.5 text-[11px] font-bold text-white tabular-nums">
              Tier {careerTier}
            </span>
            <span className="atelier-pill px-2.5 py-0.5 text-[11px] font-bold text-[var(--primary)] tabular-nums">
              {formatStanding(reputation)} Standing
            </span>
            <span className="atelier-pill px-2.5 py-0.5 text-[11px] font-semibold tabular-nums">
              Mastery {specializationLevel}/20
            </span>
          </div>
        </div>
      </header>
      {employmentContext}

      {/* Frosted KPI Signal Grid */}
      <dl className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        {viewModel.signals.map((signal) => (
          <div key={signal.label} className="rounded-xl border border-[var(--border)] bg-black/25 px-3.5 py-3">
            <dt className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
              {signal.label}
            </dt>
            <dd className={`mt-1 text-sm font-bold ${signalColor(signal.tone)}`}>
              {signal.value}
            </dd>
          </div>
        ))}
      </dl>

      <section className="mt-5 border-t border-[var(--border)] pt-4" aria-labelledby="career-current-pressure">
        <p className="dossier-eyebrow">Current Focus</p>
        <h2 id="career-current-pressure" className="mt-1 text-xl font-extrabold tracking-tight text-white">
          {pressureHighlight.title}
        </h2>
        <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-[#cfdcd2]">{pressureHighlight.body}</p>
        {pressureHighlight.meta && (
          <p className="mt-1 max-w-3xl text-xs leading-5 text-[var(--muted-foreground)]">{pressureHighlight.meta}</p>
        )}
        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          <Button size="lg" onClick={onPlanWeek} className="w-full justify-center uppercase tracking-[0.05em] sm:w-auto">
            Plan Next Week <ArrowRight size={16} aria-hidden="true" />
          </Button>
          <Button variant="outline" size="lg" onClick={onOpenPortfolio} className="w-full justify-center sm:w-auto">
            Player Portfolio
          </Button>
        </div>
      </section>

      <div className="mt-4 border-t border-[var(--border)] pt-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="dossier-eyebrow">{opportunityHighlight.label}</p>
            <h2 className="mt-1 text-base font-bold text-white">{opportunityHighlight.title}</h2>
          </div>
          {opportunityActionLabel && onOpportunityAction && (
            <Button type="button" variant="outline" size="sm" onClick={onOpportunityAction}>
              {opportunityActionLabel} <ArrowRight size={14} aria-hidden="true" />
            </Button>
          )}
        </div>
        <details className="mt-1">
          <summary className="min-h-10 cursor-pointer py-1.5 text-xs font-semibold text-[var(--primary)]">
            What this opportunity involves
          </summary>
          <p className="max-w-3xl text-xs leading-6 text-[#cfdcd2]">{opportunityHighlight.body}</p>
          <p className="mt-1.5 text-xs leading-5 text-[var(--muted-foreground)]">{opportunityHighlight.meta}</p>
        </details>
      </div>

      <details className="mt-3 border-t border-[var(--border)] pt-3">
        <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-zinc-300">Current career thread and people</summary>
        <div className="mt-3 space-y-5">
          {currentThread}
          <section aria-labelledby="career-recurring-cast">
            <h2 id="career-recurring-cast" className="font-editorial text-xl text-white">People shaping your career</h2>
            <dl className="mt-3 divide-y divide-[var(--border)]">
              {viewModel.recurringCast.map((item) => (
                <div key={item.id} className="py-3">
                  <dt className="text-xs text-zinc-400">{item.label}</dt>
                  <dd className="mt-1 text-sm font-semibold text-zinc-200">{item.title}</dd>
                  <dd className="mt-1 text-sm leading-6 text-zinc-400">{item.detail}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </details>

      <details className="mt-3 border-t border-[var(--border)] pt-3">
        <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-zinc-300">Your record · {viewModel.timelinePreview.length} remembered {viewModel.timelinePreview.length === 1 ? "moment" : "moments"}</summary>
        <p className="mt-3 text-base font-semibold text-white">{callbackHighlight.title}</p>
        <p className="mt-1 text-sm leading-6 text-zinc-300">{callbackHighlight.body}</p>
        <p className="mt-1 text-xs leading-5 text-zinc-400">{callbackHighlight.meta}</p>
        {viewModel.timelinePreview.length > 0 && (
          <ol className="mt-4 divide-y divide-[var(--border)]">
            {viewModel.timelinePreview.map((entry) => (
              <li key={entry.id} className="py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-xs text-zinc-400">{entry.label}</p>
                  <span className="text-xs text-zinc-400">{entry.when}</span>
                </div>
                <h3 className="mt-1 text-sm font-semibold text-zinc-200">{entry.title}</h3>
                <p className="mt-1 text-sm leading-6 text-zinc-400">{entry.description}</p>
              </li>
            ))}
          </ol>
        )}
      </details>

      <details className="mt-3 border-t border-[var(--border)] pt-3">
        <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-zinc-300">Career identity and role context</summary>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-zinc-300">{viewModel.framing}</p>
        <dl className="mt-3 divide-y divide-[var(--border)]">
          {viewModel.signals.map((signal) => (
            <div key={signal.label} className="py-3">
              <dt className="text-sm font-medium text-zinc-200">{signal.label}</dt>
              <dd className="mt-1 text-sm leading-6 text-zinc-400">{signal.detail}</dd>
            </div>
          ))}
        </dl>
        {fingerprint && (
          <section className="mt-5" aria-labelledby="career-fingerprint-title">
            <h2 id="career-fingerprint-title" className="font-editorial text-xl text-white">{fingerprint.title}</h2>
            <p className="mt-2 text-sm leading-6 text-zinc-300">{fingerprint.summary}</p>
            <dl className="mt-3 divide-y divide-[var(--border)]">
              {fingerprint.labels.map((label) => (
                <div key={label.id} className="py-3">
                  <dt className="text-xs text-zinc-400">{label.label}</dt>
                  <dd className={`mt-1 text-sm font-medium ${signalColor(label.tone)}`}>{label.value}</dd>
                  <dd className="mt-1 text-sm leading-6 text-zinc-400">{label.detail}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </details>
    </section>
  );
}
