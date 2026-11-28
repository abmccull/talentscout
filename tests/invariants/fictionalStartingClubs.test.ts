import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { getCountryData, getCountryOptions } from "@/data";
import { loadStartingClubGroups } from "@/components/game/NewGameScreen";
import { importGameData, resetModData } from "@/lib/modLoader";

describe("starting clubs and regional player names", () => {
  it("uses the selected core countries' top flights and excludes talent-only destinations", async () => {
    const keys = getCountryOptions().map(({ key }) => key);
    const groups = await loadStartingClubGroups([...keys, "japan"]);
    expect(groups.japan).toEqual([]);
    for (const key of keys) {
      const country = await getCountryData(key);
      expect(groups[key]).toEqual(country.leagues.filter(({ tier }) => tier === 1)
        .flatMap(({ clubs }) => clubs.map(({ id, name }) => ({ id, name }))));
      expect(groups[key].length).toBeGreaterThan(0);
      for (const entries of Object.values(country.nationalitiesByTier)) {
        for (const { nationality } of entries) {
          const names = nationality === country.nativeNationality
            ? country.nativeNamePool
            : country.foreignNamePools[nationality];
          expect(names?.firstNames.length, nationality).toBeGreaterThan(0);
          expect(names?.lastNames.length, nationality).toBeGreaterThan(0);
        }
      }
    }
  });

  it("shows the imported club's own ID and name and restores the shipped choice after reset", async () => {
    const england = await getCountryData("england");
    const league = england.leagues.find(({ tier }) => tier === 1)!;
    const replacement = { ...league.clubs[0], id: "club-picker-mod", name: "Quarry Lane Athletic" };
    const mod = new File([JSON.stringify({
      england: { ...england, leagues: [{ ...league, clubs: [replacement] }] },
    })], "club-start.json");
    try {
      expect(await importGameData(mod)).toEqual({ imported: ["england"], errors: [] });
      expect(await loadStartingClubGroups(["england"])).toEqual({
        england: [{ id: replacement.id, name: replacement.name }],
      });
    } finally {
      await resetModData();
    }
    const restored = await loadStartingClubGroups(["england"]);
    expect(restored.england).toContainEqual({ id: league.clubs[0].id, name: league.clubs[0].name });
  });
});
