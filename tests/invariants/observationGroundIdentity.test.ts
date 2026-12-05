import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { getCountryData } from "@/data";
import { generateSubRegions } from "@/engine/youth/generation";
import { getCountryDisplayName, SHIPPED_COUNTRY_KEYS } from "@/lib/country";
import { getClubGroundHome } from "@/engine/world/observationClubGrounds";
import {
  bookTournamentGround, createTournamentGroundAssignment, getGroundClubId, listObservationGrounds, resolveGroundBooking,
  type GroundBookingInput, type GroundSetting,
} from "@/engine/world/observationGrounds";

const booking: GroundBookingInput = { country: "england", setting: "academy", seed: "fixture-18", season: 1, week: 8, day: 2 };
const settings: GroundSetting[] = ["training", "academy", "tournament", "street", "park", "grassroots", "futsal"];

describe("persistent scouting grounds", () => {
  it("covers every country, each generated subregion, and every shipped club with an explicit home", async () => {
    let clubs = 0;
    for (const country of SHIPPED_COUNTRY_KEYS) {
      const academic = listObservationGrounds({ ...booking, country });
      expect(new Set(academic.map(g => g.groundId)).size).toBeGreaterThanOrEqual(2);
      expect(new Set(listObservationGrounds({ ...booking, country, setting: "park" }).map(g => g.groundId)).size).toBeGreaterThanOrEqual(2);
      for (const region of generateSubRegions(getCountryDisplayName(country))) {
        const places = academic.filter(g => g.subRegionId === region.id);
        expect(places.length, region.id).toBeGreaterThanOrEqual(2);
        expect(places.every(site => site.subRegionName === region.name)).toBe(true);
        expect(resolveGroundBooking({ ...booking, country, subRegionName: region.id }).subRegionId).toBe(region.id);
      }
      const data = await getCountryData(country);
      for (const club of data.leagues.flatMap(league => league.clubs)) {
        const home = getClubGroundHome(club.id);
        expect(home, club.name).toBeDefined();
        const host = resolveGroundBooking({ ...booking, country, clubId: club.id });
        expect(host.country).toBe(home!.country);
        expect(host.groundId).toBe(`ground/${home!.country}/${home!.district}/${home!.groundKey}`);
        expect(getGroundClubId(host)).toBeDefined();
        clubs++;
      }
    }
    expect(clubs).toBe(484);
  });
  it("names two recognisably different street facilities in London and São Paulo", () => {
    const london = listObservationGrounds({ ...booking, country: "england", subRegionName: "London", setting: "street" });
    const paulista = listObservationGrounds({ ...booking, country: "brazil", subRegionName: "São Paulo", setting: "street" });
    expect(london.map(g => g.groundName)).toEqual(["Mill Arch Cage", "Laundry Yard Court"]);
    expect(paulista.map(g => g.groundName)).toEqual(["Quadra dos Galpões", "Quadra da Rampa"]);
    const grounds = [...london, ...paulista];
    expect(new Set(grounds.map(g => g.landmarkKind)).size).toBe(4);
    expect(new Set(grounds.map(g => `${g.widthM}/${g.lengthM}/${g.surface}/${g.enclosure}`)).size).toBe(4);
    expect(new Set(grounds.map(g => g.palette)).size).toBe(4);
    expect(london.map(g => g.locality)).toEqual(["Bow", "Peckham"]);
    expect(paulista.map(g => g.locality)).toEqual(["Mooca", "Jardim São Luís"]);
  });
  it("provides at least three physical pitch layouts per kind of booking", () => {
    for (const setting of settings) {
      const choices = SHIPPED_COUNTRY_KEYS.flatMap(country => listObservationGrounds({ ...booking, country, setting }));
      expect(new Set(choices.map(g => g.layout)).size, setting).toBeGreaterThanOrEqual(3);
      expect(new Set(choices.map(g => `${g.widthM}/${g.lengthM}/${g.surface}/${g.stand}`)).size, setting).toBeGreaterThanOrEqual(3);
      expect(choices.every(g => g.lengthM > g.widthM && g.goalWidthM < g.widthM), setting).toBe(true);
    }
  });
  it("returns to physical pitches across training, official matches and community events", () => {
    const home = resolveGroundBooking({ ...booking, clubId: "club-southern-arsenal" });
    const training = resolveGroundBooking({ ...booking, setting: "training", clubId: "club-southern-arsenal" });
    expect(home.groundId).toBe(training.groundId);
    expect(home.pitchId).not.toBe(training.pitchId);
    const partner = resolveGroundBooking({ ...booking, clubId: "club-spire-hotspur" });
    expect(partner.groundId).toBe(home.groundId);
    const independent = resolveGroundBooking({ ...booking, clubId: "club-london-wanderers" });
    expect(independent.groundId).not.toBe(home.groundId);
    expect(getGroundClubId(independent)).toBe("club-london-wanderers");
    const park = resolveGroundBooking({ ...booking, setting: "park" });
    const games = listObservationGrounds({ ...booking, setting: "grassroots", groundId: park.groundId });
    expect(games.some(g => g.pitchId === park.pitchId && g.lengthM === park.lengthM)).toBe(true);
  });
  it("ignores stale or forged overseas and wrong-club selections", () => {
    const saoPaulo = resolveGroundBooking({ ...booking, country: "brazil", setting: "street", subRegionName: "São Paulo" });
    const atHome = resolveGroundBooking({ ...booking, setting: "street", groundId: saoPaulo.groundId, pitchId: saoPaulo.pitchId });
    expect(atHome).toEqual(resolveGroundBooking({ ...booking, setting: "street" }));
    const elsewhere = resolveGroundBooking({ ...booking, clubId: "club-northford-city" });
    const club = { ...booking, clubId: "club-london-wanderers" };
    expect(resolveGroundBooking({ ...club, groundId: elsewhere.groundId, pitchId: elsewhere.pitchId }))
      .toEqual(resolveGroundBooking(club));
  });
  it("keeps the registered first-team stadium, eleven starters' places and actual crowd across repeat bookings", () => {
    const official = { ...booking, clubId: "club-northford-city", seniorFixture: true,
      format: "elevenAside" as const, attendance: 21376, weather: "rain" as const };
    const stadium = resolveGroundBooking(official);
    expect(stadium).toMatchObject({ playersPerSide: 11, goalWidthM: 7.32, goalHeightM: 2.44, crowd: 21376, weather: "rain" });
    expect(stadium.layout).toMatch(/^stadium-/);
    expect(stadium.groundId).not.toBe(resolveGroundBooking({ ...booking, clubId: official.clubId }).groundId);
    expect(getGroundClubId(stadium)).toBe(official.clubId);
    expect(resolveGroundBooking({ ...official, seed: "second-fixture", week: 38, day: 5 }).pitchId).toBe(stadium.pitchId);
  });
  it("keeps indoor futsal dry, correctly lined, low-bounce and five a side even in a snow fixture", () => {
    const halls = listObservationGrounds({ ...booking, setting: "futsal", weather: "snow" });
    for (const hall of halls) {
      expect(hall).toMatchObject({ indoor: true, weather: "clear", condition: "dry", light: "indoor",
        goalWidthM: 3, goalHeightM: 2, playersPerSide: 5, ball: "lowBounce", boundary: "touchline", enclosure: "hall" });
      expect(["resin", "wood"]).toContain(hall.surface);
    }
    expect(resolveGroundBooking({ ...booking, weather: "heavyRain" }).weather).toBe("rain");
  });
  it("freezes a tournament edition's country, actual subregion, group fields and final", () => {
    const host = createTournamentGroundAssignment({ ...booking, country: "brazil", subRegionName: "Nordeste" });
    const match = { ...booking, country: "england", subRegionName: "London", clubId: "club-northford-city" };
    const groups = [1, 2].map(day => bookTournamentGround(host, { ...match, day }));
    const final = bookTournamentGround(host, { ...match, stage: "final" });
    expect(final).toMatchObject({ groundId: host.groundId, country: "brazil", subRegionName: "Northeast" });
    expect(new Set([...groups, final].map(g => g.pitchId)).size).toBe(3);
    expect([...groups, final].every(g => g.groundId === host.groundId)).toBe(true);
    expect(final.pitchId).toBe(host.finalPitchId);
    expect(createTournamentGroundAssignment({ ...booking, country: "germany", subRegionName: "Niedersachsen" }).subRegionName).toBe("Lower Saxony");
  });
  it("returns the same physical snapshot on a revisited day and models climate across dates", () => {
    const original = resolveGroundBooking(booking);
    expect(resolveGroundBooking({ ...booking, groundId: original.groundId, pitchId: original.pitchId, seed: "other-scout" })).toEqual(original);
    const climates = (country: string, region: string) => Array.from({ length: 8 }, (_, season) =>
      Array.from({ length: 7 }, (_, day) => resolveGroundBooking({ ...booking, country, subRegionName: region, season: season + 1, week: 22, day }).weather)).flat();
    expect(climates("canada", "Quebec")).toContain("snow");
    expect(climates("mexico", "CDMX")).not.toContain("snow");
    expect(climates("brazil", "São Paulo")).not.toContain("snow");
    const future = resolveGroundBooking({ ...booking, season: 4, groundId: original.groundId, pitchId: original.pitchId });
    expect(future).toMatchObject({ groundId: original.groundId, pitchId: original.pitchId,
      landmark: original.landmark, surface: original.surface, lengthM: original.lengthM, widthM: original.widthM });
  });
});
