// Telemetry dimensions are shared by the renderer and the release evidence checker.
const screens = new Set([
  "mainMenu", "newGame", "dashboard", "calendar", "match", "observation", "openingDiscovery",
  "matchSummary", "playerProfile", "playerDatabase", "reportWriter", "reportHistory", "career",
  "network", "settings", "inbox", "npcManagement", "internationalView", "discoveries", "leaderboard",
  "analytics", "performance", "fixtureBrowser", "youthScouting", "alumniDashboard", "finances",
  "handbook", "futureRoadmap", "achievements", "scenarioSelect", "hallOfFame", "demoEnd", "equipment",
  "agency", "weekSimulation", "training", "rivals", "reportComparison", "negotiation", "seasonAwards", "freeAgents",
]);

export function isDiagnosticTag(key, value) {
  if (typeof value !== "string") return false;
  switch (key) {
    case "runtime": return value === "renderer";
    case "screen": return screens.has(value);
    case "week": return /^[1-9]\d?$/.test(value) && Number(value) <= 60;
    case "season": return /^[1-9]\d{0,3}$/.test(value);
    case "specialization": return ["youth", "firstTeam", "regional", "data"].includes(value);
    case "workerRoute": return ["worker", "main-thread-fallback"].includes(value);
    case "errorCode": return ["QuotaExceededError", "DataCloneError", "InvalidStateError", "SaveMigrationError"].includes(value);
    default: return false;
  }
}

export function isSourceMapId(value) {
  return typeof value === "string" && /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
}
