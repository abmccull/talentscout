"use client";

import { useState } from "react";
import Image from "next/image";
import {
  Binoculars,
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  Dices,
  Eye,
  Handshake,
  Pencil,
} from "lucide-react";
import { TacticalAmbientBackdrop } from "@/components/game/TacticalAmbientBackdrop";
import {
  RANDOM_SCOUT_NAMES,
  YOUTH_INSTINCT_PRESETS,
  splitFullName,
  type YouthInstinctId,
} from "./scoutCardPresets";

const INSTINCT_ICONS: Record<YouthInstinctId, React.ElementType> = {
  potential: Eye,
  technical: Binoculars,
  character: Handshake,
  balanced: BarChart3,
};

const QUICK_NATIONALITIES = [
  "English",
  "Spanish",
  "German",
  "French",
  "Brazilian",
  "Argentine",
  "Italian",
  "Dutch",
  "Portuguese",
  "American",
  "Japanese",
  "Nigerian",
];

export interface ScoutCardValues {
  firstName: string;
  lastName: string;
  avatarId: number;
  age: number;
  nationality: string;
  presetId: YouthInstinctId;
}

interface ScoutCardFormProps {
  eyebrow: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  isSubmitting?: boolean;
  initialValues?: Partial<ScoutCardValues>;
  onBack?: () => void;
  onSubmit: (values: ScoutCardValues) => void;
  extraSlot?: React.ReactNode;
}

/**
 * 1-screen above-the-fold "Sign Your Scout Card" surface matching the
 * Floodlit Tactical Atelier layout: glowing circular portrait + customize sheet,
 * pre-filled editable Scout Name + dice randomizer, 2x2 glowing instinct grid,
 * and always-enabled mint-to-champagne CTA.
 */
export function ScoutCardSurface({
  eyebrow,
  title,
  subtitle,
  ctaLabel,
  isSubmitting = false,
  initialValues,
  onBack,
  onSubmit,
  extraSlot,
}: ScoutCardFormProps) {
  const initialFirst = initialValues?.firstName?.trim() || "Sam";
  const initialLast = initialValues?.lastName?.trim() || "Mercer";
  const [fullName, setFullName] = useState(`${initialFirst} ${initialLast}`.trim());
  const [avatarId, setAvatarId] = useState(initialValues?.avatarId ?? 1);
  const [age, setAge] = useState(initialValues?.age ?? 28);
  const [nationality, setNationality] = useState(initialValues?.nationality ?? "English");
  const [presetId, setPresetId] = useState<YouthInstinctId>(initialValues?.presetId ?? "potential");
  const [nameIndex, setNameIndex] = useState(0);
  const [showCustomize, setShowCustomize] = useState(false);

  const handleRandomizeName = () => {
    const nextIdx = (nameIndex + 1) % RANDOM_SCOUT_NAMES.length;
    setNameIndex(nextIdx);
    const [first, last] = RANDOM_SCOUT_NAMES[nextIdx]!;
    setFullName(`${first} ${last}`);
    void import("@/lib/mobile/haptics")
      .then(({ triggerHaptic }) => triggerHaptic("selection"))
      .catch(() => {});
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;
    const { firstName, lastName } = splitFullName(fullName);
    void import("@/lib/mobile/haptics")
      .then(({ triggerHaptic }) => triggerHaptic("medium"))
      .catch(() => {});
    onSubmit({
      firstName,
      lastName,
      avatarId,
      age,
      nationality,
      presetId,
    });
  };

  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-hidden bg-[var(--background)] text-[var(--foreground)]">
      <TacticalAmbientBackdrop />

      <form
        onSubmit={handleSubmit}
        className="relative z-10 mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-between px-4 pb-[calc(1.25rem+var(--safe-bottom,env(safe-area-inset-bottom)))] pt-[calc(0.75rem+var(--safe-top,env(safe-area-inset-top)))] sm:px-6"
      >
        {/* Top bar */}
        <div className="flex items-center justify-between">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              aria-label="Go back"
              className="atelier-glass-icon flex h-11 w-11 items-center justify-center transition"
            >
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
          ) : (
            <div className="h-11 w-11" />
          )}
          <div className="h-11 w-11" />
        </div>

        {/* Main centered content */}
        <div className="my-auto py-3">
          <div className="mb-5 text-center">
            <p className="dossier-eyebrow">{eyebrow}</p>
            <h1 className="mt-1.5 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
              {title}
            </h1>
            <p className="mt-1.5 text-sm text-[var(--muted-foreground)]">
              {subtitle}
            </p>
          </div>

          {/* Identity Card */}
          <div className="atelier-card p-4">
            <div className="flex items-center gap-3.5">
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setShowCustomize((prev) => !prev)}
                  aria-expanded={showCustomize}
                  aria-label="Customize scout portrait and details"
                  className="group relative block rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
                >
                  <Image
                    src={`/images/avatars/scout-${avatarId}.png`}
                    alt="Selected scout portrait"
                    width={72}
                    height={72}
                    unoptimized
                    className="h-[68px] w-[68px] rounded-full object-cover object-top ring-2 ring-[var(--primary)]/80 shadow-[0_0_20px_rgba(184,220,159,0.28)]"
                    draggable={false}
                  />
                  <span className="absolute -bottom-1.5 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--border-strong)] bg-[#142018]/95 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.12em] text-[#dce7de] shadow">
                    <Pencil size={9} aria-hidden="true" />
                    Customize
                  </span>
                </button>
              </div>

              <div className="min-w-0 flex-1">
                <label
                  htmlFor="scout-card-name"
                  className="block text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--accent)]"
                >
                  Scout Name
                </label>
                <div className="mt-1 flex items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[#0f1712]/80 px-3 py-1.5 focus-within:border-[var(--primary)] focus-within:ring-1 focus-within:ring-[var(--primary)]/50">
                  <input
                    id="scout-card-name"
                    type="text"
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    placeholder="Sam Mercer"
                    autoComplete="name"
                    className="min-h-9 min-w-0 flex-1 bg-transparent text-base font-bold text-white placeholder:text-zinc-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleRandomizeName}
                    aria-label="Randomize scout name"
                    title="Randomize name"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#b9c7bc] transition hover:bg-white/10 hover:text-[var(--primary)]"
                  >
                    <Dices size={18} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            {showCustomize && (
              <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-3.5">
                <div>
                  <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
                    Portrait
                  </p>
                  <div className="grid grid-cols-6 gap-2">
                    {[1, 2, 3, 4, 5, 6].map((id) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setAvatarId(id)}
                        aria-label={`Choose portrait ${id}`}
                        aria-pressed={avatarId === id}
                        className={`overflow-hidden rounded-full transition-all ${
                          avatarId === id
                            ? "ring-2 ring-[var(--primary)] shadow-[0_0_14px_rgba(184,220,159,0.4)] scale-105"
                            : "opacity-70 ring-1 ring-white/15 hover:opacity-100"
                        }`}
                      >
                        <Image
                          src={`/images/avatars/scout-${id}.png`}
                          alt=""
                          width={48}
                          height={48}
                          unoptimized
                          className="aspect-square w-full object-cover object-top"
                          draggable={false}
                        />
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="scout-card-age" className="mb-1 block text-[11px] font-semibold text-[var(--muted-foreground)]">
                      Age
                    </label>
                    <input
                      id="scout-card-age"
                      type="number"
                      min={22}
                      max={65}
                      value={age}
                      onChange={(e) => setAge(Math.max(22, Math.min(65, parseInt(e.target.value, 10) || 28)))}
                      className="min-h-10 w-full rounded-xl border border-[var(--border)] bg-[#0f1712]/80 px-3 text-sm font-semibold text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="scout-card-nat" className="mb-1 block text-[11px] font-semibold text-[var(--muted-foreground)]">
                      Nationality
                    </label>
                    <select
                      id="scout-card-nat"
                      value={nationality}
                      onChange={(e) => setNationality(e.target.value)}
                      className="min-h-10 w-full rounded-xl border border-[var(--border)] bg-[#0f1712]/80 px-2.5 text-sm font-semibold text-white"
                    >
                      {QUICK_NATIONALITIES.map((nat) => (
                        <option key={nat} value={nat} className="bg-[#111914] text-white">
                          {nat}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 2x2 Instinct Grid */}
          <fieldset className="mt-5">
            <legend className="mb-2.5 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.15em] text-[#b4c2b7]">
              <span>Choose Your Scouting Instinct</span>
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" aria-hidden="true" />
            </legend>
            <div className="grid grid-cols-2 gap-3">
              {YOUTH_INSTINCT_PRESETS.map((preset) => {
                const Icon = INSTINCT_ICONS[preset.id];
                const isSelected = presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setPresetId(preset.id);
                      void import("@/lib/mobile/haptics")
                        .then(({ triggerHaptic }) => triggerHaptic("selection"))
                        .catch(() => {});
                    }}
                    className={`relative flex min-h-[114px] flex-col justify-between rounded-2xl border p-3.5 text-left transition-all duration-150 active:scale-[0.98] ${
                      isSelected
                        ? "atelier-card-active"
                        : "border-[var(--border)] bg-[rgba(18,27,21,0.82)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
                          isSelected
                            ? "border-[var(--primary)]/50 bg-[var(--primary)]/18 text-[var(--primary)]"
                            : "border-white/10 bg-white/[0.04] text-[#9eb0a2]"
                        }`}
                      >
                        <Icon size={18} aria-hidden="true" />
                      </span>
                      {isSelected && (
                        <span
                          aria-hidden="true"
                          className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] shadow-[0_0_12px_rgba(184,220,159,0.45)]"
                        >
                          <Check size={13} strokeWidth={3} />
                        </span>
                      )}
                    </div>
                    <div className="mt-3">
                      <p className="text-[0.9375rem] font-bold leading-tight text-white">
                        {preset.cardTitle}
                      </p>
                      <p className="mt-1 text-xs leading-snug text-[var(--muted-foreground)]">
                        {preset.shortEdge}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {extraSlot && <div className="mt-4">{extraSlot}</div>}
        </div>

        {/* Always-enabled thumb-zone primary CTA */}
        <div className="pt-3">
          <button
            type="submit"
            disabled={isSubmitting}
            className="atelier-cta flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl px-6 text-sm font-extrabold uppercase tracking-[0.06em] text-[var(--primary-foreground)] transition disabled:opacity-55"
          >
            <span>{isSubmitting ? "Preparing Career…" : ctaLabel}</span>
            {!isSubmitting && <ChevronRight size={18} aria-hidden="true" />}
          </button>
        </div>
      </form>
    </div>
  );
}
