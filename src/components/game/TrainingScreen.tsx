"use client";

import { useState } from "react";
import { useGameStore } from "@/stores/gameStore";
import { GameLayout } from "./GameLayout";
import { ScoutDevelopmentPanel } from "./career/ScoutDevelopmentPanel";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  BookOpen,
  CheckCircle,
  Lock,
  GraduationCap,
  Clock,
  DollarSign,
  ArrowUp,
} from "lucide-react";
import {
  COURSE_CATALOG,
  countScheduledStudySessions,
  getAvailableCourses,
  getCoursePlannerStatusModel,
  getCourseEffects,
  getCourseStudyProgress,
  hasRequiredCoursesForTier,
  type CoursePlannerStatusModel,
} from "@/engine/career/courses";
import type { Course, CourseEffect, CourseEnrollment } from "@/engine/core/types";
import { getSeasonLength } from "@/engine/core/gameDate";

// Category labels and tab keys
const CATEGORY_TABS = [
  { key: "scouting", label: "Scouting" },
  { key: "specialization", label: "Specialization" },
  { key: "business", label: "Business" },
] as const;

type CategoryKey = (typeof CATEGORY_TABS)[number]["key"];

function formatCurrency(n: number): string {
  if (n >= 1_000) return `£${(n / 1_000).toFixed(1)}K`;
  return `£${n.toLocaleString()}`;
}

function effectLabel(effect: CourseEffect): string {
  switch (effect.type) {
    case "reputationBonus":
      return `+${effect.value} Reputation`;
    case "skillBonus":
      return `+${effect.value} ${effect.target?.replace(/([A-Z])/g, " $1").trim() ?? "skill"}`;
    case "attributeBonus":
      return `+${effect.value} ${effect.target?.replace(/([A-Z])/g, " $1").trim() ?? "attribute"}`;
    case "tierGate":
      return `Required for Tier ${effect.target}`;
    case "perkUnlock":
      return `Unlocks: ${effect.target ?? "perk"}`;
    default:
      return `+${effect.value}`;
  }
}

export type TrainingCourseStatusModel = CoursePlannerStatusModel;

export function getTrainingCourseStatusModel(input: {
  activeCourse: Course | null | undefined;
  activeEnrollment: CourseEnrollment | null | undefined;
  currentWeek: number;
  currentSeason: number;
  scheduledStudySessions: number;
  seasonLength: number;
}): TrainingCourseStatusModel | null {
  const {
    activeCourse,
    activeEnrollment,
    currentWeek,
    currentSeason,
    scheduledStudySessions,
    seasonLength,
  } = input;
  if (!activeCourse || !activeEnrollment) return null;
  return getCoursePlannerStatusModel({
    activeEnrollment,
    courseDurationWeeks: activeCourse.durationWeeks,
    currentWeek,
    currentSeason,
    scheduledStudySessions,
    seasonLength,
  });
}

export function TrainingScreen() {
  const { gameState, enrollInCourse, setScreen } = useGameStore();
  const [activeTab, setActiveTab] = useState<CategoryKey>("scouting");

  if (!gameState?.finances) {
    return (
      <GameLayout>
        <section className="p-6">
          <h1 className="font-editorial text-3xl text-white">Training &amp; Courses</h1>
          <p className="mt-3 text-sm text-zinc-300">Course funding is unavailable for this career.</p>
          {gameState && <div className="mt-4"><ScoutDevelopmentPanel gameState={gameState} /></div>}
          <Button className="mt-6" variant="outline" onClick={() => setScreen("career")}>Back to Career</Button>
        </section>
      </GameLayout>
    );
  }

  const { finances, scout } = gameState;
  const completedCourses = finances.completedCourses ?? [];
  const activeEnrollment = finances.activeEnrollment;
  const availableCourses = getAvailableCourses(scout, completedCourses);
  const availableIds = new Set(availableCourses.map((c) => c.id));
  const educationBudgetAvailable = scout.careerPath === "club"
    && scout.employmentContract?.status !== "terminated"
    ? scout.employmentContract?.educationBudget ?? 0
    : 0;
  const personalCourseCost = (course: Course): number => Math.max(
    0,
    course.cost - educationBudgetAvailable,
  );

  // Active course info
  const activeCourse = activeEnrollment
    ? COURSE_CATALOG.find((c) => c.id === activeEnrollment.courseId)
    : null;
  const scheduledStudySessions = countScheduledStudySessions(gameState.schedule);
  const activeCourseProgress = activeEnrollment
    ? getCourseStudyProgress(activeEnrollment, {
      courseDurationWeeks: activeCourse?.durationWeeks,
      currentWeek: gameState.currentWeek,
      currentSeason: gameState.currentSeason,
      seasonLength: getSeasonLength(gameState.fixtures, gameState.currentSeason),
    })
    : null;
  const weeksElapsed = activeCourseProgress?.studyWeeksCompleted ?? 0;
  const totalWeeks = activeCourseProgress?.requiredStudyWeeks ?? activeCourse?.durationWeeks ?? 1;
  const activeCourseStatus = getTrainingCourseStatusModel({
    activeCourse,
    activeEnrollment,
    currentWeek: gameState.currentWeek,
    currentSeason: gameState.currentSeason,
    scheduledStudySessions,
    seasonLength: getSeasonLength(gameState.fixtures, gameState.currentSeason),
  });

  // Completed course effects
  const completedEffects = getCourseEffects(completedCourses);

  // Filter catalog by active tab
  const catalogCourses = COURSE_CATALOG.filter((c) => c.category === activeTab);

  const canEnroll = (course: Course): boolean => {
    if (activeEnrollment) return false;
    if (completedCourses.includes(course.id)) return false;
    if (!availableIds.has(course.id)) return false;
    if (finances.balance < personalCourseCost(course)) return false;
    return true;
  };

  const getLockedReason = (course: Course): string | null => {
    if (completedCourses.includes(course.id)) return null; // completed, not locked
    if (activeEnrollment) return "Already enrolled in a course";
    if (course.minTier > scout.careerTier) return `Requires Tier ${course.minTier}`;
    const unmetPrereqs = course.prerequisites.filter(
      (p) => !completedCourses.includes(p),
    );
    if (unmetPrereqs.length > 0) {
      const names = unmetPrereqs
        .map((id) => COURSE_CATALOG.find((c) => c.id === id)?.name ?? id)
        .join(", ");
      return `Prerequisite: ${names}`;
    }
    if (finances.balance < personalCourseCost(course)) return "Insufficient funds";
    return null;
  };

  return (
    <GameLayout>
      <div className="relative min-h-full p-4 sm:p-6">

        <div className="relative z-10 space-y-6">
        <div>
          <h1 className="font-editorial text-3xl text-white">Training &amp; Courses</h1>
          <p className="text-sm text-zinc-400">
            Enroll in courses to earn qualifications and unlock career progression
          </p>
        </div>

        <ScoutDevelopmentPanel gameState={gameState} />

        {/* Active Course */}
        {activeCourse && activeEnrollment && activeCourseStatus && (
          <Card className="border-emerald-500/30 bg-emerald-500/5" data-tutorial-id="training-progress">
            <CardHeader className="pb-3">
              <div className="flex items-start justify-between gap-3">
                <CardTitle as="h2" className="flex items-center gap-2 text-sm">
                  <BookOpen size={14} className="text-emerald-400" />
                  Active Course
                </CardTitle>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 border-white/10 bg-white/5 text-xs text-zinc-200 hover:bg-white/10"
                  onClick={() => setScreen("calendar")}
                >
                  Open Planner
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-white">
                  {activeCourse.name}
                </span>
                <span className="text-xs text-zinc-400">
                  {activeCourseStatus.progressLabel}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800 mb-2">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${activeCourseStatus.progressPct}%` }}
                />
              </div>
              <div className="grid gap-2 text-xs text-zinc-300 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-md border border-white/10 bg-black/20 px-3 py-2">
                  <div className="text-[10px] uppercase tracking-[0.2em] text-zinc-500">Planner</div>
                  <div className="mt-1 font-medium text-white">
                    {activeCourseStatus.scheduledStudySessions} study session{activeCourseStatus.scheduledStudySessions === 1 ? "" : "s"} scheduled
                  </div>
                </div>
                <div className="rounded-md border border-white/10 bg-black/20 px-3 py-2">
                  <div className="text-[10px] uppercase tracking-[0.2em] text-zinc-500">Pace</div>
                  <div className="mt-1 font-medium text-white">
                    {activeCourseStatus.paceLabel}
                  </div>
                  <div className="mt-1 text-[11px] text-zinc-400">
                    {activeCourseStatus.studyWeeksPlanned} study week{activeCourseStatus.studyWeeksPlanned === 1 ? "" : "s"} planned this cycle
                  </div>
                </div>
                <div className="rounded-md border border-white/10 bg-black/20 px-3 py-2">
                  <div className="text-[10px] uppercase tracking-[0.2em] text-zinc-500">Workload</div>
                  <div className="mt-1 font-medium text-white">
                    {activeCourseStatus.workloadLabel}
                  </div>
                </div>
                <div className="rounded-md border border-white/10 bg-black/20 px-3 py-2">
                  <div className="text-[10px] uppercase tracking-[0.2em] text-zinc-500">Forecast</div>
                  <div className="mt-1 font-medium text-white">
                    {activeCourseStatus.projectedCompletionLabel}
                  </div>
                </div>
              </div>
              <p className={`text-xs ${activeCourseStatus.scheduledStudySessions > 0 ? "text-emerald-300" : "text-amber-200"}`}>
                {activeCourseStatus.guidance}
              </p>
              {educationBudgetAvailable > 0 && scout.careerPath === "club" && (
                <p className="text-xs text-sky-200/80">
                  Employer support available: up to {formatCurrency(educationBudgetAvailable)} of club education budget can cover fees, but study time still has to be scheduled in the Planner.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {activeCourse.effects.map((e, i) => (
                  <span
                    key={i}
                    className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-400"
                  >
                    {effectLabel(e)}
                  </span>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        <div className={`grid grid-cols-1 gap-6 ${completedCourses.length > 0 ? "lg:grid-cols-3" : ""}`}>
          {/* Course Catalog */}
          <div className={`order-1 ${completedCourses.length > 0 ? "lg:col-span-2" : ""}`} data-tutorial-id="training-courses">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle as="h2" className="flex items-center gap-2 text-sm">
                  <GraduationCap size={14} className="text-amber-400" />
                  Course Catalog
                </CardTitle>
              </CardHeader>
              <CardContent>
                {/* Category tabs */}
                <div className="flex gap-1 mb-4">
                  {CATEGORY_TABS.map((tab) => (
                    <button
                      key={tab.key}
                      onClick={() => setActiveTab(tab.key)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                        activeTab === tab.key
                          ? "bg-emerald-500/20 text-emerald-400"
                          : "text-[var(--muted-foreground)] hover:text-zinc-100 hover:bg-zinc-800"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {/* Course cards */}
                <div className="space-y-3">
                  {catalogCourses.map((course) => {
                    const isCompleted = completedCourses.includes(course.id);
                    const isActive =
                      activeEnrollment?.courseId === course.id;
                    const lockedReason = getLockedReason(course);
                    const isLocked = !isCompleted && !isActive && lockedReason !== null;
                    const enrollable = canEnroll(course);
                    const hasTierGate = course.effects.some(
                      (e) => e.type === "tierGate",
                    );
                    const employerFunding = Math.min(course.cost, educationBudgetAvailable);
                    const personalCost = course.cost - employerFunding;

                    return (
                      <div
                        key={course.id}
                        className={`rounded-lg border px-4 py-3 ${
                          isCompleted
                            ? "border-emerald-500/20 bg-emerald-500/5"
                            : isActive
                              ? "border-emerald-500/30 bg-emerald-500/10"
                              : isLocked
                                ? "border-zinc-800 bg-zinc-900/50"
                                : "border-zinc-700 bg-zinc-900"
                        }`}
                      >
                        <div className="flex items-start justify-between mb-1">
                          <div className="flex items-center gap-2">
                            {isCompleted ? (
                              <CheckCircle
                                size={14}
                                className="text-emerald-400 shrink-0 mt-0.5"
                              />
                            ) : isLocked ? (
                              <Lock
                                size={14}
                                className="text-zinc-400 shrink-0 mt-0.5"
                              />
                            ) : (
                              <BookOpen
                                size={14}
                                className="text-amber-400 shrink-0 mt-0.5"
                              />
                            )}
                            <span
                              className="text-sm font-medium text-[var(--foreground)]"
                            >
                              {course.name}
                            </span>
                          </div>
                          {hasTierGate && !isCompleted && (
                            <Badge variant="warning" className="text-[10px] shrink-0">
                              <ArrowUp size={10} className="mr-0.5" />
                              Tier Gate
                            </Badge>
                          )}
                        </div>

                        <p className="text-xs text-zinc-400 mb-2 ml-6">
                          {course.description}
                        </p>

                        <div className="ml-6 flex flex-wrap items-center gap-3 text-[11px] text-zinc-400 mb-2">
                          <span className="flex items-center gap-1">
                            <DollarSign size={10} />
                            {formatCurrency(course.cost)}
                          </span>
                          {employerFunding > 0 && (
                            <span className="text-emerald-400">
                              Club covers {formatCurrency(employerFunding)}
                            </span>
                          )}
                          <span className="flex items-center gap-1">
                            <Clock size={10} />
                            {course.durationWeeks} weeks
                          </span>
                          <span>Tier {course.minTier}+</span>
                        </div>

                        {/* Effects */}
                        <div className="ml-6 flex flex-wrap gap-1.5 mb-2">
                          {course.effects.map((e, i) => (
                            <span
                              key={i}
                              className={`rounded-full px-2 py-0.5 text-[10px] ${
                                e.type === "tierGate"
                                  ? "bg-amber-500/10 text-amber-400"
                                  : "bg-zinc-800 text-zinc-400"
                              }`}
                            >
                              {effectLabel(e)}
                            </span>
                          ))}
                        </div>

                        {/* Prerequisites */}
                        {course.prerequisites.length > 0 && !isLocked && (
                          <div className="ml-6 mb-2 text-[10px]">
                            <span className="text-zinc-400">Prerequisites: </span>
                            {course.prerequisites.map((pid, i) => {
                              const met = completedCourses.includes(pid);
                              const pName =
                                COURSE_CATALOG.find((c) => c.id === pid)?.name ??
                                pid;
                              return (
                                <span key={pid}>
                                  {i > 0 && ", "}
                                  <span
                                    className={
                                      met ? "text-emerald-400" : "text-red-400"
                                    }
                                  >
                                    {pName} {met ? "\u2713" : "\u2717"}
                                  </span>
                                </span>
                              );
                            })}
                          </div>
                        )}

                        {/* Actions */}
                        <div className="ml-6">
                          {isCompleted ? (
                            <span className="text-[11px] text-emerald-400 font-medium">
                              Completed
                            </span>
                          ) : isActive ? (
                            <span className="text-[11px] text-emerald-400 font-medium">
                              In Progress — {weeksElapsed}/{totalWeeks} study weeks banked
                            </span>
                          ) : isLocked ? (
                            <span className="text-[11px] text-zinc-400">
                              {lockedReason}
                            </span>
                          ) : (
                            <Button
                              size="sm"
                              disabled={!enrollable}
                              onClick={() => enrollInCourse(course.id)}
                              className="h-7 text-xs"
                            >
                              Enroll — {personalCost > 0 ? formatCurrency(personalCost) : "Club funded"}
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Qualifications follow the actionable catalog in mobile reading order. */}
          {completedCourses.length > 0 && (
          <Card className="order-2">
            <CardHeader className="pb-3">
              <CardTitle as="h2" className="flex items-center gap-2 text-sm">
                <CheckCircle size={14} className="text-emerald-400" />
                Completed ({completedCourses.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {completedCourses.map((id) => {
                  const course = COURSE_CATALOG.find((c) => c.id === id);
                  if (!course) return null;
                  return (
                    <div
                      key={id}
                      className="rounded-md border border-emerald-500/20 bg-emerald-500/5 px-3 py-2"
                    >
                      <div className="flex items-center gap-2 text-xs">
                        <CheckCircle
                          size={12}
                          className="text-emerald-400 shrink-0"
                        />
                        <span className="text-zinc-300 font-medium">
                          {course.name}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {course.effects.map((e, i) => (
                          <span
                            key={i}
                            className="text-[10px] text-emerald-500/70"
                          >
                            {effectLabel(e)}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}

              {/* Tier readiness */}
              {[4, 5].map((tier) => {
                const ready = hasRequiredCoursesForTier(
                  completedCourses,
                  tier as 1 | 2 | 3 | 4 | 5,
                );
                return (
                  <div
                    key={tier}
                    className={`flex items-center justify-between rounded px-2 py-1 text-[11px] ${
                      ready
                        ? "bg-emerald-500/10 text-emerald-400"
                        : "bg-zinc-800 text-zinc-500"
                    }`}
                  >
                    <span>Tier {tier} Qualification</span>
                    <span>{ready ? "Ready" : "Not met"}</span>
                  </div>
                );
              })}
            </CardContent>
          </Card>
          )}

        </div>
        </div>
      </div>
    </GameLayout>
  );
}
