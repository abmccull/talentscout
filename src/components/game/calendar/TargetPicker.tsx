"use client";

import { useState, useRef, useEffect } from "react";
import type { TargetOption } from "@/engine/core/types";
import { Search, User, Users, Star, Eye, X, ChevronRight } from "lucide-react";
import { useDialogFocusTrap } from "@/lib/a11y/useDialogFocusTrap";

interface TargetPickerProps {
  targets: TargetOption[];
  /** "player" for player-targeted, "contact" for network meetings, "option" for generic choices */
  mode: "player" | "contact" | "option";
  onSelect: (targetId: string) => void;
  onClose: () => void;
  /** Render inline (relative positioning) for use in modals instead of absolute overlay */
  inline?: boolean;
}

export function TargetPicker({ targets, mode, onSelect, onClose, inline }: TargetPickerProps) {
  const [search, setSearch] = useState("");
  const overlayRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useDialogFocusTrap(overlayRef, true, {
    onClose,
    initialFocusRef: inputRef,
  });

  // Close on click outside
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (overlayRef.current && !overlayRef.current.contains(e.target as Node)) {
        onClose();
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [onClose]);

  const filtered = targets.filter((t) =>
    t.name.toLowerCase().includes(search.toLowerCase()),
  );

  const placeholder =
    mode === "player" ? "Search players..." :
    mode === "contact" ? "Search contacts..." :
    "Search options...";
  const dialogLabel =
    mode === "player" ? "Select a player" :
    mode === "contact" ? "Select a contact" :
    "Select an option";

  return (
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-label={dialogLabel}
      className={`${inline ? "relative" : "absolute left-0 right-0 top-full mt-1"} z-50 rounded-lg border border-[#27272a] bg-[#0a0a0a] shadow-xl shadow-black/50`}
    >
      {/* Search bar */}
      <div className="flex items-center gap-2 border-b border-[#27272a] px-3 py-2">
        <Search size={12} className="text-quiet shrink-0" />
        <input
          ref={inputRef}
          type="text"
          aria-label={placeholder.replace("...", "")}
          placeholder={placeholder}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full bg-transparent text-xs text-zinc-300 placeholder-zinc-600 outline-none"
        />
        <button
          onClick={onClose}
          aria-label={`Close ${dialogLabel.toLowerCase()}`}
          className="shrink-0 rounded p-0.5 text-quiet hover:bg-[#27272a] hover:text-zinc-300"
        >
          <X size={12} />
        </button>
      </div>

      {/* Target list */}
      <div className="max-h-48 overflow-y-auto">
        {filtered.length === 0 && (
          <div className="px-3 py-3 text-center text-meta text-quiet">
            No matches found
          </div>
        )}
        {filtered.map((target) => (
          <button
            key={target.id}
            onClick={() => onSelect(target.id)}
            className="flex w-full items-center gap-2 px-3 py-2 text-left transition hover:bg-[#1a1a1a]"
          >
            {mode === "player" ? (
              <PlayerRow target={target} />
            ) : mode === "contact" ? (
              <ContactRow target={target} />
            ) : (
              <OptionRow target={target} />
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

function PlayerRow({ target }: { target: TargetOption }) {
  return (
    <>
      <User size={12} className="shrink-0 text-quiet" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-meta font-medium text-zinc-200">
            {target.name}
          </span>
          {target.position && (
            <span className="shrink-0 rounded bg-[#27272a] px-1 py-px text-eyebrow font-medium text-zinc-400">
              {target.position}
            </span>
          )}
          {target.age != null && (
            <span className="shrink-0 text-eyebrow text-quiet">
              {target.age}y
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 mt-0.5">
          {target.caStars != null && (
            <span className="inline-flex items-center gap-0.5 text-eyebrow text-zinc-400">
              <Star size={8} className="text-amber-400" />
              {target.caStars.toFixed(1)}
            </span>
          )}
          {target.paStars && (
            <span className="inline-flex items-center gap-0.5 text-eyebrow text-zinc-400">
              PA {target.paStars[0].toFixed(1)}-{target.paStars[1].toFixed(1)}
            </span>
          )}
          {target.observations != null && (
            <span className="inline-flex items-center gap-0.5 text-eyebrow text-quiet">
              <Eye size={8} />
              {target.observations}
            </span>
          )}
        </div>
        {target.description && (
          <p className="mt-1 text-eyebrow text-emerald-300/80">
            {target.description}
          </p>
        )}
      </div>
    </>
  );
}

const CONTACT_TYPE_LABELS: Record<string, string> = {
  agent: "Agent",
  youthAgent: "Youth Agent",
  scout: "Scout",
  localScout: "Local Scout",
  clubStaff: "Club Staff",
  journalist: "Journalist",
  academyCoach: "Academy Coach",
  schoolCoach: "School Coach",
  sportingDirector: "Sporting Director",
  academyDirector: "Academy Director",
  grassrootsOrganizer: "Grassroots Organizer",
};

function formatContactType(raw: string): string {
  if (CONTACT_TYPE_LABELS[raw]) return CONTACT_TYPE_LABELS[raw];
  const spaced = raw.replace(/([A-Z])/g, " $1").replace(/[_-]+/g, " ").trim();
  return spaced.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function ContactRow({ target }: { target: TargetOption }) {
  return (
    <>
      <Users size={12} className="shrink-0 text-quiet" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-meta font-medium text-zinc-200">
            {target.name}
          </span>
          {target.contactType && (
            <span className="shrink-0 rounded bg-[#27272a] px-1.5 py-px text-eyebrow font-medium text-zinc-300">
              {formatContactType(target.contactType)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 mt-0.5">
          {target.organization && (
            <span className="text-eyebrow text-quiet truncate">
              {target.organization}
            </span>
          )}
          {target.relationship != null && (
            <span className="shrink-0 text-eyebrow text-quiet">
              Trust {target.relationship}
            </span>
          )}
        </div>
      </div>
    </>
  );
}

function OptionRow({ target }: { target: TargetOption }) {
  return (
    <>
      <ChevronRight size={12} className="shrink-0 text-quiet" />
      <div className="min-w-0 flex-1">
        <span className="truncate text-meta font-medium text-zinc-200">
          {target.name}
        </span>
        {target.description && (
          <p className="text-eyebrow text-quiet mt-0.5">
            {target.description}
          </p>
        )}
      </div>
    </>
  );
}
