import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";

import { ENGLAND_DATA } from "@/data/england";
import { getAvailableCountries, getCountryData } from "@/data";
import { getModdedCountryData, importGameData, resetModData, validateCountryData } from "@/lib/modLoader";
import { countryKeyFromNationality } from "@/lib/country";

function validCountry() {
  return {
    key: "testland",
    name: "Testland",
    leagues: [
      {
        id: "testland-first",
        name: "Testland First Division",
        shortName: "TFD",
        tier: 1,
        clubs: [
          {
            id: "testland-city",
            name: "Testland City",
            shortName: "TST",
            reputation: 55,
            scoutingPhilosophy: "academyFirst",
            youthAcademyRating: 12,
            budget: 5_000_000,
          },
        ],
      },
    ],
    nativeNamePool: {
      firstNames: ["Ari"],
      lastNames: ["Vale"],
    },
    foreignNamePools: {
      neighbour: {
        firstNames: ["Mika"],
        lastNames: ["Reed"],
      },
    },
    nationalitiesByTier: {
      1: [{ nationality: "Testland", weight: 1 }],
    },
  };
}

describe("custom country-data import boundary", () => {
  it("accepts a complete bounded country package", () => {
    expect(validateCountryData(validCountry(), "testland")).toBe(true);
    expect(validateCountryData(ENGLAND_DATA, "england")).toBe(true);
  });

  it("accepts every shipped country package that players can export and re-import", async () => {
    for (const key of getAvailableCountries()) {
      const country = await getCountryData(key);
      expect(validateCountryData(country, key), key).toBe(true);
      expect(countryKeyFromNationality(country.nativeNationality), key).toBe(key);
    }
  });

  it("restores the native demonym and keeps foreign names aligned when importing an older pack", async () => {
    const pool = { firstNames: ["Ari"], lastNames: ["Vale"] };
    const country = {
      ...validCountry(), key: "newzealand", name: "New Zealand", foreignNamePools: { SouthKorean: pool },
      nationalitiesByTier: { 1: [{ nationality: "NewZealander", weight: 90 }, { nationality: "SouthKorean", weight: 10 }] },
    };
    const file = new File([JSON.stringify({ newzealand: country })], "mod.json");
    try {
      expect(await importGameData(file)).toEqual({ imported: ["newzealand"], errors: [] });
      const loaded = await getModdedCountryData("newzealand");
      expect(loaded?.nativeNationality).toBe("New Zealander");
      expect(loaded?.nationalitiesByTier[1].map(entry => entry.nationality)).toEqual(["New Zealander", "South Korean"]);
      expect(loaded?.foreignNamePools["South Korean"]).toEqual(pool);
    } finally {
      await resetModData();
    }
  });

  it("rejects invalid explicit demonyms", () => {
    expect(validateCountryData({ ...validCountry(), nativeNationality: [] })).toBe(false);
    expect(validateCountryData({ ...validCountry(), nativeNationality: " " })).toBe(false);
  });

  it("rejects a mismatched outer key and incomplete name pools", () => {
    const country = validCountry();
    expect(validateCountryData(country, "lookalike")).toBe(false);
    expect(validateCountryData({
      ...country,
      nativeNamePool: {},
    }, "testland")).toBe(false);
  });

  it("rejects non-finite balance values and unknown philosophies", () => {
    const country = validCountry();
    expect(validateCountryData({
      ...country,
      leagues: [{
        ...country.leagues[0],
        clubs: [{ ...country.leagues[0].clubs[0], budget: Number.POSITIVE_INFINITY }],
      }],
    }, "testland")).toBe(false);
    expect(validateCountryData({
      ...country,
      leagues: [{
        ...country.leagues[0],
        clubs: [{ ...country.leagues[0].clubs[0], scoutingPhilosophy: "alwaysWins" }],
      }],
    }, "testland")).toBe(false);
  });

  it("rejects duplicate identifiers that would orphan world references", () => {
    const country = validCountry();
    const club = country.leagues[0].clubs[0];
    expect(validateCountryData({
      ...country,
      leagues: [{
        ...country.leagues[0],
        clubs: [club, { ...club }],
      }],
    }, "testland")).toBe(false);
  });
});
