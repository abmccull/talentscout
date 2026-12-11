"use client";
import type { ReactNode } from "react";
import { Check, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { YouthPortrait } from "@/components/game/YouthPortrait";
import type { YouthActiveCaseModel } from "./youthDeskModel";

interface YouthActiveCaseBoardProps {
  model: YouthActiveCaseModel;
  eyebrow: string;
  ctaLabel: string;
  scheduledSlots: number;
  onPrimaryAction: () => void;
  onSecondaryAction?: () => void;
  secondaryLabel?: string;
  asideContent?: ReactNode;
}

export function YouthActiveCaseBoard({
  model,
  eyebrow,
  ctaLabel,
  scheduledSlots,
  onPrimaryAction,
  onSecondaryAction,
  secondaryLabel,
  asideContent,
}: YouthActiveCaseBoardProps) {
  const facts = [
    { label: "Evidence", value: model.evidenceLine },
    { label: "Context", value: model.networkLine },
    { label: "Recommendation", value: model.recommendationLine },
  ];

  return (
    <article
      data-testid="desk-primary-decision"
      className="atelier-card-active grid min-w-0 gap-5 p-5 sm:p-6 xl:grid-cols-[minmax(0,1fr)_18rem]"
    >
      <div className="min-w-0">
        <div className="flex items-center gap-3.5 sm:gap-4">
          {model.playerId && (
            <YouthPortrait
              playerId={model.playerId}
              age={model.subjectAge}
              size={64}
              alt={model.subjectName ?? "Active case"}
              className="shrink-0"
            />
          )}
          <div className="min-w-0 flex-1">
            <p className="dossier-eyebrow">{eyebrow}</p>
            <h2 className="mt-0.5 text-xl font-extrabold leading-tight tracking-tight text-white sm:text-2xl">
              {model.subjectName
                ? `${model.subjectName}${model.subjectAge ? ` · ${model.subjectAge}` : ""}`
                : model.title}
            </h2>
            {model.subjectName && (
              <p className="mt-0.5 text-xs font-semibold text-[#f0d39a]">{model.title}</p>
            )}
          </div>
        </div>

        {/* Status Pills */}
        <div className="mt-3.5 flex flex-wrap gap-2">
          <span className="atelier-pill-active inline-flex items-center gap-1 px-3 py-1 text-xs font-bold">
            <Check size={12} strokeWidth={3} aria-hidden="true" />
            {model.stageLabel}
          </span>
          <span className="atelier-pill inline-flex items-center px-3 py-1 text-xs font-semibold tabular-nums">
            {scheduledSlots}/7 Days Booked
          </span>
        </div>

        <p className="mt-3.5 max-w-2xl text-sm leading-relaxed text-[#d7e2d9]">
          {model.summary}
        </p>

        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <Button
            size="lg"
            onClick={onPrimaryAction}
            className="w-full justify-center gap-2 uppercase tracking-[0.05em] sm:w-auto sm:min-w-[220px]"
          >
            <span>{ctaLabel}</span>
            <ChevronRight size={18} aria-hidden="true" />
          </Button>
          {onSecondaryAction && secondaryLabel && (
            <Button variant="outline" size="default" onClick={onSecondaryAction}>
              {secondaryLabel}
            </Button>
          )}
        </div>

        <details className="mt-4 border-t border-[var(--border)] pt-2">
          <summary className="min-h-10 cursor-pointer py-2 text-xs font-bold uppercase tracking-[0.12em] text-[var(--primary)]">
            Review case signals
          </summary>
          <dl className="grid gap-3 pb-2 pt-2 sm:grid-cols-3">
            {facts.map((fact) => (
              <div key={fact.label} className="rounded-xl border border-[var(--border)] bg-black/20 p-3">
                <dt className="dossier-eyebrow">{fact.label}</dt>
                <dd className="mt-1.5 text-xs leading-5 text-[#c8d5cb]">{fact.value}</dd>
              </div>
            ))}
          </dl>
        </details>
      </div>

      <aside className="min-w-0 border-t border-[var(--border)] pt-4 xl:border-l xl:border-t-0 xl:pl-5 xl:pt-0">
        <details data-testid="case-progression-disclosure">
          <summary className="cursor-pointer py-1.5 text-xs font-bold uppercase tracking-[0.12em] text-[#dce7de]">
            Case Steps · {model.stageLabel}
          </summary>
          <p className="mt-2 text-xs leading-5 text-[var(--muted-foreground)]">{model.briefLine}</p>
          <ol className="mt-3 space-y-2" aria-label="Case progression">
            {model.stageSteps.map((step, index) => (
              <li
                key={step.label}
                className={`flex items-center gap-2.5 text-xs ${step.active ? "font-bold text-[var(--primary)]" : "text-[var(--muted-foreground)]"}`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${
                    step.complete
                      ? "bg-[var(--primary)] text-[var(--primary-foreground)]"
                      : step.active
                        ? "border border-[var(--primary)] text-[var(--primary)]"
                        : "border border-white/15"
                  }`}
                >
                  {step.complete ? <Check size={11} strokeWidth={3} /> : index + 1}
                </span>
                <span>
                  {step.label}
                  {step.active ? " · Now" : ""}
                </span>
              </li>
            ))}
          </ol>
        </details>
        {asideContent && <div className="mt-3">{asideContent}</div>}
      </aside>
    </article>
  );
}
