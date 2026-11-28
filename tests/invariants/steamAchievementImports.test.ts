import { describe, expect, it } from "vitest";
import { ACHIEVEMENTS } from "@/lib/achievements";
import { STEAM_ACHIEVEMENT_MAP } from "@/lib/steam/achievementMap";
import { YOUTH_EARLY_ACCESS_UNAVAILABLE_ACHIEVEMENT_IDS } from "@/stores/gameScreenScope";
import {
  auditSteamAchievementImports,
  renderSteamAchievementImportVdf,
} from "../../scripts/lib/steamAchievementImports.mjs";

const normalizeLineEndings = (value: string): string => value.replace(/\r\n/g, "\n");

describe("Steam achievement import scope", () => {
  it("keeps the audited Steam scope aligned with the reserved runtime IDs", () => {
    const report = auditSteamAchievementImports();

    expect(report.failures).toEqual([]);
    const ids = ACHIEVEMENTS.map((definition) => definition.id).sort();
    const reserved = YOUTH_EARLY_ACCESS_UNAVAILABLE_ACHIEVEMENT_IDS.size;
    expect([...report.manifest.youthEarlyAccessAchievementIds, ...report.manifest.futureBuildOnlyAchievementIds].sort()).toEqual(ids);
    expect(Object.keys(STEAM_ACHIEVEMENT_MAP).sort()).toEqual(ids);
    for (const entry of report.fullGameEntries) {
      const definition = ACHIEVEMENTS.find((achievement) => achievement.id === entry.id)!;
      expect(entry).toMatchObject({
        name: definition.name, description: definition.description,
        hidden: definition.hidden ?? false, steamApiName: STEAM_ACHIEVEMENT_MAP[entry.id],
      });
    }
    expect(report.manifest.youthEarlyAccessAchievementIds).toContain("alumni-international");
    expect(report.manifest.futureBuildOnlyAchievementIds).toContain("survived-firing");
    expect(report.counts).toEqual({
      youthEarlyAccess: ids.length - reserved,
      futureBuildOnly: reserved,
      auditedSteamScope: ids.length,
      fullGameImportVdf: ids.length,
    });
    expect(report.codeReservedIds).toEqual(
      report.manifest.futureBuildOnlyAchievementIds,
    );
  });

  it("renders both checked-in Steam import files deterministically", () => {
    const report = auditSteamAchievementImports();
    if (
      report.currentFullGameImportSource === null ||
      report.currentYouthImportSource === null
    ) {
      throw new Error("Checked-in Steam achievement import files are required.");
    }

    expect(normalizeLineEndings(report.generatedFullGameImportVdf)).toBe(
      normalizeLineEndings(report.currentFullGameImportSource),
    );
    expect(normalizeLineEndings(report.generatedYouthImportVdf)).toBe(
      normalizeLineEndings(report.currentYouthImportSource),
    );
    expect(renderSteamAchievementImportVdf(report.fullGameEntries)).toBe(
      report.generatedFullGameImportVdf,
    );
    expect(renderSteamAchievementImportVdf(report.youthEntries)).toBe(
      report.generatedYouthImportVdf,
    );
  });

  it("keeps both Steam import files free of missing, extra, or duplicate API names", () => {
    const report = auditSteamAchievementImports();

    expect(report.fullGameImportAudit).toMatchObject({
      expectedCount: ACHIEVEMENTS.length,
      currentCount: ACHIEVEMENTS.length,
      missing: [],
      extra: [],
      duplicates: [],
    });
    expect(report.youthImportAudit).toMatchObject({
      expectedCount: ACHIEVEMENTS.length - YOUTH_EARLY_ACCESS_UNAVAILABLE_ACHIEVEMENT_IDS.size,
      currentCount: ACHIEVEMENTS.length - YOUTH_EARLY_ACCESS_UNAVAILABLE_ACHIEVEMENT_IDS.size,
      missing: [],
      extra: [],
      duplicates: [],
    });
  });
});
