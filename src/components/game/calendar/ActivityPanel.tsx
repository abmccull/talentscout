"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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

const MATCHES_PER_PAGE = 8;

export interface MatchBrowseState {
  leagueId: string;
  query: string;
  page: number;
}

interface ActivityPanelProps {
  activities: Activity[];
  compact?: boolean;
  getGroundOptions?: (activity: Activity) => GroundSnapshot[];
  specialization: Specialization;
  canScheduleAt: (activity: Activity, dayIndex: number) => boolean;
  onSchedule: (activity: Activity, dayIndex: number) => void;
  matchBrowse: MatchBrowseState;
  allLeagues: ReadonlyArray<Pick<League, "id" | "name">>;
  fixtureLeagueById: Record<string, string>;
  onMatchBrowseChange: (browse: MatchBrowseState) => void;
  prepareMatchActivity: (activity: Activity) => Activity;
  getMatchTravelRestriction: (activity: Activity) => string | undefined;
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

const COMPACT_CATEGORY_LABELS: Record<ActivityCategory, string> = {
  scouting: "Scouting",
  networking: "Networking",
  recovery: "Rest & travel",
};

export function ActivityPanel({
  activities,
  compact = false,
  getGroundOptions,
  specialization,
  canScheduleAt,
  onSchedule,
  matchBrowse,
  allLeagues,
  fixtureLeagueById,
  onMatchBrowseChange,
  prepareMatchActivity,
  getMatchTravelRestriction,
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

  const matchLeagueById = useMemo(() => new Map(allLeagues.map(league => [league.id, league])), [allLeagues]);
  const availableMatchLeagues = useMemo(() => {
    const leagueIds = new Set<string>();
    for (const activity of enrichedActivities) {
      if (activity.type !== "attendMatch" || !activity.targetId) continue;
      const leagueId = fixtureLeagueById[activity.targetId];
      if (leagueId) leagueIds.add(leagueId);
    }
    return [...leagueIds].flatMap(id => {
      const league = matchLeagueById.get(id);
      return league ? [league] : [];
    });
  }, [enrichedActivities, fixtureLeagueById, matchLeagueById]);
  const selectedMatchLeague = availableMatchLeagues.find((league) => league.id === matchBrowse.leagueId);

  const grouped = useMemo(() => {
    const groups: Record<ActivityCategory, Activity[]> = {
      scouting: [],
      networking: [],
      recovery: [],
    };
    const query = matchBrowse.query.trim().toLocaleLowerCase();

    for (const activity of enrichedActivities) {
      if (activity.type === "attendMatch") {
        const leagueId = activity.targetId ? fixtureLeagueById[activity.targetId] : undefined;
        if (selectedMatchLeague && leagueId !== selectedMatchLeague.id) continue;
        const leagueName = leagueId ? matchLeagueById.get(leagueId)?.name : undefined;
        const searchable = `${activity.description ?? ""} ${leagueName ?? ""}`.toLocaleLowerCase();
        if (!searchable.includes(query)) continue;
      }

      groups[ACTIVITY_CATEGORIES[activity.type] ?? "scouting"].push(activity);
    }

    return groups;
  }, [enrichedActivities, fixtureLeagueById, matchBrowse.query, matchLeagueById, selectedMatchLeague]);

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
  const showMatchFilters = activeCategory === "scouting" && enrichedActivities.some(activity => activity.type === "attendMatch");
  const matches = activeActivities.filter(activity => activity.type === "attendMatch");
  const lastMatchPage = Math.max(0, Math.ceil(matches.length / MATCHES_PER_PAGE) - 1);
  const matchPage = Math.min(matchBrowse.page, lastMatchPage);
  const firstMatchIndex = matchPage * MATCHES_PER_PAGE;
  const lastMatchIndex = Math.min(matches.length, firstMatchIndex + MATCHES_PER_PAGE);
  const shownMatches = new Set(matches.slice(firstMatchIndex, lastMatchIndex));
  const shownActivities = activeActivities.filter(activity => activity.type !== "attendMatch" || shownMatches.has(activity));
  const changeBrowse = (filters: Partial<MatchBrowseState>) => onMatchBrowseChange({ ...matchBrowse, ...filters });
  const resultCount = `${matches.length} ${matches.length === 1 ? "match" : "matches"}`;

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
                title={compact ? label : undefined}
                aria-controls={`${opportunityId}-opportunity-panel-${category}`}
                className={`min-h-[44px] max-w-full gap-1.5 whitespace-normal rounded-lg border px-2.5 text-start text-sm font-semibold [overflow-wrap:anywhere] ${
                  selected
                    ? "border-[var(--primary)]/50 bg-[var(--surface-selected)] text-[var(--foreground)]"
                    : "border-[var(--border)] bg-[var(--surface-overlay)] text-quiet hover:bg-[var(--surface-interactive)]"
                }`}
              >
                <span className="min-w-0">{compact ? COMPACT_CATEGORY_LABELS[category] : label}</span>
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
          {(!compact || showMatchFilters) && <div className="mb-2 flex min-w-0 flex-wrap items-end gap-3">
            {!compact && <div>
              <h3 className="text-sm font-semibold text-[var(--foreground)]">
                {activeLabel}
              </h3>
              <p className="mt-1 text-sm text-quiet">{CATEGORY_HELP[activeCategory]}</p>
            </div>}

            {showMatchFilters && (
              <div className="w-full min-w-0 space-y-2">
                <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,8.5rem),1fr))]">
                  {availableMatchLeagues.length > 1 && (
                    <label className="min-w-0 text-meta font-medium text-quiet">
                      Match league
                      <select
                        value={selectedMatchLeague?.id ?? "all"}
                        onChange={event => changeBrowse({ leagueId: event.target.value, page: 0 })}
                        className="mt-1 block min-h-[44px] w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-overlay)] px-2 py-1 text-sm text-[var(--foreground)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                      >
                        <option value="all">All Leagues</option>
                        {availableMatchLeagues.map(league => (
                          <option key={league.id} value={league.id}>{league.name}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="min-w-0 text-meta font-medium text-quiet">
                    Search matches
                    <input
                      type="search"
                      value={matchBrowse.query}
                      onChange={event => changeBrowse({ query: event.target.value, page: 0 })}
                      placeholder="Club or league"
                      className="mt-1 block min-h-[44px] w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface-overlay)] px-2 py-1 text-sm text-[var(--foreground)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                    />
                  </label>
                </div>
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <p className="min-w-0 flex-[1_1_8rem] text-meta text-quiet [overflow-wrap:anywhere]" role="status">
                    {matches.length === 0 ? "No matches found" : lastMatchPage > 0
                      ? `Showing ${firstMatchIndex + 1}–${lastMatchIndex} of ${resultCount}`
                      : resultCount}
                    {selectedMatchLeague ? ` · ${selectedMatchLeague.name}` : " across all leagues"}
                  </p>
                  {lastMatchPage > 0 && (
                    <div role="group" aria-label="Match pages" className="flex max-w-full flex-wrap gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Previous matches"
                        aria-disabled={matchPage === 0}
                        className="size-[44px] aria-disabled:opacity-50"
                        onClick={() => { if (matchPage > 0) changeBrowse({ page: matchPage - 1 }); }}
                      >
                        <ChevronLeft aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Next matches"
                        aria-disabled={matchPage === lastMatchPage}
                        className="size-[44px] aria-disabled:opacity-50"
                        onClick={() => { if (matchPage < lastMatchPage) changeBrowse({ page: matchPage + 1 }); }}
                      >
                        <ChevronRight aria-hidden="true" />
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>}

          <div className="space-y-2">
            {shownActivities.map((activity) => {
              const key = activityPlanningKey(activity);
              const shownActivity = selectedActivityKey === key && selectedActivity ? selectedActivity
                : activity.type === "attendMatch" ? prepareMatchActivity(activity) : activity;
              return (
                <ActivityCard
                  key={key}
                  activity={shownActivity}
                  getGroundOptions={getGroundOptions}
                  canScheduleAt={canScheduleAt}
                  travelRestriction={getMatchTravelRestriction(shownActivity)}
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
