"use client";

import { useCallback, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import type { Activity, ActivityType } from "@/engine/core/types";
import {
  Book,
  ChevronRight,
  Eye,
  FileText,
  GraduationCap,
  Moon,
  Trophy,
  Users,
  Video,
  type LucideIcon,
} from "lucide-react";
import {
  DAY_LABELS,
  getActivityFatigueSummary,
  getActivityGuide,
  getAvailabilitySummary,
  getBestReturns,
  getOpportunityCostLabel,
  getTargetPoolLabel,
} from "./activityPlanning";

/** Icon + color per activity type for display. */
export const ACTIVITY_DISPLAY: Record<
  ActivityType,
  { label: string; icon: LucideIcon; color: string }
> = {
  attendMatch: { label: "Attend Match", icon: Eye, color: "text-emerald-400" },
  watchVideo: { label: "Watch Video", icon: Video, color: "text-blue-400" },
  writeReport: { label: "Write Report", icon: FileText, color: "text-amber-400" },
  networkMeeting: { label: "Network Meeting", icon: Users, color: "text-purple-400" },
  trainingVisit: { label: "Training Visit", icon: Eye, color: "text-orange-400" },
  travel: { label: "Travel", icon: ChevronRight, color: "text-zinc-400" },
  placementCheck: { label: "Family check-in", icon: Users, color: "text-[var(--foreground)]" },
  study: { label: "Study", icon: Book, color: "text-cyan-400" },
  rest: { label: "Rest", icon: Moon, color: "text-zinc-400" },
  academyVisit: {
    label: "Academy Visit",
    icon: GraduationCap,
    color: "text-pink-400",
  },
  youthTournament: {
    label: "Youth Tournament",
    icon: Trophy,
    color: "text-yellow-400",
  },
  reviewNPCReport: {
    label: "Review NPC Report",
    icon: FileText,
    color: "text-teal-400",
  },
  managerMeeting: {
    label: "Manager Meeting",
    icon: Users,
    color: "text-rose-400",
  },
  boardPresentation: {
    label: "Board Presentation",
    icon: Users,
    color: "text-indigo-400",
  },
  assignTerritory: {
    label: "Assign Territory",
    icon: ChevronRight,
    color: "text-lime-400",
  },
  internationalTravel: {
    label: "Int'l Travel",
    icon: ChevronRight,
    color: "text-sky-400",
  },
  schoolMatch: { label: "School Match", icon: Eye, color: "text-green-400" },
  grassrootsTournament: {
    label: "Grassroots Tournament",
    icon: Trophy,
    color: "text-lime-400",
  },
  streetFootball: {
    label: "Street Football",
    icon: Eye,
    color: "text-orange-400",
  },
  academyTrialDay: {
    label: "Academy Trial Day",
    icon: GraduationCap,
    color: "text-pink-400",
  },
  youthFestival: {
    label: "Youth Festival",
    icon: Trophy,
    color: "text-yellow-400",
  },
  followUpSession: {
    label: "Follow-Up Session",
    icon: Eye,
    color: "text-teal-400",
  },
  parentCoachMeeting: {
    label: "Parent/Coach Meeting",
    icon: Users,
    color: "text-purple-400",
  },
  writePlacementReport: {
    label: "Placement Report",
    icon: FileText,
    color: "text-amber-400",
  },
  agencyShowcase: {
    label: "Agency Showcase",
    icon: Trophy,
    color: "text-amber-400",
  },
  reserveMatch: { label: "Reserve Match", icon: Eye, color: "text-emerald-400" },
  scoutingMission: {
    label: "Scouting Mission",
    icon: ChevronRight,
    color: "text-sky-400",
  },
  oppositionAnalysis: {
    label: "Opposition Analysis",
    icon: Eye,
    color: "text-rose-400",
  },
  agentShowcase: {
    label: "Agent Showcase",
    icon: Users,
    color: "text-purple-400",
  },
  trialMatch: { label: "Trial Match", icon: Eye, color: "text-emerald-400" },
  contractNegotiation: {
    label: "Contract Negotiation",
    icon: Users,
    color: "text-amber-400",
  },
  databaseQuery: {
    label: "Database Query",
    icon: Book,
    color: "text-cyan-400",
  },
  deepVideoAnalysis: {
    label: "Deep Video Analysis",
    icon: Video,
    color: "text-blue-400",
  },
  statsBriefing: {
    label: "Stats Briefing",
    icon: FileText,
    color: "text-teal-400",
  },
  dataConference: {
    label: "Data Conference",
    icon: Users,
    color: "text-indigo-400",
  },
  algorithmCalibration: {
    label: "Algorithm Calibration",
    icon: Book,
    color: "text-cyan-400",
  },
  marketInefficiency: {
    label: "Market Scan",
    icon: Book,
    color: "text-lime-400",
  },
  analyticsTeamMeeting: {
    label: "Analytics Meeting",
    icon: Users,
    color: "text-purple-400",
  },
  freeAgentOutreach: {
    label: "Free Agent Outreach",
    icon: Users,
    color: "text-amber-400",
  },
  loanMonitoring: {
    label: "Loan Monitoring",
    icon: Eye,
    color: "text-sky-400",
  },
  loanRecommendation: {
    label: "Loan Recommendation",
    icon: FileText,
    color: "text-sky-400",
  },
};

import { groundSettingNames } from "@/engine/world/observationBooking";
import type { GroundSnapshot } from "@/engine/world/observationGroundTypes";

interface ActivityCardProps {
  getGroundOptions?: (activity: Activity) => GroundSnapshot[];
  activity: Activity;
  canScheduleAt: (activity: Activity, dayIndex: number) => boolean;
  travelRestriction?: string;
  onSchedule: (activity: Activity, dayIndex: number) => void;
  highlighted?: boolean;
  isSelected?: boolean;
  onSelect?: (activity: Activity | null) => void;
  openDayCount: number;
}

export function ActivityCard({
  activity,
  canScheduleAt,
  travelRestriction,
  getGroundOptions,
  onSchedule,
  highlighted,
  isSelected,
  onSelect,
  openDayCount,
}: ActivityCardProps) {
  const display = ACTIVITY_DISPLAY[activity.type];
  const [browsingPlaces, setBrowsingPlaces] = useState(false);
  const ground = activity.observationGround;
  const groundOptions = (browsingPlaces || isSelected) && ground ? getGroundOptions?.(activity) : undefined;
  const displayName = ground && (ground.setting === "park" || ground.setting === "futsal") ? groundSettingNames[ground.setting] : display.label;
  const Icon = display.icon;
  const guide = getActivityGuide(activity);
  const returns = getBestReturns(activity);
  const targetPoolLabel = getTargetPoolLabel(activity);
  const { availableDays, firstAvailableDayIndex, availabilityLabel } = useMemo(
    () => getAvailabilitySummary(activity, canScheduleAt),
    [activity, canScheduleAt],
  );
  const { fatigueCost, fatigueLabel, fatigueTone } = getActivityFatigueSummary(activity);
  const opportunityCost = getOpportunityCostLabel(activity, openDayCount);
  const fixtureName = activity.type === "attendMatch" ? activity.description : undefined;
  const actionSubject = fixtureName ? `${displayName}: ${fixtureName}` : displayName;
  const venue = ground
    ? [fixtureName ? "" : activity.targetId ? activity.description : "", ground.groundName, ground.pitchName, ground.locality].filter(Boolean).join(" · ")
    : fixtureName ? "" : activity.description || guide.context;

  const unavailable = !isSelected && availableDays.length === 0 && (!onSelect || activity.type === "attendMatch");
  const bookingStatus = travelRestriction || availabilityLabel;

  const handlePrimaryAction = useCallback(() => {
    if (onSelect) {
      onSelect(isSelected ? null : activity);
      return;
    }

    if (firstAvailableDayIndex >= 0) {
      onSchedule(activity, firstAvailableDayIndex);
    }
  }, [activity, firstAvailableDayIndex, isSelected, onSchedule, onSelect]);

  const handleDragStart = useCallback(
    (e: React.DragEvent<HTMLElement>) => {
      e.dataTransfer.setData("application/json", JSON.stringify(activity));
      e.dataTransfer.effectAllowed = "move";
    },
    [activity],
  );

  return (
    <article
      draggable={!unavailable}
      onDragStart={handleDragStart}
      aria-grabbed={isSelected}
      className={`@container min-w-0 overflow-hidden rounded-2xl border backdrop-blur-md transition-all duration-150 ${
        isSelected
          ? "border-[var(--border-active)] bg-[linear-gradient(155deg,rgba(35,58,42,0.82)_0%,rgba(19,30,23,0.92)_100%)] shadow-[0_0_24px_rgba(184,220,159,0.2)]"
          : highlighted
            ? "border-[var(--primary)]/55 bg-[rgba(26,44,32,0.78)] shadow-[0_0_16px_rgba(184,220,159,0.12)]"
            : "border-[var(--border)] bg-[rgba(18,27,21,0.84)] hover:border-[var(--border-strong)] hover:bg-[rgba(24,36,28,0.92)]"
      }`}
    >
      <button
        type="button"
        onClick={handlePrimaryAction}
        disabled={unavailable}
        aria-expanded={!!isSelected}
        aria-label={isSelected
          ? `Cancel selection for ${actionSubject}`
          : unavailable
            ? `${actionSubject} unavailable. ${bookingStatus}`
            : `${activity.targetPool?.length ? "Choose Day and Target" : "Choose Day"} for ${actionSubject}`}
        className={`grid min-h-20 w-full grid-cols-[minmax(0,1fr)] items-center px-3.5 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed ${fixtureName
          ? "gap-2 py-3 @min-[22rem]:grid-cols-[auto_minmax(0,1fr)_auto] @min-[22rem]:gap-3"
          : "gap-2.5 py-3.5 @min-[15rem]:grid-cols-[auto_minmax(0,1fr)] @min-[22rem]:grid-cols-[auto_minmax(0,1fr)_auto]"}`}
      >
        <span
          className={`hidden size-10 items-center justify-center self-start rounded-xl border border-[var(--border)] bg-black/25 ${fixtureName ? "@min-[22rem]:flex" : "@min-[15rem]:flex"} ${display.color}`}
        >
          <Icon size={18} aria-hidden="true" />
        </span>

        <span className="min-w-0 [overflow-wrap:anywhere]">
          <span className="flex flex-wrap items-center gap-2">
            <h3 className={`min-w-0 text-sm font-bold ${fixtureName ? "text-white" : display.color}`}>{fixtureName || displayName}</h3>
            {targetPoolLabel && (
              <Badge variant="secondary" className="max-w-full text-[11px]">
                {targetPoolLabel}
              </Badge>
            )}
          </span>
          {venue && <span className="mt-1 block text-xs font-medium text-[#c5d4c8]">{venue}</span>}
          <span className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--muted-foreground)]">
            <span className="rounded-full border border-[var(--border)] bg-black/25 px-2 py-0.5 font-semibold text-[#dce7de]">{opportunityCost}</span>
            <span className={fatigueTone}>{fatigueLabel}</span>
            <span>{bookingStatus}</span>
          </span>
        </span>

        <span
          className={`max-w-full justify-self-start rounded-full border px-3 text-xs font-bold uppercase tracking-[0.04em] [overflow-wrap:anywhere] ${fixtureName ? "py-1.5" : "py-1.5 @min-[15rem]:col-start-2 @min-[22rem]:col-start-auto"} ${
            isSelected
              ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)] shadow-[0_0_12px_rgba(184,220,159,0.35)]"
              : unavailable
                ? "border-[var(--border)] text-[var(--muted-foreground)] opacity-60"
                : "border-[var(--border-strong)] bg-white/[0.04] text-white"
          }`}
        >
          {isSelected ? "Selected" : unavailable ? travelRestriction ? "Travel" : "Closed" : "+ Book"}
        </span>
      </button>

      {ground && !isSelected && !activity.targetId && !activity.eyeTestFollowUp && (
        <button type="button" className="mx-3 mb-1 min-h-11 text-sm underline sm:mx-4"
          aria-expanded={browsingPlaces} onClick={() => setBrowsingPlaces(open => !open)}>
          {browsingPlaces ? "Hide venue choices" : "Other venues"}
        </button>
      )}
      {ground && groundOptions && groundOptions.length > 1 && onSelect && (
            <label className="mx-3 mb-3 block text-sm text-zinc-200 sm:mx-4">
              Observation venue
              <select aria-label="Observation venue" value={ground.setting + ":" + ground.pitchId}
                className="mt-1 block min-h-11 w-full min-w-0 rounded border border-white/20 bg-zinc-950 px-2 text-sm text-zinc-100"
                onChange={event => {
                  const choice = groundOptions.find(place => place.setting + ":" + place.pitchId === event.target.value);
                  if (choice) onSelect({ ...activity, observationGround: choice });
                }}>
                {[...new Set(groundOptions.map(place => place.setting))].map(setting => (
                  <optgroup key={setting} label={groundSettingNames[setting]}>
                    {groundOptions.filter(place => place.setting === setting).map(place => (
                      <option key={place.pitchId} value={setting + ":" + place.pitchId}>
                        {groundSettingNames[setting]} · {place.groundName} · {place.pitchName} ({place.locality})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
      )}
      {isSelected && (
        <div className="border-t border-blue-400/20 px-3 pb-4 pt-3 sm:px-4">
          <div className="grid gap-2 md:grid-cols-2">
            <div className="rounded-lg border border-white/8 bg-black/20 p-3">
              <p className="dossier-eyebrow">
                What this context reveals
              </p>
              <p className="mt-1.5 text-sm leading-5 text-zinc-200">{guide.context}</p>
            </div>
            <div className="rounded-lg border border-white/8 bg-black/20 p-3">
              <p className="dossier-eyebrow">
                Decision to test
              </p>
              <p className="mt-1.5 text-sm leading-5 text-zinc-200">{guide.question}</p>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-amber-400/15 bg-amber-400/[0.04] p-3">
            <span className="text-xs leading-5 text-amber-100/85">
              <strong className="font-semibold text-amber-200">Tradeoff:</strong>{" "}
              {opportunityCost}; {fatigueCost < 0
                ? `recovers ${Math.abs(fatigueCost)} fatigue but gathers no new evidence.`
                : `adds ${fatigueCost} fatigue and leaves ${Math.max(0, openDayCount - activity.slots)} open days for other priorities.`}
            </span>

            {returns.length > 0 && (
              <div className="flex min-w-0 flex-wrap gap-1.5 [overflow-wrap:anywhere]">
                {returns.map((item) => (
                  <span
                    key={item}
                    className="rounded-full border border-blue-500/20 bg-blue-500/10 px-2 py-1 text-xs text-blue-200"
                  >
                    {item}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-col gap-2 border-t border-white/8 pt-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs text-zinc-400">
              {activity.targetPool?.length
                ? "Choose an open day above, then choose the target."
                : "Choose any highlighted open day in the sticky itinerary."}
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onSelect?.(null)}
                className="min-h-11 rounded-lg border border-white/10 px-3 text-sm font-semibold text-zinc-200 transition hover:bg-white/5"
              >
                Cancel
              </button>
              {!activity.targetPool?.length && firstAvailableDayIndex >= 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onSchedule(activity, firstAvailableDayIndex);
                    onSelect?.(null);
                  }}
                  className="min-h-11 rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-4 text-sm font-semibold text-emerald-100 transition hover:bg-emerald-500/20"
                >
                  Add to {DAY_LABELS[firstAvailableDayIndex]}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </article>
  );
}
