"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Activity, League, Specialization } from "@/engine/core/types";
import {
  ACTIVITY_CATEGORIES,
  ACTIVITY_CATEGORY_CONFIG,
  SPECIALIZATION_THEMES,
  type ActivityCategory,
} from "@/engine/core/activityMetadata";
import type { GroundSnapshot } from "@/engine/world/observationGroundTypes";
import { ActivityCard } from "./ActivityCard";
import { activityPlanningKey } from "./activityPlanning";

interface ActivityPanelProps {
  activities: Activity[];
  compact?: boolean;
  getGroundOptions?: (activity: Activity) => GroundSnapshot[];
  specialization: Specialization;
  canScheduleAt: (activity: Activity, dayIndex: number) => boolean;
  onSchedule: (activity: Activity, dayIndex: number) => void;
  leagueFilter: string;
  allLeagues: League[];
  fixtureLeagueById: Record<string, string>;
  onLeagueFilterChange: (leagueId: string) => void;
  resolveClubName: (id: string) => string;
  highlightTargetId?: string;
  selectedActivity?: Activity | null;
  onSelectActivity?: (activity: Activity | null) => void;
  openDayCount: number;
}

const CATEGORY_HELP: Record<ActivityCategory, string> = {
  scouting: "Where you gather evidence and decide who deserves the next look.",
  networking: "Private intel, background context, and future access to better leads.",
  recovery: "Protect your judgment, travel cleanly, and improve your own craft.",
};

export function ActivityPanel({
  activities,
  compact = false,
  getGroundOptions,
  specialization,
  canScheduleAt,
  onSchedule,
  leagueFilter,
  allLeagues,
  fixtureLeagueById,
  onLeagueFilterChange,
  resolveClubName,
  highlightTargetId,
  selectedActivity,
  onSelectActivity,
  openDayCount,
}: ActivityPanelProps) {
  const theme = SPECIALIZATION_THEMES[specialization];
  const opportunityId = useId();
  const [activeCategory, setActiveCategory] = useState<ActivityCategory>("scouting");

  const enrichedActivities = useMemo(() => {
    return activities.map((activity) => {
      if (activity.type !== "attendMatch" || !activity.description) return activity;

      const match = activity.description.match(/^Attend match: (.+?) vs (.+)$/);
      if (!match) return activity;

      const homeName = resolveClubName(match[1]) || match[1];
      const awayName = resolveClubName(match[2]) || match[2];
      return { ...activity, description: `${homeName} vs ${awayName}` };
    });
  }, [activities, resolveClubName]);

  const availableMatchLeagues = useMemo(() => {
    const leagueIds = new Set<string>();

    for (const activity of enrichedActivities) {
      if (activity.type !== "attendMatch") continue;
      const leagueId = activity.targetId ? fixtureLeagueById[activity.targetId] : undefined;
      if (leagueId) leagueIds.add(leagueId);
    }

    return allLeagues.filter((league) => leagueIds.has(league.id));
  }, [allLeagues, enrichedActivities, fixtureLeagueById]);

  const selectedMatchLeague = availableMatchLeagues.find((league) => league.id === leagueFilter);

  const grouped = useMemo(() => {
    const groups: Record<ActivityCategory, Activity[]> = {
      scouting: [],
      networking: [],
      recovery: [],
    };

    for (const activity of enrichedActivities) {
      const category = ACTIVITY_CATEGORIES[activity.type] ?? "scouting";

      if (activity.type === "attendMatch" && selectedMatchLeague) {
        const fixtureLeagueId = activity.targetId
          ? fixtureLeagueById[activity.targetId]
          : undefined;

        if (fixtureLeagueId !== selectedMatchLeague.id) {
          continue;
        }
      }

      groups[category].push(activity);
    }

    return groups;
  }, [enrichedActivities, fixtureLeagueById, selectedMatchLeague]);

  const sortedGrouped = useMemo(() => {
    if (!highlightTargetId) return grouped;

    const result = { ...grouped };

    const matchesHighlight = (activity: Activity) =>
      activity.targetId === highlightTargetId ||
      activity.targetPool?.some((target) => target.id === highlightTargetId) === true;

    for (const category of Object.keys(result) as ActivityCategory[]) {
      result[category] = [...result[category]].sort((a, b) => {
        const aMatch = matchesHighlight(a) ? 0 : 1;
        const bMatch = matchesHighlight(b) ? 0 : 1;
        return aMatch - bMatch;
      });
    }

    return result;
  }, [grouped, highlightTargetId]);

  const sortedCategories = useMemo(() => {
    return (Object.keys(ACTIVITY_CATEGORY_CONFIG) as ActivityCategory[])
      .sort(
        (a, b) => ACTIVITY_CATEGORY_CONFIG[a].order - ACTIVITY_CATEGORY_CONFIG[b].order,
      )
      .filter((category) => sortedGrouped[category].length > 0);
  }, [sortedGrouped]);

  useEffect(() => {
    if (sortedCategories.includes(activeCategory)) return;
    setActiveCategory(sortedCategories[0] ?? "scouting");
  }, [activeCategory, sortedCategories]);

  useEffect(() => {
    if (!selectedActivity) return;
    setActiveCategory(ACTIVITY_CATEGORIES[selectedActivity.type] ?? "scouting");
  }, [selectedActivity]);

  const selectedActivityKey = selectedActivity
    ? activityPlanningKey(selectedActivity)
    : null;
  const activeActivities = sortedGrouped[activeCategory] ?? [];
  const activeConfig = ACTIVITY_CATEGORY_CONFIG[activeCategory];
  const activeLabel = activeConfig.specLabel?.[specialization] ?? activeConfig.label;
  const showMatchLeagueFilter = activeCategory === "scouting" && availableMatchLeagues.length > 1;
  const visibleMatchCount = activeActivities.filter((activity) => activity.type === "attendMatch").length;

  return (
    <Tabs
      defaultValue="scouting"
      value={activeCategory}
      onValueChange={(value) => setActiveCategory(value as ActivityCategory)}
      className={compact ? undefined : "rounded-xl border border-[var(--border)] bg-[var(--surface)]"}
    >
      <CardHeader className={compact ? "p-0 pb-2" : "space-y-3 p-4 pb-3"}>
        {!compact && <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-lg text-white">Opportunity Board</CardTitle>
              <Badge variant="secondary" className="border-white/10 bg-white/5 text-zinc-200">
                {activities.length} live
              </Badge>
            </div>
            <p className="mt-1 text-sm text-zinc-400">
              Compare the cost, choose one opportunity, then commit it to the sticky itinerary.
            </p>
          </div>
          <div
            className={`inline-flex min-h-9 items-center gap-2 self-start rounded-full border px-3 py-1.5 text-xs font-medium ${theme.bgClass} ${theme.textClass} ${theme.borderClass}`}
          >
            {theme.label}
          </div>
        </div>}

        <TabsList
          aria-label="Opportunity categories"
          className="flex h-auto min-w-0 flex-wrap justify-start gap-1.5 bg-transparent p-0"
        >
          {sortedCategories.map((category) => {
            const config = ACTIVITY_CATEGORY_CONFIG[category];
            const label = config.specLabel?.[specialization] ?? config.label;
            const selected = category === activeCategory;
            return (
              <TabsTrigger
                key={category}
                value={category}
                id={`${opportunityId}-opportunity-tab-${category}`}
                type="button"
                aria-controls={`${opportunityId}-opportunity-panel-${category}`}
                className={`min-h-[44px] max-w-full gap-1.5 whitespace-normal rounded-lg border px-2.5 text-start text-sm font-semibold [overflow-wrap:anywhere] ${
                  selected
                    ? "border-[var(--primary)]/50 bg-[var(--surface-selected)] text-[var(--foreground)]"
                    : "border-[var(--border)] bg-[var(--surface-overlay)] text-quiet hover:bg-[var(--surface-interactive)]"
                }`}
              >
                <span className="min-w-0">{label}</span>
                <span className="shrink-0 text-meta text-quiet">{sortedGrouped[category].length}</span>
              </TabsTrigger>
            );
          })}
        </TabsList>
      </CardHeader>

      <CardContent className={compact ? "p-0 pt-1" : "p-4 pt-1"}>
        {sortedCategories.filter((category) => category !== activeCategory).map((category) => (
          <section
            key={category}
            id={`${opportunityId}-opportunity-panel-${category}`}
            role="tabpanel"
            aria-labelledby={`${opportunityId}-opportunity-tab-${category}`}
            hidden
          />
        ))}
        <section
          id={`${opportunityId}-opportunity-panel-${activeCategory}`}
          role="tabpanel"
          aria-labelledby={`${opportunityId}-opportunity-tab-${activeCategory}`}
        >
          {(!compact || showMatchLeagueFilter) && <div className="mb-3 flex min-w-0 flex-wrap items-end gap-3">
            {!compact && <div>
              <h3 className="text-sm font-semibold text-[var(--foreground)]">
                {activeLabel}
              </h3>
              <p className="mt-1 text-sm text-quiet">{CATEGORY_HELP[activeCategory]}</p>
            </div>}

            {showMatchLeagueFilter && (
              <div className="w-full min-w-0">
                <label className="block text-meta font-medium text-quiet">
                  Match league
                  <select
                    value={selectedMatchLeague?.id ?? "all"}
                    onChange={(event) => onLeagueFilterChange(event.target.value)}
                    className="mt-1 block min-h-[44px] w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-overlay)] px-2 py-1 text-sm text-[var(--foreground)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                  >
                    <option value="all">All Leagues</option>
                    {availableMatchLeagues.map((league) => (
                      <option key={league.id} value={league.id}>
                        {league.name}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="mt-1 text-meta text-quiet [overflow-wrap:anywhere]" role="status">
                  {visibleMatchCount} {visibleMatchCount === 1 ? "match" : "matches"}
                  {selectedMatchLeague ? ` · ${selectedMatchLeague.name}` : " across all leagues"}
                </p>
              </div>
            )}
          </div>}

          <div className="space-y-2">
            {activeActivities.map((activity) => {
              const key = activityPlanningKey(activity);
              return (
                <ActivityCard
                  key={key}
                  activity={selectedActivityKey === key && selectedActivity ? selectedActivity : activity}
                  getGroundOptions={getGroundOptions}
                  canScheduleAt={canScheduleAt}
                  onSchedule={onSchedule}
                  highlighted={
                    !!highlightTargetId &&
                    (activity.targetId === highlightTargetId ||
                      activity.targetPool?.some((target) => target.id === highlightTargetId) === true)
                  }
                  isSelected={selectedActivityKey === key}
                  onSelect={onSelectActivity}
                  openDayCount={openDayCount}
                />
              );
            })}
          </div>
        </section>
      </CardContent>
    </Tabs>
  );
}
