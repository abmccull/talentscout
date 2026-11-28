import { YOUTH_EARLY_ACCESS_SCREEN_SCOPE } from "@/stores/gameScreenScope";

type DiagnosticContext = {
  screen?: string;
  week?: number;
  season?: number;
  specialization?: string;
  workerRoute?: string | null;
};

let current: DiagnosticContext = {};

export function setRendererDiagnosticContext(context: DiagnosticContext): void {
  current = context;
}

export function rendererDiagnosticTags(code?: unknown): Record<string, string> {
  const tags: Record<string, string> = { runtime: "renderer" };
  const { screen, week, season, specialization, workerRoute } = current;
  if (screen && Object.hasOwn(YOUTH_EARLY_ACCESS_SCREEN_SCOPE, screen)) tags.screen = screen;
  if (week && Number.isSafeInteger(week) && week > 0 && week <= 60) tags.week = String(week);
  if (season && Number.isSafeInteger(season) && season > 0 && season <= 9999) tags.season = String(season);
  if (specialization && ["youth", "firstTeam", "regional", "data"].includes(specialization)) tags.specialization = specialization;
  if (workerRoute === "worker" || workerRoute === "main-thread-fallback") tags.workerRoute = workerRoute;
  if (code === "QuotaExceededError" || code === "DataCloneError" || code === "InvalidStateError" || code === "SaveMigrationError") tags.errorCode = code;
  return tags;
}
