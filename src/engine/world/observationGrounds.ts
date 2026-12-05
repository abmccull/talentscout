import { getSeasonWeekDate } from "@/engine/core/seasonDate";
import { createRNG } from "@/engine/rng";
import { FIELDWORK_CATALOGUE_VERSION } from "../fieldwork/footballTypes";
import { getCountryDisplayName, normalizeCountryKey } from "@/lib/country";
import { getClubGroundHome, getGroundPartner } from "./observationClubGrounds";
import { getGroundDistricts } from "./observationGroundDistricts";
import { GROUND_LAYOUTS } from "./observationGroundLayouts";
import type {
  GroundBookingInput, GroundClimate, GroundDistrict, GroundSetting, GroundSnapshot,
  PitchLayout, PitchWeather, TournamentGroundAssignment,
} from "./observationGroundTypes";

export type * from "./observationGroundTypes";

const SUBREGION_ALIASES: Record<string, Record<string, string>> = {
  brazil: { nordeste: "Northeast", sul: "Southern", sudeste: "Rio de Janeiro" },
  spain: { andalucia: "Andalusia", cataluna: "Catalonia" },
  germany: { bayern: "Bavaria", nordrheinwestfalen: "North Rhine-Westphalia", niedersachsen: "Lower Saxony" },
  france: { bretagne: "Brittany" },
};

function slug(value: string): string {
  return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

function sameRegion(district: GroundDistrict, supplied: string): boolean {
  const key = slug(supplied).replace(/^subregion_[a-z_]+?_/, "");
  const canonical = SUBREGION_ALIASES[district.country]?.[key.replace(/_/g, "")];
  return slug(district.subRegionName) === (canonical ? slug(canonical) : key)
    || supplied === `subregion_${slug(getCountryDisplayName(district.country))}_${slug(district.subRegionName)}`;
}

interface Site {
  district: GroundDistrict;
  key: string;
  name: string;
  pitches: readonly PitchLayout[];
  homeClubId?: string;
}

const catalog = new Map<string, GroundDistrict[]>();

function districtsFor(country: string, supplied?: string): GroundDistrict[] {
  const cached = catalog.get(country);
  if (cached) return cached;
  const rows = getGroundDistricts(country);
  if (rows.length) {
    catalog.set(country, rows);
    return rows;
  }
  // Community data packs can introduce a host outside the built-in map.
  // Keep its own country and district instead of silently moving the watch overseas.
  const locality = supplied || getCountryDisplayName(country);
  return [{
    id: slug(locality) || "local", country, subRegionName: locality, locality,
    campus: `${locality} Academy`, common: `${locality} Recreation Ground`,
    court: `${locality} Community Court`, hall: `${locality} Sports Hall`,
    landmarkKind: "pavilion", landmark: "A low pavilion beside the entrance", palette: "timber",
    climate: "maritime", latitude: 45,
  }];
}

const STREET_LAYOUT_BY_DISTRICT: Record<string, number> = {
  "england/bow": 0, "england/peckham": 1, "brazil/mooca": 2, "brazil/jardim": 1,
};

function outdoorCourt(district: GroundDistrict): PitchLayout {
  const key = `${district.country}/${district.id}`;
  const layout = GROUND_LAYOUTS.street[STREET_LAYOUT_BY_DISTRICT[key] ?? createRNG(key).nextInt(0, 2)];
  if (key === "brazil/jardim") return { ...layout, surface: "concrete", lengthM: 31, widthM: 18 };
  if (key === "brazil/mooca") return { ...layout, surface: "concrete", lengthM: 36, widthM: 16 };
  return layout;
}

function sitesInDistrict(district: GroundDistrict, setting: GroundSetting, clubId?: string): Site[] {
  const home = getClubGroundHome(clubId);
  const matchingHome = home?.district === district.id && home.country === district.country ? home : undefined;
  const campusKey = matchingHome?.groundKey ?? "campus";
  const campusName = matchingHome && campusKey !== "campus" ? matchingHome.name + " Academy" : district.campus;
  const homeClubId = matchingHome ? clubId : getGroundPartner(district.country, district.id);
  const campus = { district, key: campusKey, name: campusName, homeClubId };
  const common = { district, key: "common", name: district.common };
  const siteRng = createRNG(`grounds/v1/${district.country}/${district.id}/${campusKey}`);
  switch (setting) {
    case "training":
      return [{ ...campus, pitches: GROUND_LAYOUTS.training }];
    case "academy": {
      const main = siteRng.pick(GROUND_LAYOUTS.academy);
      const second = GROUND_LAYOUTS.academy.find(layout => layout.id !== main.id)!;
      return [{ ...campus, pitches: [main, second] }];
    }
    case "tournament":
      return [
        { ...campus, pitches: GROUND_LAYOUTS.festival },
        { ...common, pitches: GROUND_LAYOUTS.festival },
      ];
    case "street":
      return [{ district, key: "court", name: district.court, pitches: [outdoorCourt(district)] }];
    case "park":
      return [{ ...common, pitches: [siteRng.pick(GROUND_LAYOUTS.park)] }];
    case "grassroots":
      // Organized play can hire the very field used for an informal park watch.
      const sharedField = siteRng.pick(GROUND_LAYOUTS.park);
      return [{ ...common, pitches: [siteRng.pick(GROUND_LAYOUTS.grassroots), sharedField] }];
    case "futsal":
      return [{ district, key: "hall", name: district.hall, pitches: [siteRng.pick(GROUND_LAYOUTS.futsal)] }];
  }
}

function siteId(site: Site): string {
  return `ground/${site.district.country}/${site.district.id}/${site.key}`;
}
function pitchId(site: Site, pitch: PitchLayout): string {
  return `${siteId(site)}/${pitch.id}`;
}

function bookingSites(input: GroundBookingInput): Site[] {
  const requestClub = input.setting === "training" || input.setting === "academy" ? input.clubId : undefined;
  const requiredHome = getClubGroundHome(requestClub);
  const country = requiredHome?.country ?? normalizeCountryKey(input.country) ?? (slug(input.country) || "local");
  const districts = districtsFor(country, input.subRegionName);
  const explicit = input.groundId?.split("/");
  const eligible = explicit?.length === 4 && explicit[0] === "ground" && explicit[1] === country
    && (!requiredHome || (explicit[2] === requiredHome.district && explicit[3] === requiredHome.groundKey))
    && districts.some(d => d.id === explicit[2] && (!input.subRegionName || sameRegion(d, input.subRegionName)));
  const explicitHost = eligible ? explicit : undefined;
  const candidateClub = getClubGroundHome(explicitHost?.[3]);
  const clubId = requestClub ?? (candidateClub?.country === country && candidateClub.district === explicitHost?.[2]
    ? explicitHost?.[3] : undefined);
  const districtId = requiredHome?.district ?? explicitHost?.[2];
  const matches = districtId ? districts.filter(d => d.id === districtId)
    : input.subRegionName ? districts.filter(d => sameRegion(d, input.subRegionName!)) : districts;
  const eligibleDistricts = matches.length ? matches : districts;
  if (input.seniorFixture && requestClub) {
    const key = "stadium-" + requestClub;
    const venueRng = createRNG("club-stadium/" + requestClub);
    const district = venueRng.pick(eligibleDistricts);
    const groundName = requiredHome?.name ?? district.campus;
    return [{ key, name: groundName + " Ground", district, homeClubId: requestClub,
      pitches: [venueRng.pick(GROUND_LAYOUTS.stadium)] }];
  }
  let sites = eligibleDistricts.flatMap(d => sitesInDistrict(d, input.setting, clubId));
  if (input.format === "elevenAside") {
    sites = sites.map(site => {
      const pitches = site.pitches.filter(pitch => pitch.playersPerSide === 11);
      return { ...site, pitches: pitches.length ? pitches : [GROUND_LAYOUTS.academy[0]] };
    });
  }
  if (!explicitHost) return sites;
  const specified = sites.filter(site => siteId(site) === input.groundId);
  return specified.length ? specified : sites;
}

// Simulated regional weather. Latitude affects seasons and local climate affects rain/snow;
// the same ground and calendar day share weather across scouts and bookings.
const WET_PROBABILITY: Record<GroundClimate, [summer: number, winter: number]> = {
  maritime: [0.27, 0.39], continental: [0.29, 0.24], mediterranean: [0.07, 0.39],
  humid: [0.39, 0.22], monsoon: [0.65, 0.12], savanna: [0.43, 0.04],
  desert: [0.01, 0.1], highland: [0.48, 0.12],
};

function dayWeather(district: GroundDistrict, input: GroundBookingInput, indoor: boolean): PitchWeather {
  if (indoor) return "clear";
  if (input.weather) {
    if (input.weather === "snow") return "snow";
    if (input.weather === "rain" || input.weather === "heavyRain") return "rain";
    return input.weather === "clear" ? "clear" : "overcast";
  }
  const month = Number(getSeasonWeekDate(Math.max(1, input.week), Math.max(1, input.season)).slice(5, 7));
  const localMonth = district.latitude < 0 ? (month + 5) % 12 + 1 : month;
  const summer = (1 + Math.cos((localMonth - 7) * Math.PI / 6)) / 2;
  const [summerWet, winterWet] = WET_PROBABILITY[district.climate];
  const probability = winterWet + (summerWet - winterWet) * summer;
  const rng = createRNG(`weather/v1/${district.country}/${district.id}/${input.season}/${input.week}/${input.day ?? 0}`);
  if (rng.next() >= probability) return rng.chance(0.33) ? "overcast" : "clear";
  if (summer < 0.12 && Math.abs(district.latitude) >= 36
    && (district.climate === "continental" || (district.climate === "maritime" && rng.chance(0.08)))) return "snow";
  return "rain";
}

function snapshot(site: Site, pitch: PitchLayout, input: GroundBookingInput): GroundSnapshot {
  const { country, subRegionName, locality, landmark, landmarkKind, palette } = site.district;
  const groundId = siteId(site);
  const weather = dayWeather(site.district, input, pitch.indoor);
  const day = input.day ?? 0;
  const conditions = createRNG(`visit/v1/${groundId}/${input.season}/${input.week}/${day}`);
  const crowdLimit = { training: 10, academy: 90, tournament: 180, street: 12, park: 16, grassroots: 64, futsal: 40 }[input.setting];
  const light = pitch.indoor ? "indoor"
    : (pitch.enclosure !== "open" || pitch.stand === "covered") && conditions.chance(0.24) ? "floodlights" : "daylight";
  const condition = weather === "snow" ? "frost"
    : weather === "rain" ? ((pitch.surface === "grass" || pitch.surface === "clay") && conditions.chance(0.55) ? "soft" : "damp")
    : !pitch.indoor && weather === "overcast" && conditions.chance(0.2) ? "damp" : "dry";
  return {
    version: 1, ...(!input.seniorFixture && {fieldworkCatalogueVersion:FIELDWORK_CATALOGUE_VERSION}),
    groundId, pitchId: pitchId(site, pitch), groundName: site.name, pitchName: pitch.pitchName,
    country, subRegionName, subRegionId: `subregion_${slug(getCountryDisplayName(country))}_${slug(subRegionName)}`,
    locality, setting: input.setting, layout: pitch.id, landmark, landmarkKind, palette, enclosure: pitch.enclosure,
    lengthM: pitch.lengthM, widthM: pitch.widthM, playersPerSide: pitch.playersPerSide,
    goalWidthM: pitch.goalWidthM, goalHeightM: pitch.goalHeightM, surface: pitch.surface,
    ball: pitch.indoor ? "lowBounce" : "standard", boundary: pitch.boundary, indoor: pitch.indoor,
    stand: pitch.stand, crowd: Number.isFinite(input.attendance) ? Math.max(0, Math.floor(input.attendance!))
      : conditions.nextInt(2, crowdLimit), weather, condition, light,
    season: input.season, week: input.week, day,
  };
}

/** All eligible bookable pitches; the caller decides how many alternatives to show. */
export function listObservationGrounds(input: GroundBookingInput): GroundSnapshot[] {
  return bookingSites(input).flatMap(site => site.pitches.map(pitch => snapshot(site, pitch, input)));
}

export function resolveGroundBooking(input: GroundBookingInput): GroundSnapshot {
  const sites = bookingSites(input);
  const rng = createRNG(`booking/v1/${input.seed}/${input.season}/${input.week}/${input.day ?? 0}/${input.setting}`);
  const drawnSite = rng.pick(sites);
  const site = input.pitchId
    ? sites.find(candidate => candidate.pitches.some(pitch => pitchId(candidate, pitch) === input.pitchId)) ?? drawnSite
    : drawnSite;
  const explicit = input.pitchId && site.pitches.find(pitch => pitchId(site, pitch) === input.pitchId);
  const group = input.setting === "tournament" && input.stage === "group";
  const pitch = explicit || (input.stage === "final" && input.setting === "tournament"
    ? GROUND_LAYOUTS.festival[2] : rng.pick(group ? GROUND_LAYOUTS.festival.slice(0, 2) : site.pitches));
  return snapshot(site, pitch, input);
}

export function getGroundClubId(ground: GroundSnapshot): string | undefined {
  const [, country, district, key] = ground.groundId.split("/");
  if (key?.startsWith("stadium-club-")) return key.slice("stadium-".length);
  return getClubGroundHome(key) ? key : key === "campus" ? getGroundPartner(country, district) : undefined;
}

export function createTournamentGroundAssignment(input: GroundBookingInput): TournamentGroundAssignment {
  const ground = resolveGroundBooking({ ...input, setting: "tournament", stage: "final" });
  return {
    version: 1, country: ground.country, subRegionName: ground.subRegionName, groundId: ground.groundId,
    groupPitchIds: [`${ground.groundId}/festival-corridor`, `${ground.groundId}/festival-overflow`],
    finalPitchId: ground.pitchId,
  };
}

export function bookTournamentGround(edition: TournamentGroundAssignment, input: GroundBookingInput): GroundSnapshot {
  const groupIndex = Math.abs(input.week + (input.day ?? 0)) % edition.groupPitchIds.length;
  const pitchId = input.stage === "final" ? edition.finalPitchId : edition.groupPitchIds[groupIndex];
  return resolveGroundBooking({ ...input, country: edition.country, subRegionName: edition.subRegionName,
    setting: "tournament", groundId: edition.groundId, pitchId });
}
