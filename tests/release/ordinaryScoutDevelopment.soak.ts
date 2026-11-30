import "fake-indexeddb/auto";
import { writeFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import type { Scout, ScoutSkill } from "@/engine/core/types";
import { useGameStore } from "@/stores/gameStore";
import { createAutonomousCareerTelemetry, driveAutonomousYouthCareerWeek } from "./autonomousYouthCareerDriver";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));

function skillTotals(scout: Scout): Record<string, number> {
  return Object.fromEntries(Object.entries(scout.skills).map(([skill, rating]) => [
    skill, 5 * (rating - 1) * rating + (scout.skillXp[skill as ScoutSkill] ?? 0),
  ]));
}

// Uses only established career APIs so the same observer can run against the pre-change commit.
describe.runIf(process.env.SCOUT_ORDINARY_DEVELOPMENT_OUTPUT)("ordinary work and scout skills", () => {
  it("records existing paid work, study and skills for unchanged career policies", async () => {
    const seed = "quality-balance-smoke-discovery-v1-01";
    const weeks = 12;
    const rows = [];
    for (const profile of ["cautious", "aggressive", "commercial"] as const) {
      const store = () => useGameStore.getState();
      await store().startNewGame({ scoutFirstName: "Release", scoutLastName: "Soak", scoutAge: 24,
        specialization: "youth", difficulty: "normal", worldSeed: seed, selectedCountries: ["england"],
        startingCountry: "england", nationality: "English", openingMode: "desk", originId: "academy-apprentice",
        flawId: "fragile-network", doctrineIds: ["evidence-first"],
        skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 } });
      const initial = store().gameState!;
      const startingXp = skillTotals(initial.scout);
      const driver = createAutonomousCareerTelemetry(profile);
      let studyDays = 0;
      let watchDays = 0;
      let firstSkillLevelWeek: number | null = null;
      for (let week = 1; week <= weeks; week++) {
        await driveAutonomousYouthCareerWeek(driver, { afterSchedule: () => {
          const { activities } = store().gameState!.schedule;
          studyDays += activities.filter(a => a?.type === "study").length;
          watchDays += activities.filter(a => a && ["schoolMatch", "grassrootsTournament", "streetFootball",
            "academyTrialDay", "youthFestival", "academyVisit", "youthTournament", "attendMatch"].includes(a.type)).length;
        } });
        const current = store().gameState!;
        if (firstSkillLevelWeek === null && Object.entries(current.scout.skills)
          .some(([skill, rating]) => rating > initial.scout.skills[skill as ScoutSkill])) firstSkillLevelWeek = week;
      }
      const final = store().gameState!;
      expect(final.currentWeek - initial.currentWeek).toBe(weeks);
      const tx = final.finances!.transactions;
      const cashIn = tx.filter(t => t.amount > 0 && t.kind !== "openingBalance").reduce((s, t) => s + t.amount, 0);
      const cashOut = tx.filter(t => t.amount < 0).reduce((s, t) => s - t.amount, 0);
      const payroll = tx.filter(t => t.referenceId?.startsWith("monthly-finance:") && t.referenceId.includes(":employee:"))
        .reduce((s, t) => s - t.amount, 0);
      expect(initial.finances!.balance + cashIn - cashOut).toBe(final.finances!.balance);
      rows.push({ profile, studyDays, watchDays, firstSkillLevelWeek, cashIn, cashOut, payroll,
        reports: Object.keys(final.reports).length, pitches: Object.keys(final.placementReports).length,
        acceptedPitches: Object.values(final.placementReports).filter(p => p.clubResponse === "accepted").length,
        placed: final.alumniRecords.length, finalBalance: final.finances!.balance,
        earnedSkillXp: Object.fromEntries(Object.entries(skillTotals(final.scout)).map(([skill, total]) => [skill, total - startingXp[skill]])) });
    }
    await writeFile(process.env.SCOUT_ORDINARY_DEVELOPMENT_OUTPUT!, JSON.stringify({ seed, weeks, rows }, null, 2) + "\n", { flag: "wx" });
  });
});
