"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface ChoiceCardProps {
  selected?: boolean;
  pending?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  recommended?: boolean;
  name?: string;
  value?: string;
  type?: "button" | "radio";
  onSelect?: () => void;
  children: ReactNode;
  className?: string;
  "aria-label"?: string;
}

const selectedMark = (
  <span
    aria-hidden="true"
    className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--primary)] bg-[var(--primary)] text-xs font-extrabold text-[var(--primary-foreground)] shadow-[0_0_14px_rgba(184,220,159,0.4)]"
  >
    ✓
  </span>
);

const idleMark = (
  <span
    aria-hidden="true"
    className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--border-strong)] bg-black/20 text-transparent"
  >
    ✓
  </span>
);

export function ChoiceCard({
  selected = false,
  pending = false,
  disabled = false,
  disabledReason,
  recommended = false,
  name,
  value,
  type = "button",
  onSelect,
  children,
  className,
  "aria-label": ariaLabel,
}: ChoiceCardProps) {
  const locked = disabled || pending;
  const surface = cn(
    "relative flex min-h-14 w-full cursor-pointer flex-col rounded-2xl border px-4 py-3.5 text-left backdrop-blur-md transition-all duration-150 active:scale-[0.99]",
    selected
      ? "border-[var(--border-active)] bg-[linear-gradient(155deg,rgba(36,61,44,0.82)_0%,rgba(19,30,23,0.92)_100%)] shadow-[0_0_24px_rgba(184,220,159,0.2),inset_0_1px_0_rgba(255,255,255,0.09)]"
      : "border-[var(--border)] bg-[rgba(18,27,21,0.82)] hover:border-[var(--border-strong)] hover:bg-[rgba(25,38,29,0.9)]",
    pending && "cursor-wait",
    disabled && !pending && "cursor-not-allowed opacity-50",
    className,
  );

  const body = (
    <>
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0 flex-1">
          {children}
          {(pending || recommended) && (
            <span className="mt-2 block text-xs font-semibold text-[color:var(--primary)]">
              {pending ? "Working…" : "Recommended"}
            </span>
          )}
        </span>
        {selected ? selectedMark : idleMark}
      </span>
      {disabled && disabledReason && (
        <span className="text-meta mt-2 text-quiet">{disabledReason}</span>
      )}
    </>
  );

  if (type === "radio") {
    return (
      <label className={`${surface} has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-3 has-[:focus-visible]:outline-[color:var(--ring)]`}>
        <input
          type="radio"
          name={name}
          value={value}
          checked={selected}
          disabled={locked}
          onChange={() => onSelect?.()}
          className="sr-only"
          aria-label={ariaLabel}
        />
        {body}
      </label>
    );
  }

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-pressed={selected}
      aria-busy={pending || undefined}
      disabled={locked}
      onClick={onSelect}
      className={surface}
    >
      {body}
    </button>
  );
}
