"use client";

import { useDialogFocusTrap } from "@/lib/a11y/useDialogFocusTrap";
import * as React from "react";
import { X, Plane, MapPin, FileText, Star, Building2, Trophy, Check, BookOpen, Eye, Users, Globe2 } from "lucide-react";
import { getTierColors } from "@/components/game/WorldMap";
import type { CountryReputation, TravelBooking, RegionalKnowledge, HiddenLeague, TravelPosture } from "@/engine/core/types";
import type { RegionalPresenceSnapshot } from "@/engine/world/regionalPresence";
import { TRAVEL_POSTURE_DEFINITIONS } from "@/engine/world/travel";
import { addGameWeeksWithSeasonLength, LEGACY_SEASON_LENGTH_WEEKS } from "@/engine/core/gameDate";
import type { TerritoryIdentity } from "@/engine/world/territoryIdentity";
import type { WorldConditionStakeholderMatrix } from "@/engine/world/worldConditionStakeholders";
import type { ClubRecruitmentEcosystem } from "@/engine/world/clubRecruitmentEcosystem";
import type { CountryCulturePresentation } from "@/components/game/world/countryCulturePresentation";
import { Tooltip } from "@/components/ui/tooltip";
import { LOCAL_LEAGUE_ADMISSION } from "@/engine/world/hiddenLeagueVisits";
import { ACTIVITY_SLOT_COSTS } from "@/engine/core/calendar";
import { WORLD_TERMS } from "@/components/game/worldTerminology";

// =============================================================================
// TYPES
// =============================================================================

export interface CountryPopupProps {
  countryKey: string;
  countryName: string;
  continent: string;
  familiarity: number;
  reputation: CountryReputation | undefined;
  leagueCount: number;
  clubCount: number;
  isHome: boolean;
  isCurrentLocation: boolean;
  activeBooking: TravelBooking | undefined;
  travelCost: number;
  travelSlots: number;
  travelDuration: number;
  scheduleHasCapacity: boolean;
  currentWeek: number;
  currentSeason?: number;
  seasonLength?: number;
  employerTravelBudget?: number;
  scoutBalance: number;
  /** Screen-relative position for the popup (px). */
  position: { x: number; y: number };
  /** Container dimensions for edge clamping. */
  containerRect: { width: number; height: number };
  /** Whether a booking was just confirmed (shows success state). */
  justBooked: boolean;
  bookingActionLabel?: string;
  bookingDetail?: string;
  /** What has actually been generated for this country in this save. */
  contentTier?: "fullWorld" | "talentPool";
  /** Short, player-facing summary of the generated world coverage. */
  worldActivitySummary?: string;
  /** Explicit fixture count avoids implying a simulated calendar where none exists. */
  fixtureCount?: number;
  /** Regional knowledge for this country (F13). */
  regionalKnowledge?: RegionalKnowledge;
  /** Derived operational access and its real downstream effects. */
  regionalPresence?: RegionalPresenceSnapshot;
  /** Hidden leagues discovered in this country (F13). */
  discoveredHiddenLeagues?: HiddenLeague[];
  onScheduleHiddenLeague?: (league: HiddenLeague) => void;
  hiddenLeagueFeedback?: string;
  culture?: CountryCulturePresentation | null;
  territoryIdentity?: TerritoryIdentity | null;
  stakeholderMatrix?: WorldConditionStakeholderMatrix | null;
  clubEcosystems?: Array<{
    clubId: string;
    name: string;
    ecosystem: ClubRecruitmentEcosystem;
  }>;
  travelPosture: TravelPosture;
  onTravelPostureChange: (posture: TravelPosture) => void;
  onBookTravel: () => void;
  onClose: () => void;
}

// =============================================================================
// HELPERS
// =============================================================================

const CONTINENT_LABELS: Record<string, string> = {
  europe: "Europe",
  southamerica: "South America",
  northamerica: "North America",
  africa: "Africa",
  asia: "Asia",
  oceania: "Oceania",
  unknown: "Unknown",
};

function expertiseTierLabel(familiarity: number): string {
  if (familiarity >= 80) return "Master";
  if (familiarity >= 50) return "Expert";
  if (familiarity >= 25) return "Familiar";
  if (familiarity >= 1) return "Novice";
  return "Unknown";
}

function tierBadgeClasses(familiarity: number): string {
  if (familiarity >= 80) return "bg-green-500/20 text-green-400 border-green-500/30";
  if (familiarity >= 50) return "bg-blue-500/20 text-blue-400 border-blue-500/30";
  if (familiarity >= 25) return "bg-amber-500/20 text-amber-400 border-amber-500/30";
  if (familiarity >= 1) return "bg-stone-500/20 text-stone-400 border-stone-500/30";
  return "bg-zinc-700/20 text-zinc-500 border-zinc-600/30";
}

function familiarityBarGradient(familiarity: number): string {
  const tier = getTierColors(familiarity);
  return tier.core;
}

function contentTierLabel(contentTier: CountryPopupProps["contentTier"]): string {
  return contentTier === "fullWorld" ? "Live calendar" : "Scouting network";
}

function contentTierDetail(contentTier: CountryPopupProps["contentTier"]): string {
  return contentTier === "fullWorld"
    ? "Clubs and fixtures are tracked week by week here."
    : "Prospects and local contacts are active here, but there is no weekly domestic fixture calendar.";
}

// =============================================================================
// COMPONENT
// =============================================================================

export function CountryPopup({
  countryKey,
  countryName,
  continent,
  familiarity,
  reputation,
  leagueCount,
  clubCount,
  isHome,
  isCurrentLocation,
  activeBooking,
  travelCost,
  travelSlots,
  travelDuration,
  scheduleHasCapacity,
  currentWeek,
  scoutBalance,
  currentSeason = 1,
  seasonLength = LEGACY_SEASON_LENGTH_WEEKS,
  employerTravelBudget = 0,
  position,
  containerRect,
  justBooked,
  bookingActionLabel,
  bookingDetail,
  contentTier,
  worldActivitySummary,
  fixtureCount,
  regionalKnowledge,
  regionalPresence,
  discoveredHiddenLeagues,
  onScheduleHiddenLeague,
  hiddenLeagueFeedback,
  culture,
  territoryIdentity,
  stakeholderMatrix,
  clubEcosystems = [],
  travelPosture,
  onTravelPostureChange,
  onBookTravel,
  onClose,
}: CountryPopupProps) {
  const popupRef = React.useRef<HTMLDivElement>(null);
  const closeButtonRef = React.useRef<HTMLButtonElement>(null);
  const titleId = React.useId();
  const cultureTitleId = React.useId();
  const cultureWindowTitleId = React.useId();
  const [entering, setEntering] = React.useState(true);

  // Entry animation
  React.useEffect(() => {
    const raf = requestAnimationFrame(() => setEntering(false));
    return () => cancelAnimationFrame(raf);
  }, []);

  const compact = containerRect.width < 640;
  useDialogFocusTrap(popupRef, compact, { initialFocusRef: closeButtonRef, restoreFocus: false });

  // Consume Escape before the app's shortcut. The parent restores the opener.
  React.useEffect(() => {
    (closeButtonRef.current ?? popupRef.current)?.focus({ preventScroll: true });

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      onClose();
    };

    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [onClose]);

  // On compact screens the list and dossier present the playable controls.
  // Map pins remain a point of reference on larger screens.
  const popupWidth = compact ? Math.max(1, containerRect.width - 16) : 300;
  const popupOffset = 20;
  const flipLeft = position.x > containerRect.width * 0.65;
  const anchorLeft = flipLeft ? position.x - popupWidth - popupOffset : position.x + popupOffset;
  const left = compact ? 8 : Math.max(8, Math.min(anchorLeft, containerRect.width - popupWidth - 8));
  const maxPopupHeight = Math.max(1, Math.min(compact ? Infinity : 620, containerRect.height - 16));
  const top = compact ? 8 : Math.max(8, Math.min(position.y - 60, containerRect.height - maxPopupHeight - 8));

  const departure = addGameWeeksWithSeasonLength({ season: currentSeason, week: currentWeek }, 1, seasonLength);
  const arrivalHome = addGameWeeksWithSeasonLength(departure, travelDuration, seasonLength);
  const dateRange = currentSeason === arrivalHome.season
    ? `Wk ${departure.week}–${arrivalHome.week}`
    : `S${departure.season} Wk ${departure.week}–S${arrivalHome.season} Wk ${arrivalHome.week}`;
  const durationLabel = travelDuration === 1 ? "1 week" : `${travelDuration} weeks`;
  const employerPays = Math.min(employerTravelBudget, travelCost);
  const canAfford = Math.max(0, scoutBalance) + employerPays >= travelCost;
  const hasBooking = activeBooking !== undefined;
  const bookingIsForThisCountry = activeBooking?.destinationCountry === countryKey;
  const canBook =
    !isCurrentLocation &&
    !hasBooking &&
    canAfford &&
    scheduleHasCapacity &&
    travelCost > 0;

  const continentLabel = CONTINENT_LABELS[continent] ?? continent;
  const reports = reputation?.reportsSubmitted ?? 0;
  const finds = reputation?.successfulFinds ?? 0;
  const knowledgeLevel = regionalKnowledge?.knowledgeLevel ?? 0;
  const culturalInsights = regionalKnowledge?.culturalInsights ?? [];
  const localContacts = regionalKnowledge?.localContacts ?? [];
  const stakeholderChips = territoryIdentity
    ? [
      { label: "Families", value: territoryIdentity.stakeholderClimate.family.travelTolerance, hint: "travel tolerance" },
      { label: "Agents", value: territoryIdentity.stakeholderClimate.agent.priceLeverage, hint: "price leverage" },
      { label: "Organizers", value: territoryIdentity.stakeholderClimate.organizer.accessFriction, hint: "access friction" },
      { label: "Journalists", value: territoryIdentity.stakeholderClimate.journalist.secrecyPressure, hint: "secrecy pressure" },
      { label: "Rivals", value: territoryIdentity.stakeholderClimate.rival.rivalHeat, hint: "heat" },
    ]
    : [];

  return (
    <div
      ref={popupRef}
      className="absolute z-50 pointer-events-auto"
      style={{
        left,
        top,
        width: popupWidth,
        transform: entering ? "translateY(-6px)" : "translateY(0)",
        opacity: entering ? 0 : 1,
        transition: "transform 200ms cubic-bezier(0.34, 1.56, 0.64, 1), opacity 200ms ease",
      }}
      role="dialog"
      aria-modal={compact}
      aria-labelledby={titleId}
      tabIndex={-1}
    >
      <div
        className="overflow-y-auto rounded-xl border border-zinc-700/60 bg-zinc-950/92 shadow-2xl backdrop-blur-xl"
        style={{ maxHeight: maxPopupHeight }}
      >
        {/* ── Header ─────────────────────────────────────────────── */}
        <div className="flex items-start justify-between gap-2 px-4 pt-4 pb-2">
          <div>
            <h3 id={titleId} className="text-lg font-bold text-white leading-tight">
              {countryName}<span className="sr-only"> intel dossier</span>
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">{continentLabel}</p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="inline-flex size-[max(48px,2.75rem)] shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
            aria-label="Close"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* ── Status badges ──────────────────────────────────────── */}
        <div className="flex flex-wrap gap-1.5 px-4 pb-2">
          {isHome && (
            <span className="inline-flex items-center gap-1 rounded-full border border-zinc-600/40 bg-zinc-800/60 px-2 py-0.5 text-[10px] font-medium text-zinc-300">
              <MapPin size={10} /> Home
            </span>
          )}
          {isCurrentLocation && (
            <span className="inline-flex items-center gap-1 rounded-full border border-blue-500/40 bg-blue-500/10 px-2 py-0.5 text-[10px] font-medium text-blue-400">
              <MapPin size={10} /> Currently Here
            </span>
          )}
          {bookingIsForThisCountry && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-400">
              <Plane size={10} /> Booking Active
            </span>
          )}
          {contentTier && (
            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
              contentTier === "fullWorld"
                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
                : "border-indigo-500/35 bg-indigo-500/10 text-indigo-200"
            }`}>
              <Globe2 size={10} aria-hidden="true" />
              {contentTierLabel(contentTier)}
            </span>
          )}
        </div>

        {/* ── Familiarity bar ────────────────────────────────────── */}
        <div className="px-4 pb-3" data-tutorial-id="travel-familiarity">
          <Tooltip content={WORLD_TERMS.familiarity.description} side="bottom">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] text-zinc-500">{WORLD_TERMS.familiarity.label}</span>
            <div className="flex items-center gap-1.5">
              <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${tierBadgeClasses(familiarity)}`}>
                {expertiseTierLabel(familiarity)}
              </span>
              <span className="text-[11px] text-zinc-400">{familiarity}/100</span>
            </div>
          </div>
          </Tooltip>
          <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-500 ease-out"
              style={{
                width: `${familiarity}%`,
                backgroundColor: familiarityBarGradient(familiarity),
              }}
            />
          </div>
        </div>

        {/* ── Stats grid ─────────────────────────────────────────── */}
        <div className="grid grid-cols-2 gap-1.5 px-4 pb-3">
          <div className="flex items-center gap-2 rounded-lg bg-zinc-800/50 px-3 py-2">
            <Trophy size={12} className="text-zinc-500" />
            <div>
              <p className="text-[10px] text-zinc-300">Leagues</p>
              <p className="text-xs font-semibold text-white">{leagueCount}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-lg bg-zinc-800/50 px-3 py-2">
            <Building2 size={12} className="text-zinc-500" />
            <div>
              <p className="text-[10px] text-zinc-300">Clubs</p>
              <p className="text-xs font-semibold text-white">{clubCount}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-lg bg-zinc-800/50 px-3 py-2">
            <FileText size={12} className="text-zinc-500" />
            <div>
              <p className="text-[10px] text-zinc-300">Reports</p>
              <p className="text-xs font-semibold text-white">{reports}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-lg bg-zinc-800/50 px-3 py-2">
            <Star size={12} className="text-zinc-500" />
            <div>
              <p className="text-[10px] text-zinc-300">Finds</p>
              <p className="text-xs font-semibold text-white">{finds}</p>
            </div>
          </div>
        </div>

        {contentTier && (
          <div className="mx-4 mb-3 rounded-lg border border-zinc-800 bg-zinc-900/55 px-3 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-zinc-400">
                Football coverage
              </p>
              <span className={contentTier === "fullWorld" ? "text-[10px] font-medium text-emerald-200" : "text-[10px] font-medium text-indigo-200"}>
                {contentTierLabel(contentTier)}
              </span>
            </div>
            <p className="mt-1 text-[10px] leading-relaxed text-zinc-400">
              {worldActivitySummary ?? contentTierDetail(contentTier)}
            </p>
            {contentTier === "fullWorld" && fixtureCount !== undefined && (
              <p className="mt-1 text-[10px] text-zinc-500">
                {fixtureCount.toLocaleString()} fixture{fixtureCount === 1 ? "" : "s"} currently on the calendar.
              </p>
            )}
          </div>
        )}

        {/* Football culture */}
        {culture && (
          <section
            className="mx-4 mb-3 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2.5"
            aria-labelledby={cultureTitleId}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4
                  id={cultureTitleId}
                  className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.15em] text-amber-200"
                >
                  <BookOpen size={10} aria-hidden="true" />
                  Local football culture
                </h4>
                <p className="mt-0.5 text-[10px] text-zinc-500">
                  {culture.countryName} pathways and evidence habits
                </p>
              </div>
              <span className="rounded-full border border-amber-500/20 px-2 py-0.5 text-[10px] font-medium text-amber-100">
                Season {culture.season} / Week {culture.week}
              </span>
            </div>

            <dl className="mt-2 space-y-1.5">
              {culture.cues.map((cue) => (
                <div key={cue.label} className="rounded bg-zinc-950/55 px-2 py-1.5">
                  <dt className="text-[9px] font-semibold uppercase tracking-[0.12em] text-amber-300/80">
                    {cue.label}
                  </dt>
                  <dd className="mt-0.5 text-[10px] leading-relaxed text-zinc-300">
                    {cue.text}
                  </dd>
                </div>
              ))}
            </dl>

            <div className="mt-2 border-t border-amber-500/15 pt-2">
              <h5
                id={cultureWindowTitleId}
                className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.15em] text-amber-200"
              >
                <Eye size={10} aria-hidden="true" />
                Evidence this week
              </h5>

              {culture.activeWindows.length > 0 ? (
                <>
                  <ul
                    className="mt-1.5 space-y-1"
                    aria-labelledby={cultureWindowTitleId}
                  >
                    {culture.activeWindows.map((window) => (
                      <li
                        key={window.id}
                        className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 rounded bg-amber-950/25 px-2 py-1.5"
                      >
                        <span className="text-[10px] font-medium text-amber-100">
                          {window.label}
                        </span>
                        <span className="text-[9px] text-amber-300/70">
                          {window.weekRange}
                        </span>
                      </li>
                    ))}
                  </ul>

                  {culture.contextLabels.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1" aria-label="Current evidence contexts">
                      {culture.contextLabels.map((label) => (
                        <span
                          key={label}
                          className="rounded-full border border-white/10 bg-zinc-950/50 px-1.5 py-0.5 text-[9px] text-zinc-300"
                        >
                          {label}
                        </span>
                      ))}
                    </div>
                  )}

                  {culture.reasons.length > 0 && (
                    <ul className="mt-1.5 space-y-1" aria-label="Why the current evidence window matters">
                      {culture.reasons.map((reason) => (
                        <li key={reason} className="text-[10px] leading-relaxed text-zinc-300">
                          {reason}
                        </li>
                      ))}
                    </ul>
                  )}

                  {culture.evidenceWarnings.length > 0 && (
                    <ul
                      className="mt-1.5 space-y-1 rounded border border-amber-500/15 bg-zinc-950/45 px-2 py-1.5"
                      aria-label="Evidence cautions"
                    >
                      {culture.evidenceWarnings.map((warning) => (
                        <li key={warning} className="text-[10px] leading-relaxed text-amber-100/80">
                          {warning}
                        </li>
                      ))}
                    </ul>
                  )}

                  <p className="mt-1.5 text-[9px] leading-relaxed text-zinc-500">
                    These conditions shape the sample and how much weight to give it; they do not settle the player.
                  </p>
                </>
              ) : (
                <p className="mt-1.5 text-[10px] leading-relaxed text-zinc-400">
                  No concentrated local event window is active. Build the read through repeated views and normal competition.
                </p>
              )}
            </div>
          </section>
        )}

        {/* Regional knowledge */}
        {territoryIdentity && (
          <div className="mx-4 mb-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-emerald-200">
                Why scout here now
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full border border-emerald-500/30 px-2 py-0.5 text-[10px] font-medium capitalize text-emerald-100">
                  {territoryIdentity.opportunityWindow}
                </span>
                <span className="rounded-full border border-white/10 px-2 py-0.5 text-[10px] font-medium capitalize text-zinc-300">
                  {territoryIdentity.accessPattern.replace(/([A-Z])/g, " $1").toLowerCase()}
                </span>
              </div>
            </div>
            <p className="mt-1 text-[10px] leading-relaxed text-zinc-300">
              {territoryIdentity.reasons[0] ?? territoryIdentity.presence.summary}
            </p>
            <div className="mt-2 grid gap-1.5 text-[10px] sm:grid-cols-2">
              <div className="rounded bg-zinc-950/60 px-2 py-1 text-zinc-400">
                Archetype <span className="font-medium text-emerald-200">{territoryIdentity.archetype.replace(/([A-Z])/g, " $1").toLowerCase()}</span>
              </div>
              <div className="rounded bg-zinc-950/60 px-2 py-1 text-zinc-400">
                Club focus <span className="font-medium capitalize text-emerald-200">{territoryIdentity.clubDemandMix.dominantFocus ? territoryIdentity.clubDemandMix.dominantFocus.replace(/([A-Z])/g, " $1").toLowerCase() : "mixed"}</span>
              </div>
            </div>
          </div>
        )}

        {territoryIdentity && stakeholderChips.length > 0 && (
          <div className="mx-4 mb-3 rounded-lg border border-blue-500/15 bg-blue-500/5 px-3 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-blue-200">
              Access climate
            </p>
            <p className="mt-1 text-[10px] leading-relaxed text-zinc-400">
              These are the live pressures shaping how people in this territory respond to you.
            </p>
            <div className="mt-2 grid grid-cols-2 gap-1.5 text-[10px] sm:grid-cols-3">
              {stakeholderChips.map((chip) => (
                <div key={chip.label} className="rounded bg-zinc-950/70 px-2 py-1">
                  <p className="text-zinc-300">{chip.label}</p>
                  <p className="mt-0.5 font-medium text-blue-100">{chip.value} {chip.hint}</p>
                </div>
              ))}
            </div>
            {stakeholderMatrix?.climates.clubDirector && (
              <p className="mt-2 text-[10px] leading-relaxed text-zinc-500">
                Directors are at {stakeholderMatrix.climates.clubDirector.evidenceScrutiny} scrutiny and managers at {stakeholderMatrix.climates.manager.evidenceScrutiny} scrutiny.
              </p>
            )}
          </div>
        )}

        {territoryIdentity && clubEcosystems.length > 0 && (
          <div className="mx-4 mb-3 rounded-lg border border-purple-500/15 bg-purple-500/5 px-3 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-purple-200">
                Club demand
              </p>
              {territoryIdentity.clubDemandMix.dominantPhilosophy && (
                <span className="text-[10px] font-medium text-purple-100">
                  {territoryIdentity.clubDemandMix.dominantPhilosophy}
                </span>
              )}
            </div>
            <div className="mt-2 space-y-2">
              {clubEcosystems.map((club) => (
                <div key={club.clubId} className="rounded bg-zinc-950/70 px-2.5 py-2 text-[10px]">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-white">{club.name}</p>
                    <span className="text-zinc-400 capitalize">{club.ecosystem.leadershipCenter.replace(/([A-Z])/g, " $1").toLowerCase()}</span>
                  </div>
                  <p className="mt-1 text-zinc-400">
                    Evidence floor {club.ecosystem.evidenceFloor}/100 · urgency {club.ecosystem.marketUrgency}/100 · pathway tolerance {club.ecosystem.pathwayTolerance}/100
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {regionalKnowledge && (
          <div className="px-4 pb-3">
            <Tooltip content={WORLD_TERMS.regionalKnowledge.description} side="bottom">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] text-zinc-500 flex items-center gap-1">
                <BookOpen size={10} className="text-purple-400" />
                {WORLD_TERMS.regionalKnowledge.label}
              </span>
              <span className="text-[11px] text-purple-300">
                {knowledgeLevel}/100
              </span>
            </div>
            </Tooltip>
            <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500 ease-out"
                style={{
                  width: `${knowledgeLevel}%`,
                  backgroundColor: knowledgeLevel >= 75 ? "#a855f7"
                    : knowledgeLevel >= 50 ? "#6366f1"
                    : knowledgeLevel >= 25 ? "#8b5cf6"
                    : "#64748b",
                }}
              />
            </div>

            {knowledgeLevel === 0 && (
              <p className="mt-2 text-[10px] leading-relaxed text-zinc-500">
                No local football intelligence logged yet. Work this country to build a more useful regional dossier before it goes stale.
              </p>
            )}

            {/* Cultural insights */}
            {culturalInsights.length > 0 && (
              <div className="mt-2 space-y-1">
                {culturalInsights.map((insight) => (
                  <Tooltip key={`${insight.type}:${insight.description}`} content="Recorded regional context contributes to the country-level evidence confidence shown below." side="bottom">
                  <div className="flex items-start gap-1.5 rounded bg-purple-500/5 border border-purple-500/10 px-2 py-1">
                    <Eye size={9} className="text-purple-400 mt-0.5 flex-shrink-0" />
                    <p className="text-[10px] text-purple-300 leading-tight">{insight.description}</p>
                  </div>
                  </Tooltip>
                ))}
              </div>
            )}

            {/* Local contacts count */}
            {localContacts.length > 0 && (
              <div className="mt-1.5 flex items-center gap-1">
                <Users size={9} className="text-purple-400" />
                <span className="text-[10px] text-purple-300">
                  {localContacts.length} local contact{localContacts.length !== 1 ? "s" : ""}
                </span>
              </div>
            )}
            {(regionalKnowledge.knowledgeLedger?.length ?? 0) > 0 && (
              <div className="mt-2 border-t border-purple-500/10 pt-2">
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
                  Recent knowledge earned
                </p>
                <ul className="space-y-1" aria-label="Recent regional knowledge ledger">
                  {regionalKnowledge.knowledgeLedger!
                    .slice(-3)
                    .reverse()
                    .map((entry) => (
                      <li key={entry.id} className="flex items-start justify-between gap-2 text-[10px] leading-relaxed text-zinc-500">
                        <span>{entry.summary}</span>
                        <span className="shrink-0 font-mono text-purple-300">+{entry.amount.toFixed(1)}</span>
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {regionalPresence && regionalPresence.generatedWorldEligible && (
          <div className="mx-4 mb-3 rounded-lg border border-cyan-500/20 bg-cyan-500/5 px-3 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-cyan-200">
                {WORLD_TERMS.operationalPresence.label}
              </p>
              <span className="text-[10px] font-medium capitalize text-cyan-300">
                {regionalPresence.accessTier} · {regionalPresence.accessScore}/100
              </span>
            </div>
            <p className="mt-1 text-[10px] leading-relaxed text-zinc-400">
              {WORLD_TERMS.operationalPresence.description} {regionalPresence.summary}
            </p>
            <div className="mt-2 grid grid-cols-2 gap-1.5 text-[10px]">
              {Object.entries(regionalPresence.dimensions).map(([dimension, score]) => (
                <div key={dimension} className="rounded bg-cyan-950/25 px-2 py-1 text-zinc-400">
                  <span className="capitalize">{dimension}</span>{" "}
                  <span className="font-medium text-cyan-200">{score}/100</span>
                </div>
              ))}
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5 text-[10px]">
              <div className="rounded bg-zinc-950/60 px-2 py-1 text-zinc-400">
                Discovery <span className="font-medium text-cyan-200">×{regionalPresence.effects.discoveryMultiplier.toFixed(2)}</span>
              </div>
              <div className="rounded bg-zinc-950/60 px-2 py-1 text-zinc-400">
                Evidence <span className="font-medium text-cyan-200">+{Math.round(regionalPresence.effects.observationConfidenceBonus * 100)}%</span>
              </div>
              <div className="rounded bg-zinc-950/60 px-2 py-1 text-zinc-400">
                Opportunities <span className="font-medium text-cyan-200">×{regionalPresence.effects.opportunityMultiplier.toFixed(2)}</span>
              </div>
              <div className="rounded bg-zinc-950/60 px-2 py-1 text-zinc-400">
                Travel fatigue <span className="font-medium text-cyan-200">×{regionalPresence.effects.travelFatigueMultiplier.toFixed(2)}</span>
              </div>
            </div>
            {regionalPresence.sources.length > 0 && (
              <ul className="mt-2 space-y-1" aria-label="Regional presence sources">
                {regionalPresence.sources
                  .slice()
                  .sort((left, right) => right.score - left.score)
                  .slice(0, 4)
                  .map((source) => (
                    <li key={source.kind} className="flex items-center justify-between gap-2 text-[10px] text-zinc-500">
                      <span>{source.label}</span>
                      <span className="font-mono text-cyan-300">+{Math.round(source.score)}</span>
                    </li>
                  ))}
              </ul>
            )}
          </div>
        )}

        {/* ── Discovered Hidden Leagues (F13) ────────────────────── */}
        {discoveredHiddenLeagues && discoveredHiddenLeagues.length > 0 && (
          <div className="px-4 pb-3">
            <p className="text-[10px] text-zinc-500 mb-1">Hidden Leagues</p>
            <div className="space-y-1">
              {discoveredHiddenLeagues.map((league) => (
                <div key={league.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 py-2">
                  <span className="text-sm text-[var(--foreground)]">{league.name}</span>
                  {isCurrentLocation && onScheduleHiddenLeague ? (
                    <button type="button" className="text-xs text-[var(--primary)] underline"
                      onClick={() => onScheduleHiddenLeague(league)}>Book visit · £{LOCAL_LEAGUE_ADMISSION} · {ACTIVITY_SLOT_COSTS.grassrootsTournament} days</button>
                  ) : <span className="text-xs text-[var(--muted-foreground)]">Travel here to scout</span>}
                </div>
              ))}
            </div>
            {hiddenLeagueFeedback && <p role="status" className="mt-1 text-xs">{hiddenLeagueFeedback}</p>}
          </div>
        )}

        {/* ── Divider ────────────────────────────────────────────── */}
        {!isCurrentLocation && (
          <div className="mx-4 border-t border-zinc-800" />
        )}

        {/* ── Travel section ─────────────────────────────────────── */}
        {!isCurrentLocation && !justBooked && (
          <div className="px-4 pt-3 pb-4" data-tutorial-id="travel-booking-section">
            <fieldset className="mb-3">
              <legend className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                Trip posture
              </legend>
              <div className="grid grid-cols-2 gap-1.5">
                {Object.values(TRAVEL_POSTURE_DEFINITIONS).map((definition) => {
                  const selected = travelPosture === definition.id;
                  return (
                    <button
                      key={definition.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => onTravelPostureChange(definition.id)}
                      className={`min-h-9 rounded-md border px-2 py-1.5 text-left text-[10px] font-medium transition ${
                        selected
                          ? "border-blue-400/60 bg-blue-500/15 text-blue-100"
                          : "border-zinc-700 bg-zinc-900/70 text-zinc-400 hover:border-zinc-500 hover:text-zinc-200"
                      }`}
                    >
                      {definition.label}
                    </button>
                  );
                })}
              </div>
              <div className="mt-2 rounded-md border border-blue-500/15 bg-blue-500/5 px-2.5 py-2">
                <p className="text-[10px] leading-relaxed text-zinc-300">
                  {TRAVEL_POSTURE_DEFINITIONS[travelPosture].summary}
                </p>
                <p className="mt-1 text-[10px] leading-relaxed text-emerald-300/80">
                  {TRAVEL_POSTURE_DEFINITIONS[travelPosture].upside}
                </p>
                <p className="mt-0.5 text-[10px] leading-relaxed text-amber-300/75">
                  Cost: {TRAVEL_POSTURE_DEFINITIONS[travelPosture].tradeoff}
                </p>
              </div>
            </fieldset>
            <div className="grid grid-cols-3 gap-2 mb-3 text-center">
              <Tooltip content="Charged at booking, using your club allowance first. Cancel in the Planner before departure to refund half the fare." side="bottom">
              <div>
                <p className="text-[10px] text-zinc-500">Cost</p>
                <p className="text-xs font-semibold text-white">
                  {travelCost > 0 ? `£${travelCost.toLocaleString()}` : "—"}
                </p>
              </div>
              </Tooltip>
              <Tooltip content="Activity slots consumed by travel. Long-distance trips take more slots from your weekly schedule." side="bottom">
              <div>
                <p className="text-[10px] text-zinc-500">Slots</p>
                <p className="text-xs font-semibold text-white">
                  {travelSlots > 0 ? `${travelSlots} slot${travelSlots > 1 ? "s" : ""}` : "—"}
                </p>
              </div>
              </Tooltip>
              <Tooltip content="How long you'll be away. Nearby countries: 1 week. Far countries: up to 3 weeks." side="bottom">
              <div>
                <p className="text-[10px] text-zinc-500">Duration</p>
                <p className="text-xs font-semibold text-white">
                  {travelDuration > 0 ? durationLabel : "—"}
                </p>
                {travelDuration > 0 && (
                  <p className="text-[10px] text-zinc-600 mt-0.5">
                    {dateRange}
                  </p>
                )}
              </div>
              </Tooltip>
            </div>

            {bookingDetail && (
              <p className="mb-3 text-[11px] leading-relaxed text-zinc-400">
                {bookingDetail}
              </p>
            )}
            {employerPays > 0 && (
              <p className="mb-2 text-xs text-zinc-300">
                Club allowance £{employerPays.toLocaleString()} · Your share £{(travelCost - employerPays).toLocaleString()}
              </p>
            )}

            <button
              onClick={canBook ? onBookTravel : undefined}
              disabled={!canBook}
              className={`w-full flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-all ${
                canBook
                  ? "bg-blue-600 text-white hover:bg-blue-500 active:scale-[0.97]"
                  : "bg-zinc-800 text-zinc-600 cursor-not-allowed"
              }`}
            >
              <Plane size={13} />
              {hasBooking
                ? "Booking Active"
                : !canAfford
                  ? "Insufficient Funds"
                  : !scheduleHasCapacity
                    ? "Clear Calendar Space"
                  : travelCost === 0
                    ? "Same Location"
                    : bookingActionLabel ?? "Book Travel"}
            </button>
          </div>
        )}

        {/* ── Confirmation state ─────────────────────────────────── */}
        {justBooked && (
          <div className="px-4 pt-3 pb-4 text-center">
            <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-green-500/20">
              <Check size={20} className="text-green-400" />
            </div>
            <p className="text-sm font-semibold text-green-400">Travel Booked!</p>
            <p className="mt-1 text-[11px] text-zinc-400">
              {durationLabel} · {dateRange} · £{travelCost.toLocaleString()}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
